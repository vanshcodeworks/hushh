import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { CreateWaveRequestSchema, WaveReactionRequestSchema } from '@hushh/contracts';
import { z } from 'zod';
import { waves, waveRecipients, waveReactions } from '@hushh/database';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const UuidParams = z.object({ id: z.string().uuid() });

export function registerWave(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.post('/v1/wave', { preHandler: [app.authenticate] }, async (request) => {
    const body = CreateWaveRequestSchema.parse(request.body);
    const expiresAt = new Date(body.expiresAt);
    if (expiresAt.getTime() <= Date.now()) throw badRequest('a Wave must expire in the future');

    // Only accepted contacts may see a Wave.
    const allowed = new Set<string>();
    for (const peerId of body.recipientIds) {
      const contact = await app.db
        .select()
        .from(app.schema.contacts)
        .where(and(eq(app.schema.contacts.ownerId, request.auth.sub), eq(app.schema.contacts.peerId, peerId)))
        .limit(1);
      if (contact.length > 0) allowed.add(peerId);
    }
    if (allowed.size === 0) throw forbidden('a Wave requires at least one accepted contact');

    const id = body.id ?? randomUUID();
    await app.db.insert(waves).values({
      id,
      authorId: request.auth.sub,
      objectId: body.objectId,
      caption: body.caption ?? null,
      durationMs: body.durationMs,
      waveform: body.waveform,
      expiresAt,
    });
    for (const peerId of allowed) {
      await app.db.insert(waveRecipients).values({ waveId: id, userId: peerId }).onConflictDoNothing();
      opts.hub.deliver(peerId, opts.hub.event('wave.posted', { waveId: id, from: request.auth.sub }));
    }
    const [row] = await decorate(app, [await load(app, id)], request.auth.sub);
    return row;
  });

  app.get('/v1/wave', { preHandler: [app.authenticate] }, async (request) => {
    const mine = await app.db.select().from(waves).where(eq(waves.authorId, request.auth.sub));
    const visible = await app.db.select().from(waveRecipients).where(eq(waveRecipients.userId, request.auth.sub));
    const ids = [...new Set(visible.map((v) => v.waveId))];
    const others =
      ids.length > 0
        ? await app.db.select().from(waves).where(inArray(waves.id, ids))
        : [];
    const rows = [...mine, ...others];
    return decorate(app, rows.filter((w) => w.status === 'active'), request.auth.sub);
  });

  app.post(
    '/v1/wave/:id/view',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      await app.db
        .update(waveRecipients)
        .set({ viewedAt: new Date() })
        .where(and(eq(waveRecipients.waveId, params.id), eq(waveRecipients.userId, request.auth.sub)));
      return { viewed: true };
    },
  );

  app.post(
    '/v1/wave/:id/react',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = WaveReactionRequestSchema.parse(request.body);
      const rows = await app.db.select().from(waves).where(eq(waves.id, params.id)).limit(1);
      const wave = rows[0];
      if (!wave) throw notFound('wave');
      await app.db
        .insert(waveReactions)
        .values({ waveId: wave.id, userId: request.auth.sub, emoji: body.emoji })
        .onConflictDoNothing();
      const [row] = await decorate(app, [await load(app, wave.id)], request.auth.sub);
      return row;
    },
  );

  app.delete(
    '/v1/wave/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      const rows = await app.db.select().from(waves).where(eq(waves.id, params.id)).limit(1);
      const wave = rows[0];
      if (!wave) throw notFound('wave');
      if (wave.authorId !== request.auth.sub) throw forbidden('only the author may delete a Wave');
      await app.db.update(waves).set({ status: 'deleted' }).where(eq(waves.id, wave.id));
      reply.status(204);
      return undefined;
    },
  );
}

async function load(app: FastifyInstance, id: string) {
  const rows = await app.db.select().from(waves).where(eq(waves.id, id)).limit(1);
  if (!rows[0]) throw notFound('wave');
  return rows[0]!;
}

/**
 * WaveSchema requires `reactionCounts` and `viewed`, which are not columns on
 * wave_statuses. Both are derived in one batched query so a list of N waves
 * does not cost N queries (and so the response validates).
 */
function serialize(
  row: typeof waves.$inferSelect,
  reactionCounts: Record<string, number> = {},
  viewed = false,
  recipientIds: string[] = [],
) {
  return {
    id: row.id,
    authorId: row.authorId,
    objectId: row.objectId,
    durationMs: row.durationMs,
    waveform: row.waveform,
    status: row.status,
    viewCount: row.viewCount,
    createdAt: row.createdAt.toISOString(),
    // WaveSchema declares caption optional, not nullable: a null here fails
    // client-side parsing for every wave created without a caption.
    caption: row.caption ?? undefined,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : undefined,
    reactionCounts,
    viewed,
    recipientIds,
  };
}

/** Aggregate reaction counts and the viewer's `viewed` flag for many waves. */
async function decorate(
  app: FastifyInstance,
  rows: (typeof waves.$inferSelect)[],
  viewerId: string,
) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [reactionRows, viewedRows, recipientRows] = await Promise.all([
    app.db.select().from(waveReactions).where(inArray(waveReactions.waveId, ids)),
    app.db
      .select()
      .from(waveRecipients)
      .where(and(inArray(waveRecipients.waveId, ids), eq(waveRecipients.userId, viewerId))),
    app.db.select().from(waveRecipients).where(inArray(waveRecipients.waveId, ids)),
  ]);

  const counts = new Map<string, Record<string, number>>();
  for (const reaction of reactionRows) {
    const bucket = counts.get(reaction.waveId) ?? {};
    bucket[reaction.emoji] = (bucket[reaction.emoji] ?? 0) + 1;
    counts.set(reaction.waveId, bucket);
  }
  const viewedIds = new Set(viewedRows.filter((row) => row.viewedAt !== null).map((row) => row.waveId));
  const recipientsByWave = new Map<string, string[]>();
  for (const recipient of recipientRows) {
    const bucket = recipientsByWave.get(recipient.waveId) ?? [];
    bucket.push(recipient.userId);
    recipientsByWave.set(recipient.waveId, bucket);
  }

  return rows.map((row) =>
    serialize(row, counts.get(row.id) ?? {}, viewedIds.has(row.id), recipientsByWave.get(row.id) ?? []),
  );
}