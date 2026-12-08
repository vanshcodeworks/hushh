import { createHash, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  DeviceRegistrationSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  VerifyRequestSchema,
} from '@hushh/contracts';
import { users, devices, deviceSessions, identities, privacySettings } from '@hushh/database';
import { badRequest, conflict, forbidden, unauthorized } from '../lib/errors.js';
import { hashToken, newOpaqueToken } from '../lib/tokens.js';
import type { RealtimeHub } from '../lib/ws.js';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthModuleOptions {
  hub: RealtimeHub;
}

export function registerAuth(app: FastifyInstance, opts: AuthModuleOptions): void {
  app.post('/v1/auth/register', async (request, reply) => {
    const body = RegisterRequestSchema.parse(request.body);
    const device = DeviceRegistrationSchema.parse(body.device);

    const existing = await app.db.select().from(users).where(eq(users.username, body.username)).limit(1);
    if (existing.length > 0) throw conflict('username is already taken');
    if (body.email) {
      const emailTaken = await app.db.select().from(users).where(eq(users.email, body.email)).limit(1);
      if (emailTaken.length > 0) throw conflict('email is already registered');
    }

    const existingDevice = await app.db.select().from(devices).where(eq(devices.id, device.id)).limit(1);
    if (existingDevice.length > 0) throw conflict('device id already registered');

    const userId = randomUUID();
    const passwordHash = await app.bcrypt.hash(body.password, app.env.BCRYPT_ROUNDS);

    await app.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        username: body.username,
        displayName: body.displayName,
        email: body.email ?? null,
        passwordHash,
      });
      await tx.insert(privacySettings).values({ userId });
      await tx.insert(identities).values({ userId, fingerprint: deviceFingerprintOf(device) });
      await tx.insert(devices).values({
        id: device.id,
        userId,
        name: device.name,
        platform: device.platform,
        identityPublicKey: device.identityPublicKey,
        signingPublicKey: device.signingPublicKey,
        signedPreKeyPublic: device.signedPreKeyPublic,
        signedPreKeySignature: device.signedPreKeySignature,
        registrationId: device.registrationId,
        fingerprint: deviceFingerprintOf(device),
        lastSeenAt: new Date(),
      });
      for (const prekey of device.oneTimePreKeys) {
        await tx.insert(app.schema.preKeys).values({
          deviceId: device.id,
          keyId: prekey.id,
          publicKey: prekey.publicKey,
        });
      }
    });

    const session = await issueSession(app, userId, device.id);
    reply.header('x-request-id', request.id);
    return AuthResponseSchema.parse({
      user: { id: userId, username: body.username, displayName: body.displayName, createdAt: new Date().toISOString() },
      deviceId: device.id,
      ...session,
    });
  });

  app.post('/v1/auth/login', async (request) => {
    const body = LoginRequestSchema.parse(request.body);
    const rows = await app.db
      .select()
      .from(users)
      .where(
        body.identifier.includes('@') ? eq(users.email, body.identifier) : eq(users.username, body.identifier),
      )
      .limit(1);
    const user = rows[0];
    if (!user || user.deletedAt) throw unauthorized('invalid credentials');

    const valid = await app.bcrypt.compare(body.password, user.passwordHash);
    if (!valid) throw unauthorized('invalid credentials');

    const device = await findOrRegisterDeviceOnLogin(app, user.id, body.deviceId);
    const session = await issueSession(app, user.id, device.id);
    return AuthResponseSchema.parse({
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        createdAt: user.createdAt.toISOString(),
      },
      deviceId: device.id,
      ...session,
    });
  });

  app.post('/v1/auth/refresh', async (request) => {
    const body = RefreshRequestSchema.parse(request.body);
    const tokenHash = hashToken(body.refreshToken);
    const rows = await app.db.select().from(deviceSessions).where(eq(deviceSessions.refreshTokenHash, tokenHash)).limit(1);
    const session = rows[0];
    if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
      throw unauthorized('refresh token is no longer valid');
    }
    const device = await app.db.select().from(devices).where(eq(devices.id, session.deviceId)).limit(1);
    if (!device[0] || device[0].revokedAt) throw forbidden('device has been revoked');

    await app.db
      .update(deviceSessions)
      .set({ revokedAt: new Date(), refreshTokenHash: hashToken(newOpaqueToken()) })
      .where(eq(deviceSessions.id, session.id));

    const rotated = await issueSession(app, session.userId, session.deviceId);
    return rotated;
  });

  app.post('/v1/auth/logout', { preHandler: [app.authenticate] }, async (request, reply) => {
    await app.db
      .update(deviceSessions)
      .set({ revokedAt: new Date() })
      .where(eq(deviceSessions.id, request.auth.sessionId));
    reply.status(204);
    return undefined;
  });

  app.post('/v1/auth/verify', { preHandler: [app.authenticate] }, async (request) => {
    const body = VerifyRequestSchema.parse(request.body);
    if (!/^\d{6}$/.test(body.code)) throw badRequest('verification code must be 6 digits');
    // A real email/SMS gateway is not configured; the code is validated by the
    // account verification job that stores it. No user is marked verified by
    // a client-supplied code in this milestone.
    throw badRequest('account verification provider is not configured yet', {
      requiredAction: 'configure an email or SMS verification provider',
    });
  });
}

function deviceFingerprintOf(device: {
  identityPublicKey: string;
  signingPublicKey: string;
}): string {
  // Must match @hushh/crypto fingerprintOf: SHA-256 over raw public-key bytes.
  return createHash('sha256')
    .update(Buffer.concat([Buffer.from(device.identityPublicKey, 'base64'), Buffer.from(device.signingPublicKey, 'base64')]))
    .digest('hex');
}

async function findOrRegisterDeviceOnLogin(
  app: FastifyInstance,
  userId: string,
  deviceId: string,
): Promise<{ id: string }> {
  const rows = await app.db.select().from(devices).where(and(eq(devices.id, deviceId), eq(devices.userId, userId))).limit(1);
  if (rows[0]) {
    if (rows[0].revokedAt) throw forbidden('device has been revoked');
    await app.db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, deviceId));
    return { id: rows[0].id };
  }
  // Registering an additional device on login requires the full device identity
  // payload (public keys). Login alone cannot mint a new cryptographic identity.
  throw forbidden('device is not registered for this account; use POST /v1/devices/register with a new device identity');
}

async function issueSession(app: FastifyInstance, userId: string, deviceId: string) {
  const refreshToken = newOpaqueToken();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const sessionId = randomUUID();
  await app.db.insert(deviceSessions).values({
    id: sessionId,
    deviceId,
    userId,
    refreshTokenHash: hashToken(refreshToken),
    expiresAt,
  });
  const accessToken = app.jwt.sign(
    { sub: userId, deviceId, sessionId },
    { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
  );
  await app.db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, deviceId));
  return { accessToken, refreshToken, tokenType: 'Bearer' as const, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

export { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS };