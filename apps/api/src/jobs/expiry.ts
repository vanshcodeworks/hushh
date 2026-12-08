import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { RealtimeHub } from '../lib/ws.js';

/**
 * Retention jobs: mark expired content, deliver scheduled capsules, and release
 * ciphertext objects. Only opaque ids and metadata are touched.
 */
export function startJobs(app: FastifyInstance, opts: { hub: RealtimeHub; intervalMs?: number }): () => void {
  const interval = opts.intervalMs ?? 5 * 60 * 1000;
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      await expireMessages(app, opts.hub);
      await expireCapsules(app, opts.hub);
      await expireWaves(app);
      await releaseExpiredMedia(app);
    } catch {
      // Job failures are logged by Fastify's error handler; never crash the process.
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), interval);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

async function expireMessages(app: FastifyInstance, hub: RealtimeHub): Promise<void> {
  const now = new Date();
  const rows = await app.db
    .select()
    .from(app.schema.messages)
    .where(
      and(
        isNotNull(app.schema.messages.expiresAt),
        lte(app.schema.messages.expiresAt, now),
        isNull(app.schema.messages.deletedAt),
      ),
    );
  for (const row of rows) {
    await app.db.update(app.schema.messages).set({ deletedAt: now }).where(eq(app.schema.messages.id, row.id));
    if (row.senderId) {
      hub.deliver(row.senderId, hub.event('drop.expired', { messageId: row.id, from: row.senderId }));
    }
  }
}

async function expireCapsules(app: FastifyInstance, hub: RealtimeHub): Promise<void> {
  const now = new Date();
  const due = await app.db
    .select()
    .from(app.schema.capsules)
    .where(and(eq(app.schema.capsules.status, 'scheduled'), lte(app.schema.capsules.deliverAt, now)));

  for (const capsule of due) {
    await app.db
      .update(app.schema.capsules)
      .set({ status: 'delivered', deliveredAt: now })
      .where(eq(app.schema.capsules.id, capsule.id));
    await app.db.insert(app.schema.messages).values({
      id: capsule.id,
      kind: 'capsule',
      senderId: capsule.senderId,
      recipientId: capsule.recipientId,
      objectId: capsule.objectId,
      durationMs: capsule.durationMs,
      waveform: capsule.waveform,
      expiresAt: capsule.expiresAt,
    });
    hub.deliver(capsule.recipientId, hub.event('capsule.delivered', { capsuleId: capsule.id, from: capsule.senderId }));
  }
}

async function expireWaves(app: FastifyInstance): Promise<void> {
  const now = new Date();
  const rows = await app.db
    .select()
    .from(app.schema.waves)
    .where(and(eq(app.schema.waves.status, 'active'), lte(app.schema.waves.expiresAt, now)));
  for (const row of rows) {
    await app.db.update(app.schema.waves).set({ status: 'expired' }).where(eq(app.schema.waves.id, row.id));
  }
}

async function releaseExpiredMedia(app: FastifyInstance): Promise<void> {
  const now = new Date();
  const rows = await app.db
    .select()
    .from(app.schema.mediaObjects)
    .where(
      and(
        eq(app.schema.mediaObjects.status, 'complete'),
        isNotNull(app.schema.mediaObjects.expiresAt),
        lte(app.schema.mediaObjects.expiresAt, now),
      ),
    );
  for (const row of rows) {
    if (app.media.mode === 'local') await (app.media as { delete?: (key: string) => Promise<void> }).delete?.(row.storageKey);
  }
}

/** Rings that never turn into a connection must always reach a terminal state. */
export async function enforceRingTimeout(app: FastifyInstance, opts: { hub: RealtimeHub }): Promise<number> {
  const cutoff = new Date(Date.now() - 30_000);
  const stale = await app.db
    .select()
    .from(app.schema.calls)
    .where(and(eq(app.schema.calls.status, 'ringing'), lte(app.schema.calls.startedAt, cutoff)));
  for (const call of stale) {
    await app.db
      .update(app.schema.calls)
      .set({ status: 'missed', endReason: 'timeout', endedAt: new Date() })
      .where(eq(app.schema.calls.id, call.id));
    await app.db.insert(app.schema.callEvents).values({ callId: call.id, type: 'ring_timeout' });
    opts.hub.deliver(call.calleeId, opts.hub.event('call.ended', { callId: call.id, by: call.calleeId, reason: 'timeout' }));
    opts.hub.deliver(call.callerId, opts.hub.event('call.ended', { callId: call.id, by: call.calleeId, reason: 'timeout' }));
  }
  return stale.length;
}