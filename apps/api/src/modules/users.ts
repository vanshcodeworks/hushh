import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { UpdateUserRequestSchema, UserSelfSchema } from '@hushh/contracts';
import { z } from 'zod';
import { devices, identities, privacySettings, users } from '@hushh/database';
import { badRequest, notFound } from '../lib/errors.js';

const DeleteAccountSchema = z.object({ confirmation: z.literal('DELETE_ACCOUNT') });

export function registerUsers(app: FastifyInstance): void {
  app.get('/v1/users/me', { preHandler: [app.authenticate] }, async (request) => {
    return loadUser(app, request.auth.sub);
  });

  app.get(
    '/v1/users/:id',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      if (!(await sharesContactEdge(app, request.auth.sub, params.id))) throw notFound('user');
      const rows = await app.db.select().from(users).where(eq(users.id, params.id)).limit(1);
      const user = rows[0];
      if (!user) throw notFound('user');
      const identity = await app.db
        .select()
        .from(identities)
        .where(eq(identities.userId, user.id))
        .limit(1);
      return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        status: user.status,
        availability: user.availability,
        identityFingerprint: identity[0]?.fingerprint ?? '',
        createdAt: user.createdAt.toISOString(),
      };
    },
  );

  app.patch('/v1/users/me', { preHandler: [app.authenticate] }, async (request) => {
    const body = UpdateUserRequestSchema.parse(request.body ?? {});
    const patch: Record<string, unknown> = {};
    if (body.displayName !== undefined) patch.displayName = body.displayName;
    if (body.status !== undefined) patch.status = body.status;
    if (body.avatarUrl !== undefined) patch.avatarUrl = body.avatarUrl;
    if (body.availability !== undefined) patch.availability = body.availability;
    if (body.privacy !== undefined) {
      await app.db.update(privacySettings).set(body.privacy).where(eq(privacySettings.userId, request.auth.sub));
    }
    if (Object.keys(patch).length > 0) {
      await app.db.update(users).set(patch).where(eq(users.id, request.auth.sub));
    }
    return loadUser(app, request.auth.sub);
  });

  app.delete('/v1/users/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const body = DeleteAccountSchema.parse(request.body);
    await app.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, request.auth.sub));
    await app.db
      .update(app.schema.deviceSessions)
      .set({ revokedAt: new Date() })
      .where(eq(app.schema.deviceSessions.userId, request.auth.sub));
    reply.status(204);
    return undefined;
  });
}

export async function loadUser(app: FastifyInstance, userId: string) {
  const rows = await app.db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = rows[0];
  if (!user) throw notFound('user');
  const deviceList = await app.db.select().from(devices).where(eq(devices.userId, userId));
  const privacy = await app.db.select().from(privacySettings).where(eq(privacySettings.userId, userId)).limit(1);
  const identity = await app.db.select().from(identities).where(eq(identities.userId, userId)).limit(1);
  return UserSelfSchema.parse({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    status: user.status,
    availability: user.availability,
    avatarUrl: user.avatarUrl,
    // PrivacySettingSchema is all-defaults, so a missing row parses to the
    // documented defaults instead of failing the whole UserSelf response.
    privacy: privacy[0] ?? {},
    identityFingerprint: identity[0]?.fingerprint ?? '',
    createdAt: user.createdAt.toISOString(),
    devices: deviceList.map((d) => ({
      id: d.id,
      name: d.name,
      verified: d.verified,
      fingerprint: d.fingerprint,
      createdAt: d.createdAt.toISOString(),
      lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
      revokedAt: d.revokedAt ? d.revokedAt.toISOString() : null,
    })),
  });
}

/** Only users who accepted a contact relationship or share a room may see each other. */
export async function sharesContactEdge(app: FastifyInstance, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const row = await app.db
    .select()
    .from(app.schema.contacts)
    .where(and(eq(app.schema.contacts.ownerId, a), eq(app.schema.contacts.peerId, b)))
    .limit(1);
  if (row.length > 0) return true;
  const sharedRooms = await app.db
    .select()
    .from(app.schema.roomMembers)
    .where(eq(app.schema.roomMembers.userId, a))
    .limit(200);
  return sharedRooms.some((m) => m.roomId === b);
}

export { badRequest };