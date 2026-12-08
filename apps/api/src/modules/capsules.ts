import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { CreateCapsuleRequestSchema, UpdateCapsuleRequestSchema } from '@hushh/contracts';
import { z } from 'zod';
import { capsules } from '@hushh/database';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const UuidParams = z.object({ id: z.string().uuid() });

export function registerCapsules(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.post('/v1/capsules', { preHandler: [app.authenticate] }, async (request) => {
    const body = CreateCapsuleRequestSchema.parse(request.body);
    const deliverAt = new Date(body.deliverAt);
    if (deliverAt.getTime() <= Date.now()) throw badRequest('capsule must be scheduled in the future');
    if (body.recipientId === request.auth.sub) throw badRequest('you cannot schedule a capsule for yourself');

    const contact = await app.db
      .select()
      .from(app.schema.contacts)
      .where(and(eq(app.schema.contacts.ownerId, request.auth.sub), eq(app.schema.contacts.peerId, body.recipientId)))
      .limit(1);
    if (contact.length === 0) throw forbidden('capsules may only be scheduled for accepted contacts');

    const media = await app.db
      .select()
      .from(app.schema.mediaObjects)
      .where(and(eq(app.schema.mediaObjects.id, body.objectId), eq(app.schema.mediaObjects.ownerId, request.auth.sub)))
      .limit(1);
    if (!media[0] || media[0].status !== 'complete') throw badRequest('ciphertext was not marked complete');

    const id = body.id ?? randomUUID();
    await app.db.insert(capsules).values({
      id,
      senderId: request.auth.sub,
      recipientId: body.recipientId,
      objectId: body.objectId,
      deliverAt,
      timezone: body.timezone,
      durationMs: body.durationMs,
      waveform: body.waveform,
      note: body.note ?? null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    opts.hub.deliver(
      request.auth.sub,
      opts.hub.event('capsule.scheduled', { capsuleId: id, from: request.auth.sub }),
    );
    return serialize(await load(app, id));
  });

  app.get('/v1/capsules', { preHandler: [app.authenticate] }, async (request) => {
    const rows = await app.db.select().from(capsules).where(eq(capsules.senderId, request.auth.sub));
    return rows.filter((c) => c.status !== 'cancelled').map(serialize);
  });

  app.patch(
    '/v1/capsules/:id',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = UpdateCapsuleRequestSchema.parse(request.body ?? {});
      const rows = await app.db.select().from(capsules).where(eq(capsules.id, params.id)).limit(1);
      const capsule = rows[0];
      if (!capsule) throw notFound('capsule');
      if (capsule.senderId !== request.auth.sub) throw forbidden('only the sender may edit a capsule');
      if (capsule.status !== 'scheduled') throw badRequest('capsule already delivered or cancelled');
      const patch: Record<string, unknown> = {};
      if (body.deliverAt) {
        const next = new Date(body.deliverAt);
        if (next.getTime() <= Date.now()) throw badRequest('delivery time must be in the future');
        patch.deliverAt = next;
      }
      if (body.timezone) patch.timezone = body.timezone;
      if (body.note !== undefined) patch.note = body.note;
      await app.db.update(capsules).set(patch).where(eq(capsules.id, capsule.id));
      return serialize(await load(app, capsule.id));
    },
  );

  app.delete(
    '/v1/capsules/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      const rows = await app.db.select().from(capsules).where(eq(capsules.id, params.id)).limit(1);
      const capsule = rows[0];
      if (!capsule) throw notFound('capsule');
      if (capsule.senderId !== request.auth.sub) throw forbidden('only the sender may cancel a capsule');
      await app.db.update(capsules).set({ status: 'cancelled' }).where(eq(capsules.id, capsule.id));
      opts.hub.deliver(
        request.auth.sub,
        opts.hub.event('capsule.cancelled', { capsuleId: capsule.id, from: request.auth.sub }),
      );
      reply.status(204);
      return undefined;
    },
  );
}

async function load(app: FastifyInstance, id: string) {
  const rows = await app.db.select().from(capsules).where(eq(capsules.id, id)).limit(1);
  if (!rows[0]) throw notFound('capsule');
  return rows[0]!;
}

function serialize(row: typeof capsules.$inferSelect) {
  return {
    id: row.id,
    senderId: row.senderId,
    recipientId: row.recipientId,
    objectId: row.objectId,
    deliverAt: row.deliverAt.toISOString(),
    timezone: row.timezone,
    status: row.status,
    durationMs: row.durationMs,
    waveform: row.waveform,
    // CapsuleSchema declares note/expiresAt optional, not nullable: a null
    // here fails client-side parsing for every capsule without them.
    note: row.note ?? undefined,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : undefined,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}