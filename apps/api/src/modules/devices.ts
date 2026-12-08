import { createHash } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { DeviceRegistrationSchema, RevokeDeviceRequestSchema } from '@hushh/contracts';
import { z } from 'zod';
import { devices, identities, preKeys } from '@hushh/database';
import { activeDevice } from '../helpers.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

function deviceFingerprintOf(device: {
  identityPublicKey: string;
  signingPublicKey: string;
}): string {
  // Must match @hushh/crypto fingerprintOf: SHA-256 over the raw public-key
  // bytes (identity || signing), not over their base64 text. Decryption AAD
  // binds this fingerprint, so any divergence breaks every envelope.
  return createHash('sha256')
    .update(Buffer.concat([Buffer.from(device.identityPublicKey, 'base64'), Buffer.from(device.signingPublicKey, 'base64')]))
    .digest('hex');
}

export function registerDevices(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.post('/v1/devices/register', { preHandler: [app.authenticate] }, async (request, reply) => {
    const body = DeviceRegistrationSchema.parse(request.body);
    const existing = await app.db.select().from(devices).where(eq(devices.id, body.id)).limit(1);
    const existingDevice = existing[0];

    // The first device of an account is created during registration; this route is
    // for re-attaching an existing device or adding a new device to the account.
    if (existingDevice) {
      if (existingDevice.userId !== request.auth.sub) {
        throw forbidden('device id belongs to another account');
      }
      if (existingDevice.revokedAt) throw forbidden('device has been revoked');
      await app.db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, body.id));
      return {
        id: body.id,
        name: body.name,
        platform: body.platform,
        fingerprint: existingDevice.fingerprint,
        verified: existingDevice.verified,
        createdAt: existingDevice.createdAt.toISOString(),
        revokedAt: null,
        lastSeenAt: new Date().toISOString(),
      };
    }

    // Adding a new device to the account. The device generates its own keys;
    // only public material is stored. Emitting identity.changed forces peers to
    // re-verify the new fingerprint.
    const fingerprint = deviceFingerprintOf(body);
    await app.db.insert(devices).values({
      id: body.id,
      userId: request.auth.sub,
      name: body.name,
      platform: body.platform,
      identityPublicKey: body.identityPublicKey,
      signingPublicKey: body.signingPublicKey,
      signedPreKeyPublic: body.signedPreKeyPublic,
      signedPreKeySignature: body.signedPreKeySignature,
      registrationId: body.registrationId,
      fingerprint,
      lastSeenAt: new Date(),
    });
    for (const prekey of body.oneTimePreKeys) {
      await app.db.insert(preKeys).values({
        deviceId: body.id,
        keyId: prekey.id,
        publicKey: prekey.publicKey,
      });
    }
    opts.hub.deliver(
      request.auth.sub,
      opts.hub.event('identity.changed', {
        from: request.auth.sub,
        deviceId: body.id,
        newFingerprint: fingerprint,
      }),
    );
    reply.status(201);
    return {
      id: body.id,
      name: body.name,
      platform: body.platform,
      fingerprint,
      verified: false,
      createdAt: new Date().toISOString(),
      revokedAt: null,
      lastSeenAt: new Date().toISOString(),
    };
  });

  app.get('/v1/devices', { preHandler: [app.authenticate] }, async (request) => {
    const rows = await app.db.select().from(devices).where(eq(devices.userId, request.auth.sub));
    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      fingerprint: deviceFingerprintOf(d),
      verified: d.verified,
      createdAt: d.createdAt.toISOString(),
      revokedAt: d.revokedAt ? d.revokedAt.toISOString() : null,
      lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
    }));
  });

  /** Prekey bundles are only served to users who already accepted this user as a contact. */
  app.get(
    '/v1/devices/prekeys/:userId',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { userId: string };
      const isContact = await app.db
        .select()
        .from(app.schema.contacts)
        .where(
          and(
            eq(app.schema.contacts.ownerId, request.auth.sub),
            eq(app.schema.contacts.peerId, params.userId),
          ),
        )
        .limit(1);
      if (isContact.length === 0) throw notFound('no contact relationship');

      const rows = await app.db.select().from(devices).where(eq(devices.userId, params.userId));
      const bundles = [];
      for (const device of rows) {
        if (device.revokedAt) continue;
        const unconsumed = await app.db
          .select()
          .from(preKeys)
          .where(and(eq(preKeys.deviceId, device.id), isNull(preKeys.consumedAt)))
          .orderBy(sql`${preKeys.keyId} asc`)
          .limit(100);
        if (unconsumed.length > 0) {
          await app.db
            .update(preKeys)
            .set({ consumedAt: new Date() })
            .where(and(eq(preKeys.deviceId, device.id), eq(preKeys.id, unconsumed[0]!.id)));
        }
        bundles.push({
          deviceId: device.id,
          identityPublicKey: device.identityPublicKey,
          signingPublicKey: device.signingPublicKey,
          signedPreKeyPublic: device.signedPreKeyPublic,
          signedPreKeySignature: device.signedPreKeySignature,
          oneTimePreKeys: unconsumed.map((k) => ({ id: k.keyId, publicKey: k.publicKey })),
          registrationId: device.registrationId,
          fingerprint: deviceFingerprintOf(device),
        });
      }
      return { userId: params.userId, devices: bundles };
    },
  );

  app.post(
    '/v1/devices/:id/revoke',
    {
      preHandler: [app.authenticate],
      
    },
    async (request, reply) => {
      const params = request.params as { id: string };
      RevokeDeviceRequestSchema.parse(request.body);
      const rows = await app.db
        .select()
        .from(devices)
        .where(and(eq(devices.id, params.id), eq(devices.userId, request.auth.sub)))
        .limit(1);
      const device = rows[0];
      if (!device) throw notFound('device');
      if (device.revokedAt) throw conflict('device already revoked');
      if (device.id === request.auth.deviceId) {
        throw badRequest('cannot revoke the device you are currently using from itself');
      }

      await app.db.transaction(async (tx) => {
        await tx.update(devices).set({ revokedAt: new Date() }).where(eq(devices.id, device.id));
        await tx
          .update(app.schema.deviceSessions)
          .set({ revokedAt: new Date() })
          .where(eq(app.schema.deviceSessions.deviceId, device.id));
        await tx.delete(preKeys).where(eq(preKeys.deviceId, device.id));
      });

      opts.hub.deliver(
        request.auth.sub,
        opts.hub.event('device.revoked', { deviceId: device.id, userId: request.auth.sub }),
      );
      for (const identityRow of await app.db
        .select()
        .from(identities)
        .where(eq(identities.userId, request.auth.sub))) {
        opts.hub.deliver(
          request.auth.sub,
          opts.hub.event('identity.changed', {
            from: request.auth.sub,
            deviceId: device.id,
            newFingerprint: identityRow.fingerprint,
          }),
        );
      }
      reply.status(204);
      return undefined;
    },
  );
}