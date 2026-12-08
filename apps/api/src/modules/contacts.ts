import { and, eq, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  ContactRequestCreateSchema,
  ContactSchema,
  ContactUpdateSchema,
  QrInvitePayloadSchema,
  VerifyContactSchema,
} from '@hushh/contracts';
import { z } from 'zod';
import { contactRequests, contacts, users } from '@hushh/database';
import { activeDevice } from '../helpers.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const RequestIdSchema = z.object({ requestId: z.string().uuid() });

export function registerContacts(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.get('/v1/contacts', { preHandler: [app.authenticate] }, async (request) => {
    const rows = await app.db.select().from(contacts).where(eq(contacts.ownerId, request.auth.sub));
    if (rows.length === 0) return [];

    // Three queries total instead of three per contact.
    const peerIds = rows.map((row) => row.peerId);
    const [peerRows, identityRows] = await Promise.all([
      app.db.select().from(users).where(inArray(users.id, peerIds)),
      app.db
        .select()
        .from(app.schema.identities)
        .where(inArray(app.schema.identities.userId, peerIds)),
    ]);
    const peerById = new Map(peerRows.map((peer) => [peer.id, peer]));
    const fingerprintById = new Map(identityRows.map((row) => [row.userId, row.fingerprint]));

    const result = [];
    for (const row of rows) {
      const peer = peerById.get(row.peerId);
      if (!peer || peer.deletedAt) continue;
      const currentFingerprint = fingerprintById.get(row.peerId) ?? '';
      result.push(
        ContactSchema.parse({
          id: row.id,
          userId: peer.id,
          username: peer.username,
          displayName: peer.displayName,
          avatarUrl: peer.avatarUrl,
          status: peer.status,
          availability: peer.availability,
          isFavourite: row.favourite,
          isBlocked: false,
          verified: row.verified,
          fingerprintChanged:
            row.verifiedFingerprint !== null && currentFingerprint !== row.verifiedFingerprint,
          fingerprint: currentFingerprint,
          localNotes: row.localNotes,
          lastContactAt: row.lastContactAt ? row.lastContactAt.toISOString() : null,
          createdAt: row.createdAt.toISOString(),
        }),
      );
    }
    return result;
  });

  app.post('/v1/contacts/request', { preHandler: [app.authenticate] }, async (request) => {
    const body = ContactRequestCreateSchema.parse(request.body);
    const device = await activeDevice(request);

    let targetUserId: string;
    let fingerprint: string;

    if (body.qrPayload) {
      const parsed = parseQr(body.qrPayload);
      targetUserId = parsed.userId;
      // The fingerprint in the request is the REQUESTER's identity so the
      // recipient can verify it before accepting (see POST /contacts/accept).
      fingerprint = await currentFingerprintFor(app, request.auth.sub);
    } else if (body.username) {
      const rows = await app.db.select().from(users).where(eq(users.username, body.username)).limit(1);
      const target = rows[0];
      if (!target) throw notFound('no user with that username');
      targetUserId = target.id;
      fingerprint = await currentFingerprintFor(app, request.auth.sub);
    } else if (body.fingerprint) {
      const rows = await app.db
        .select()
        .from(app.schema.identities)
        .where(eq(app.schema.identities.fingerprint, body.fingerprint))
        .limit(2);
      const identity = rows.find((row) => row.userId !== request.auth.sub);
      if (!identity) {
        const self = rows.find((row) => row.userId === request.auth.sub);
        if (self) throw badRequest('you cannot add yourself');
        throw notFound('no user with that identity fingerprint');
      }
      targetUserId = identity.userId;
      // Always record the requester's own identity, never the target's.
      fingerprint = await currentFingerprintFor(app, request.auth.sub);
    } else {
      throw badRequest('provide username, fingerprint or qrPayload');
    }

    if (targetUserId === request.auth.sub) throw badRequest('you cannot add yourself');

    const existing = await app.db
      .select()
      .from(contacts)
      .where(
        and(eq(contacts.ownerId, request.auth.sub), eq(contacts.peerId, targetUserId)),
      )
      .limit(1);
    if (existing.length > 0) throw conflict('already contacts');

    const blocked = await app.db
      .select()
      .from(app.schema.blockedUsers)
      .where(
        or(
          and(
            eq(app.schema.blockedUsers.ownerId, request.auth.sub),
            eq(app.schema.blockedUsers.blockedId, targetUserId),
          ),
          and(
            eq(app.schema.blockedUsers.ownerId, targetUserId),
            eq(app.schema.blockedUsers.blockedId, request.auth.sub),
          ),
        ),
      )
      .limit(1);
    if (blocked.length > 0) throw forbidden('a contact request is not possible while blocking');

    const pending = await app.db
      .select()
      .from(contactRequests)
      .where(
        and(
          eq(contactRequests.fromUserId, request.auth.sub),
          eq(contactRequests.toUserId, targetUserId),
        ),
      )
      .limit(1);
    if (pending[0] && pending[0].status === 'pending') throw conflict('request already pending');

    const row = await app.db
      .insert(contactRequests)
      .values({
        fromUserId: request.auth.sub,
        toUserId: targetUserId,
        fingerprint,
        message: body.message ?? null,
      })
      .returning();

    // for Trust Check; mismatched fingerprints are rejected on accept.
    // The requester fingerprint sent with the request is the identity used
    opts.hub.deliver(
      targetUserId,
      opts.hub.event('contact.requested', {
        from: request.auth.sub,
        requestId: row[0]!.id,
      }),
    );
    return {
      id: row[0]!.id,
      direction: 'outgoing',
      userId: targetUserId,
      username: '',
      displayName: '',
      fingerprint,
      message: body.message,
      createdAt: row[0]!.createdAt.toISOString(),
    };
  });

  app.post('/v1/contacts/accept', { preHandler: [app.authenticate] }, async (request) => {
    const body = RequestIdSchema.parse(request.body);
    const rows = await app.db
      .select()
      .from(contactRequests)
      .where(eq(contactRequests.id, body.requestId))
      .limit(1);
    const requestRow = rows[0];
    if (!requestRow) throw notFound('contact request');
    if (requestRow.toUserId !== request.auth.sub) throw forbidden('this request is not addressed to you');

    // Verify the requester's identity fingerprint before accepting.
    const identity = await app.db
      .select()
      .from(app.schema.identities)
      .where(eq(app.schema.identities.userId, requestRow.fromUserId))
      .limit(1);
    const current = identity[0]?.fingerprint ?? '';
    if (current !== requestRow.fingerprint) {
      throw conflict('requester identity changed; ask them to re-send the request');
    }

    await app.db.update(contactRequests).set({ status: 'accepted' }).where(eq(contactRequests.id, requestRow.id));
    await app.db.transaction(async (tx) => {
      await tx
        .insert(contacts)
        .values({ ownerId: request.auth.sub, peerId: requestRow.fromUserId })
        .onConflictDoNothing();
      await tx
        .insert(contacts)
        .values({ ownerId: requestRow.fromUserId, peerId: request.auth.sub })
        .onConflictDoNothing();
    });
    opts.hub.deliver(
      requestRow.fromUserId,
      opts.hub.event('contact.accepted', { from: request.auth.sub, requestId: requestRow.id }),
    );
    // Clients parse the full Contact (see GET /contacts); return it so the
    // accepted peer appears in the list without a refetch.
    const contactRows = await app.db
      .select()
      .from(contacts)
      .where(and(eq(contacts.ownerId, request.auth.sub), eq(contacts.peerId, requestRow.fromUserId)))
      .limit(1);
    const contactRow = contactRows[0];
    const peerRows = await app.db.select().from(users).where(eq(users.id, requestRow.fromUserId)).limit(1);
    const peer = peerRows[0];
    if (!contactRow || !peer) throw notFound('contact');
    return ContactSchema.parse({
      id: contactRow.id,
      userId: peer.id,
      username: peer.username,
      displayName: peer.displayName,
      avatarUrl: peer.avatarUrl,
      status: peer.status,
      availability: peer.availability,
      isFavourite: contactRow.favourite,
      isBlocked: false,
      verified: contactRow.verified,
      fingerprintChanged:
        contactRow.verifiedFingerprint !== null && current !== contactRow.verifiedFingerprint,
      fingerprint: current,
      localNotes: contactRow.localNotes,
      lastContactAt: contactRow.lastContactAt ? contactRow.lastContactAt.toISOString() : null,
      createdAt: contactRow.createdAt.toISOString(),
    });
  });

  app.post('/v1/contacts/reject', { preHandler: [app.authenticate] }, async (request) => {
    const body = RequestIdSchema.parse(request.body);
    const rows = await app.db
      .select()
      .from(contactRequests)
      .where(eq(contactRequests.id, body.requestId))
      .limit(1);
    const requestRow = rows[0];
    if (!requestRow || requestRow.toUserId !== request.auth.sub) throw notFound('contact request');
    await app.db.update(contactRequests).set({ status: 'rejected' }).where(eq(contactRequests.id, requestRow.id));
    return { rejected: true };
  });

  app.delete(
    '/v1/contacts/:id',
    {
      preHandler: [app.authenticate],
          },
    async (request, reply) => {
      const params = request.params as { id: string };
      await app.db
        .delete(contacts)
        .where(and(eq(contacts.id, params.id), eq(contacts.ownerId, request.auth.sub)));
      reply.status(204);
      return undefined;
    },
  );

  app.patch(
    '/v1/contacts/:id',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      const body = ContactUpdateSchema.parse(request.body ?? {});
      const patch: Record<string, unknown> = {};
      if (body.isFavourite !== undefined) patch.favourite = body.isFavourite;
      if (body.localNotes !== undefined) patch.localNotes = body.localNotes;
      if (body.notificationsMuted !== undefined) patch.notificationsMuted = body.notificationsMuted;
      if (Object.keys(patch).length > 0) {
        await app.db
          .update(contacts)
          .set(patch)
          .where(and(eq(contacts.id, params.id), eq(contacts.ownerId, request.auth.sub)));
      }
      const contactRows = await app.db
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, params.id), eq(contacts.ownerId, request.auth.sub)))
        .limit(1);
      const contactRow = contactRows[0];
      if (!contactRow) throw notFound('contact');
      // Clients parse the full Contact (see GET /contacts); return it rather
      // than an ack object they cannot validate.
      return serializeContact(app, contactRow);
    },
  );

  app.post(
    '/v1/contacts/:id/block',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      const peer = await app.db.select().from(users).where(eq(users.id, params.id)).limit(1);
      if (!peer[0]) throw notFound('user');
      await app.db
        .insert(app.schema.blockedUsers)
        .values({ ownerId: request.auth.sub, blockedId: params.id })
        .onConflictDoNothing();
      await app.db
        .delete(contacts)
        .where(and(eq(contacts.ownerId, request.auth.sub), eq(contacts.peerId, params.id)));
      return { blocked: true };
    },
  );

  app.post(
    '/v1/contacts/:id/unblock',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      await app.db
        .delete(app.schema.blockedUsers)
        .where(
          and(
            eq(app.schema.blockedUsers.ownerId, request.auth.sub),
            eq(app.schema.blockedUsers.blockedId, params.id),
          ),
        );
      return { unblocked: true };
    },
  );

  app.post(
    '/v1/contacts/:id/verify',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      const body = VerifyContactSchema.parse(request.body);
      const identity = await app.db
        .select()
        .from(app.schema.identities)
        .where(eq(app.schema.identities.userId, params.id))
        .limit(1);
      const current = identity[0]?.fingerprint ?? '';
      if (body.fingerprint !== current) {
        return { verified: false, fingerprint: current, reason: 'fingerprint does not match the scanned or entered value' };
      }
      await app.db
        .update(contacts)
        .set({ verified: true, verifiedFingerprint: current })
        .where(
          and(eq(contacts.ownerId, request.auth.sub), eq(contacts.peerId, params.id)),
        );
      return { verified: true, fingerprint: current };
    },
  );

  app.get('/v1/contacts/requests', { preHandler: [app.authenticate] }, async (request) => {
    const incoming = await app.db
      .select()
      .from(contactRequests)
      .where(and(eq(contactRequests.toUserId, request.auth.sub), eq(contactRequests.status, 'pending')));
    const outgoing = await app.db
      .select()
      .from(contactRequests)
      .where(and(eq(contactRequests.fromUserId, request.auth.sub), eq(contactRequests.status, 'pending')));
    const describe = async (
      row: typeof incoming[number] | typeof outgoing[number],
      direction: 'incoming' | 'outgoing',
      peerId: string,
    ) => {
      const peer = await app.db.select().from(users).where(eq(users.id, peerId)).limit(1);
      return {
        id: row.id,
        direction,
        userId: peerId,
        username: peer[0]?.username ?? '',
        displayName: peer[0]?.displayName ?? '',
        fingerprint: row.fingerprint,
        message: row.message ?? undefined,
        createdAt: row.createdAt.toISOString(),
      };
    };
    return {
      incoming: await Promise.all(incoming.map((r) => describe(r, 'incoming', r.fromUserId))),
      outgoing: await Promise.all(outgoing.map((r) => describe(r, 'outgoing', r.toUserId))),
    };
  });
}

/** Serialize one contact row in exactly the GET /contacts shape. */
async function serializeContact(app: FastifyInstance, row: typeof contacts.$inferSelect) {
  const peer = (await app.db.select().from(users).where(eq(users.id, row.peerId)).limit(1))[0];
  if (!peer || peer.deletedAt) throw notFound('contact');
  const identity = (
    await app.db.select().from(app.schema.identities).where(eq(app.schema.identities.userId, row.peerId)).limit(1)
  )[0];
  const currentFingerprint = identity?.fingerprint ?? '';
  return ContactSchema.parse({
    id: row.id,
    userId: peer.id,
    username: peer.username,
    displayName: peer.displayName,
    avatarUrl: peer.avatarUrl,
    status: peer.status,
    availability: peer.availability,
    isFavourite: row.favourite,
    isBlocked: false,
    verified: row.verified,
    fingerprintChanged: row.verifiedFingerprint !== null && currentFingerprint !== row.verifiedFingerprint,
    fingerprint: currentFingerprint,
    localNotes: row.localNotes,
    lastContactAt: row.lastContactAt ? row.lastContactAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  });
}

async function currentFingerprintFor(app: FastifyInstance, userId: string): Promise<string> {
  const rows = await app.db
    .select()
    .from(app.schema.identities)
    .where(eq(app.schema.identities.userId, userId))
    .limit(1);
  return rows[0]?.fingerprint ?? '';
}

/** Strictly parse a scanned QR payload; never trust unvalidated QR content. */
export function parseQr(raw: string): { userId: string; fingerprint: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw badRequest('QR payload is not valid JSON');
  }
  const validated = QrInvitePayloadSchema.safeParse(parsed);
  if (!validated.success) throw badRequest('QR payload is not a HUSHH contact identity', validated.error.flatten());
  if (validated.data.fingerprint.length !== 64) throw badRequest('QR fingerprint is malformed');
  return { userId: validated.data.userId, fingerprint: validated.data.fingerprint };
}