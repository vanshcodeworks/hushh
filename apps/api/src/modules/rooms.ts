import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { CreateRoomRequestSchema, RoomInviteRequestSchema } from '@hushh/contracts';
import { z } from 'zod';
import { roomMembers, rooms } from '@hushh/database';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const UuidParams = z.object({ id: z.string().uuid() });

export function registerRooms(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.post('/v1/rooms', { preHandler: [app.authenticate] }, async (request) => {
    const body = CreateRoomRequestSchema.parse(request.body);
    const row = await app.db
      .insert(rooms)
      .values({ name: body.name, avatarUrl: body.avatarUrl ?? null, ownerId: request.auth.sub })
      .returning();
    const room = row[0]!;
    await app.db.insert(roomMembers).values({ roomId: room.id, userId: request.auth.sub, role: 'owner' });
    for (const memberId of body.memberIds) {
      if (memberId === request.auth.sub) continue;
      await app.db.insert(roomMembers).values({ roomId: room.id, userId: memberId }).onConflictDoNothing();
      opts.hub.deliver(memberId, opts.hub.event('room.invited', { roomId: room.id, from: request.auth.sub }));
    }
    return serialize(room, 1);
  });

  app.get('/v1/rooms', { preHandler: [app.authenticate] }, async (request) => {
    const memberships = await app.db
      .select()
      .from(roomMembers)
      .where(eq(roomMembers.userId, request.auth.sub));
    const result = [];
    for (const membership of memberships) {
      const rows = await app.db.select().from(rooms).where(eq(rooms.id, membership.roomId)).limit(1);
      if (rows[0]) result.push(serialize(rows[0]!, await countMembers(app, rows[0]!.id)));
    }
    return result;
  });

  app.post(
    '/v1/rooms/:id/invite',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = RoomInviteRequestSchema.parse(request.body);
      const room = await loadRoom(app, params.id);
      const isMember = await isRoomMember(app, room.id, request.auth.sub);
      if (!isMember) throw forbidden('you are not a member of this room');
      if ((await countMembers(app, room.id)) >= room.maxMembers) throw conflict('room is full');

      await app.db
        .insert(roomMembers)
        .values({ roomId: room.id, userId: body.userId })
        .onConflictDoNothing();
      opts.hub.deliver(
        body.userId,
        opts.hub.event('room.invited', { roomId: room.id, from: request.auth.sub }),
      );
      return { invited: true };
    },
  );

  app.post(
    '/v1/rooms/:id/join',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const room = await loadRoom(app, params.id);
      if ((await countMembers(app, room.id)) >= room.maxMembers) throw conflict('room is full');
      await app.db
        .insert(roomMembers)
        .values({ roomId: room.id, userId: request.auth.sub })
        .onConflictDoNothing();
      opts.hub.deliver(
        room.ownerId,
        opts.hub.event('room.joined', { roomId: room.id, from: request.auth.sub, userId: request.auth.sub }),
      );
      return { joined: true };
    },
  );

  app.post(
    '/v1/rooms/:id/leave',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      const room = await loadRoom(app, params.id);
      if (room.ownerId === request.auth.sub) {
        throw badRequest('transfer ownership before leaving; the room owner cannot leave');
      }
      await app.db
        .delete(roomMembers)
        .where(and(eq(roomMembers.roomId, room.id), eq(roomMembers.userId, request.auth.sub)));
      opts.hub.deliver(
        room.ownerId,
        opts.hub.event('room.left', { roomId: room.id, from: request.auth.sub, userId: request.auth.sub }),
      );
      reply.status(204);
      return undefined;
    },
  );

  app.get(
    '/v1/rooms/:id/members',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      await loadRoom(app, params.id);
      if (!(await isRoomMember(app, params.id, request.auth.sub))) throw forbidden('not a member');
      const membership = await app.db
        .select()
        .from(roomMembers)
        .where(eq(roomMembers.roomId, params.id));
      const result = [];
      for (const m of membership) {
        const user = await app.db
          .select()
          .from(app.schema.users)
          .where(eq(app.schema.users.id, m.userId))
          .limit(1);
        const identity = await app.db
          .select()
          .from(app.schema.identities)
          .where(eq(app.schema.identities.userId, m.userId))
          .limit(1);
        result.push({
          roomId: m.roomId,
          userId: m.userId,
          username: user[0]?.username ?? '',
          displayName: user[0]?.displayName ?? '',
          role: m.role,
          joinedAt: m.joinedAt.toISOString(),
          identityFingerprint: identity[0]?.fingerprint ?? '',
          verified: false,
        });
      }
      return result;
    },
  );
}

async function loadRoom(app: FastifyInstance, roomId: string) {
  const rows = await app.db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
  if (!rows[0]) throw notFound('room');
  return rows[0];
}

async function isRoomMember(app: FastifyInstance, roomId: string, userId: string): Promise<boolean> {
  const rows = await app.db
    .select()
    .from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

async function countMembers(app: FastifyInstance, roomId: string): Promise<number> {
  const rows = await app.db.select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
  return rows.length;
}

function serialize(row: typeof rooms.$inferSelect, memberCount: number) {
  return {
    id: row.id,
    name: row.name,
    avatarUrl: row.avatarUrl,
    ownerId: row.ownerId,
    memberCount,
    maxMembers: row.maxMembers,
    createdAt: row.createdAt.toISOString(),
    encryptionReady: row.encryptionReady,
  };
}