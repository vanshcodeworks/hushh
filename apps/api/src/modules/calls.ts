import { randomUUID } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { EndReasonSchema, StartCallRequestSchema, CallEndRequestSchema, CallAnswerRequestSchema } from '@hushh/contracts';
import { z } from 'zod';
import { callEvents, calls } from '@hushh/database';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const RING_TIMEOUT_SECONDS = 30;

export const callStateMachine = {
  RING_TIMEOUT_SECONDS,
} as const;

export function registerCalls(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.post('/v1/calls', { preHandler: [app.authenticate] }, async (request) => {
    const body = StartCallRequestSchema.parse(request.body);
    if (body.calleeId === request.auth.sub) throw badRequest('you cannot call yourself');

    const contact = await app.db
      .select()
      .from(app.schema.contacts)
      .where(
        and(
          eq(app.schema.contacts.ownerId, request.auth.sub),
          eq(app.schema.contacts.peerId, body.calleeId),
        ),
      )
      .limit(1);
    if (contact.length === 0) throw forbidden('you can only call accepted contacts');

    const peerBusy = await app.db
      .select()
      .from(calls)
      .where(
        and(
          eq(calls.status, 'ringing'),
          or(eq(calls.callerId, body.calleeId), eq(calls.calleeId, body.calleeId)),
        ),
      )
      .limit(1);
    if (peerBusy.length > 0) throw conflict('the other party is already being called');

    const callerDevice = await app.db
      .select()
      .from(app.schema.devices)
      .where(eq(app.schema.devices.id, request.auth.deviceId))
      .limit(1);

    const identity = await app.db
      .select()
      .from(app.schema.identities)
      .where(eq(app.schema.identities.userId, body.calleeId))
      .limit(1);

    const callId = randomUUID();
    await app.db.insert(calls).values({
      id: callId,
      callerId: request.auth.sub,
      calleeId: body.calleeId,
      status: 'ringing',
      direction: 'outgoing',
      peerFingerprint: identity[0]?.fingerprint ?? null,
    });
    await app.db.insert(callEvents).values({ callId, type: 'created', actorId: request.auth.sub });

    opts.hub.deliver(
      body.calleeId,
      opts.hub.event('call.incoming', {
        callId,
        from: request.auth.sub,
        callerName: '',
        callerFingerprint: callerDevice[0]?.fingerprint ?? '',
      }),
    );
    void body.offerFingerprint;
    return {
      id: callId,
      callerId: request.auth.sub,
      calleeId: body.calleeId,
      status: 'ringing',
      direction: 'outgoing',
      startedAt: new Date().toISOString(),
      connectedAt: null,
      endedAt: null,
      durationSeconds: 0,
      endReason: null,
      peerFingerprint: identity[0]?.fingerprint ?? null,
      identityVerified: false,
    };
  });

  app.post(
    '/v1/calls/:id/accept',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = CallAnswerRequestSchema.parse(request.body ?? {});
      const rows = await app.db.select().from(calls).where(eq(calls.id, params.id)).limit(1);
      const call = rows[0];
      if (!call) throw notFound('call');
      if (call.calleeId !== request.auth.sub) throw forbidden('only the callee may accept');
      if (call.status !== 'ringing') throw conflict('call is not ringing');

      const callerDevice = await app.db
        .select()
        .from(app.schema.devices)
        .where(eq(app.schema.devices.userId, call.callerId))
        .limit(1);

      await app.db
        .update(calls)
        .set({ status: 'connecting', identityVerified: Boolean(body.verifiedFingerprint) })
        .where(eq(calls.id, call.id));
      await app.db.insert(callEvents).values({ callId: call.id, type: 'accepted', actorId: request.auth.sub });

      opts.hub.deliver(
        call.callerId,
        opts.hub.event('call.accepted', {
          callId: call.id,
          by: request.auth.sub,
          fingerprint: body.answerFingerprint ?? '',
        }),
      );
      void callerDevice;
      // Clients parse the full Call (see GET /calls/history); return the
      // updated row so accepting never fails client-side schema validation.
      const updated = await app.db.select().from(calls).where(eq(calls.id, call.id)).limit(1);
      return serializeCall(updated[0]!);
    },
  );

  app.post(
    '/v1/calls/:id/reject',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = CallEndRequestSchema.parse(request.body ?? {});
      return endCall(app, opts, params.id, request.auth.sub, 'rejected');
    },
  );

  app.post(
    '/v1/calls/:id/end',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = CallEndRequestSchema.parse(request.body ?? {});
      return endCall(app, opts, params.id, request.auth.sub, body.reason ?? 'normal');
    },
  );

  app.get('/v1/calls/history', { preHandler: [app.authenticate] }, async (request) => {
    const rows = await app.db.select().from(calls).where(
      or(eq(calls.callerId, request.auth.sub), eq(calls.calleeId, request.auth.sub)),
    );
    rows.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    return rows.slice(0, 100).map(serializeCall);
  });
}

export async function endCall(
  app: FastifyInstance,
  opts: { hub: RealtimeHub },
  callId: string,
  actorId: string,
  reason: z.infer<typeof EndReasonSchema>,
) {
  const rows = await app.db.select().from(calls).where(eq(calls.id, callId)).limit(1);
  const call = rows[0];
  if (!call) throw notFound('call');
  if (call.callerId !== actorId && call.calleeId !== actorId) throw forbidden('not a participant');
  if (call.status === 'ringing') {
    // A "rejected" or ended-before-answer outcome is recorded distinctly so the
    // caller sees "declined" rather than a missed call.
    const terminal = reason === 'rejected' ? 'declined' : 'missed';
    await app.db
      .update(calls)
      .set({ status: terminal, endReason: reason, endedAt: new Date() })
      .where(eq(calls.id, call.id));
  } else {
    const duration = call.connectedAt
      ? Math.max(0, Math.round((Date.now() - call.connectedAt.getTime()) / 1000))
      : 0;
    await app.db
      .update(calls)
      .set({
        status: 'ended',
        endReason: reason,
        endedAt: new Date(),
        durationSeconds: call.durationSeconds || duration,
      })
      .where(eq(calls.id, call.id));
  }
  await app.db.insert(callEvents).values({ callId: call.id, type: 'ended', actorId });
  const peerId = call.callerId === actorId ? call.calleeId : call.callerId;
  opts.hub.deliver(peerId, opts.hub.event('call.ended', { callId: call.id, by: actorId, reason }));
  // Clients parse the full Call (see GET /calls/history); return the updated
  // row rather than an ack object they cannot validate.
  const updated = await app.db.select().from(calls).where(eq(calls.id, call.id)).limit(1);
  return serializeCall(updated[0]!);
}

export function serializeCall(row: typeof calls.$inferSelect) {
  return {
    id: row.id,
    callerId: row.callerId,
    calleeId: row.calleeId,
    status: row.status,
    direction: row.direction,
    startedAt: row.startedAt.toISOString(),
    connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    durationSeconds: row.durationSeconds,
    endReason: row.endReason,
    peerFingerprint: row.peerFingerprint,
    identityVerified: row.identityVerified,
  };
}