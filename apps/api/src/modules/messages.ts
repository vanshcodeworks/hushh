import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  CreateMessageRequestSchema,
  MediaCompleteRequestSchema,
  MediaDownloadResponseSchema,
  MediaUploadRequestSchema,
  MediaUploadResponseSchema,
  ListMessagesQuerySchema,
  MessageSchema,
  PinMessageRequestSchema,
  ReceiptRequestSchema,
  ReactionRequestSchema,
} from '@hushh/contracts';
import { z } from 'zod';
import { messages, mediaObjects, contacts as contactsTable } from '@hushh/database';
import { sha256Base64 } from '../lib/storage.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { RealtimeHub } from '../lib/ws.js';

const UuidParams = z.object({ id: z.string().uuid() });

export function registerMessages(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  /* ---------------- media (ciphertext only) ---------------- */

  app.post('/v1/media/upload-url', { preHandler: [app.authenticate] }, async (request) => {
    const body = MediaUploadRequestSchema.parse(request.body);
    if (body.contentType !== 'application/octet-stream') {
      throw badRequest('only opaque byte streams are accepted; audio is ciphertext');
    }
    const objectId = randomUUID();
    const storageKey = `drops/${request.auth.sub}/${objectId}`;
    await app.db.insert(mediaObjects).values({
      id: objectId,
      ownerId: request.auth.sub,
      byteLength: body.sizeBytes,
      checksumSha256: body.checksumSha256,
      storageKey,
      status: 'pending',
    });
    const presigned = await app.media.presignUpload({ objectId, ownerId: request.auth.sub });
    return MediaUploadResponseSchema.parse({
      objectId,
      uploadUrl: app.media.supportsLocalUpload
        ? `hushh://upload${presigned.uploadUrl}`
        : presigned.uploadUrl,
      method: presigned.method,
      requiredHeaders: presigned.requiredHeaders,
      expiresAt: presigned.expiresAt.toISOString(),
    });
  });

  app.post('/v1/media/complete', { preHandler: [app.authenticate] }, async (request) => {
    const body = MediaCompleteRequestSchema.parse(request.body);
    const rows = await app.db
      .select()
      .from(mediaObjects)
      .where(and(eq(mediaObjects.id, body.objectId), eq(mediaObjects.ownerId, request.auth.sub)))
      .limit(1);
    const object = rows[0];
    if (!object) throw notFound('media object');
    if (object.status === 'complete') return { objectId: object.id, checksumSha256: object.checksumSha256 };

    if (app.media.mode === 'local') {
      const bytes = await app.media.getLocal!(object.storageKey);
      if (sha256Base64(bytes) !== body.checksumSha256) {
        throw conflict('checksum does not match the uploaded ciphertext');
      }
      if (bytes.byteLength !== object.byteLength) {
        throw conflict('uploaded size does not match the declared size');
      }
    }
    await app.db.update(mediaObjects).set({ status: 'complete' }).where(eq(mediaObjects.id, object.id));
    return { objectId: object.id, checksumSha256: object.checksumSha256 };
  });

  app.get(
    '/v1/media/:id/download-url',
    {
      preHandler: [app.authenticate],
          },
    async (request) => {
      const params = request.params as { id: string };
      const rows = await app.db.select().from(mediaObjects).where(eq(mediaObjects.id, params.id)).limit(1);
      const object = rows[0];
      if (!object) throw notFound('media object');
      const allowed = await canReadMedia(app, request.auth.sub, object.id, object.ownerId);
      if (!allowed) throw forbidden('you are not a participant of this media object');

      const presigned = await app.media.presignDownload({ storageKey: object.storageKey });
      return MediaDownloadResponseSchema.parse({
        downloadUrl: app.media.mode === 'local' ? `hushh://download${presigned.downloadUrl}` : presigned.downloadUrl,
        expiresAt: presigned.expiresAt.toISOString(),
        byteLength: object.byteLength,
        checksumSha256: object.checksumSha256,
      });
    },
  );

  /* ---------------- drops ---------------- */

  app.post('/v1/drops', { preHandler: [app.authenticate] }, async (request) => {
    const body = CreateMessageRequestSchema.parse(request.body);
    if (!body.recipientId && !body.roomId) throw badRequest('a Drop requires a recipient or a room');
    if (body.recipientId && body.roomId) throw badRequest('a Drop cannot have both a recipient and a room');

    const existing = await app.db.select().from(messages).where(eq(messages.id, body.id)).limit(1);
    if (existing.length > 0) return toMessage(app, existing[0]!);

    if (body.recipientId) {
      const blocked = await app.db
        .select()
        .from(app.schema.blockedUsers)
        .where(
          or(
            and(
              eq(app.schema.blockedUsers.ownerId, request.auth.sub),
              eq(app.schema.blockedUsers.blockedId, body.recipientId),
            ),
            and(
              eq(app.schema.blockedUsers.ownerId, body.recipientId),
              eq(app.schema.blockedUsers.blockedId, request.auth.sub),
            ),
          ),
        )
        .limit(1);
      if (blocked.length > 0) throw forbidden('cannot message a blocked user');

      const contact = await app.db
        .select()
        .from(contactsTable)
        .where(
          and(
            eq(contactsTable.ownerId, request.auth.sub),
            eq(contactsTable.peerId, body.recipientId),
          ),
        )
        .limit(1);
      if (contact.length === 0) throw forbidden('you can only send Drops to accepted contacts');
    }

    if (body.roomId) {
      const member = await app.db
        .select()
        .from(app.schema.roomMembers)
        .where(
          and(
            eq(app.schema.roomMembers.roomId, body.roomId),
            eq(app.schema.roomMembers.userId, request.auth.sub),
          ),
        )
        .limit(1);
      if (member.length === 0) throw forbidden('you are not a member of this room');

      if (body.replyToId) {
        // A room reply must point at a Drop in the same room; a dangling or
        // cross-room replyToId would render as a reply to nothing.
        const target = await app.db.select().from(messages).where(eq(messages.id, body.replyToId)).limit(1);
        if (!target[0] || target[0].roomId !== body.roomId) {
          throw badRequest('replyToId must reference a Drop in this room');
        }
      }
    }

    const media = await app.db
      .select()
      .from(mediaObjects)
      .where(and(eq(mediaObjects.id, body.objectId), eq(mediaObjects.ownerId, request.auth.sub)))
      .limit(1);
    if (!media[0] || media[0].status !== 'complete') {
      throw badRequest('the referenced ciphertext was not marked complete');
    }

    await app.db.insert(messages).values({
      id: body.id,
      kind: body.kind,
      senderId: request.auth.sub,
      recipientId: body.recipientId ?? null,
      roomId: body.roomId ?? null,
      replyToId: body.replyToId ?? null,
      objectId: body.objectId,
      durationMs: body.durationMs,
      waveform: body.waveform,
      playOnce: body.playOnce,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });

    if (body.recipientId) {
      opts.hub.deliver(
        body.recipientId,
        opts.hub.event('drop.sent', {
          messageId: body.id,
          kind: body.kind,
          from: request.auth.sub,
          roomId: null,
          durationMs: body.durationMs,
          expiresAt: body.expiresAt ?? null,
        }),
      );
    }
    if (body.roomId) {
      const members = await app.db
        .select()
        .from(app.schema.roomMembers)
        .where(eq(app.schema.roomMembers.roomId, body.roomId));
      for (const member of members) {
        if (member.userId === request.auth.sub) continue;
        opts.hub.deliver(
          member.userId,
          opts.hub.event('drop.sent', {
            messageId: body.id,
            kind: 'room_drop',
            from: request.auth.sub,
            roomId: body.roomId,
            durationMs: body.durationMs,
            expiresAt: body.expiresAt ?? null,
          }),
        );
      }
    }

    const created = await app.db.select().from(messages).where(eq(messages.id, body.id)).limit(1);
    return toMessage(app, created[0]!);
  });

  app.get(
    '/v1/drops',
    {
      preHandler: [app.authenticate],
    },
    async (request) => {
      const rawQuery = request.query as { unreadOnly?: unknown };
      // unreadOnly arrives as the string 'true'/'false'; z.coerce.boolean()
      // would turn the string 'false' into true, so normalize it first.
      const query = ListMessagesQuerySchema.parse({
        ...(request.query as Record<string, unknown>),
        unreadOnly: rawQuery.unreadOnly === 'true',
      });

      // Room Drops have no single recipient, so the 1:1 participant filter
      // would hide everyone else's room Drops from a member. Listing a room
      // requires membership and then sees the room's Drops (not only one's own).
      if (query.roomId && !(await isRoomMember(app, query.roomId, request.auth.sub))) {
        throw forbidden('you are not a member of this room');
      }
      const conditions = [
        query.roomId
          ? eq(messages.roomId, query.roomId)
          : or(eq(messages.recipientId, request.auth.sub), eq(messages.senderId, request.auth.sub)),
        isNull(messages.deletedAt),
      ];
      if (query.kind) conditions.push(eq(messages.kind, query.kind));
      if (query.roomId) conditions.push(eq(messages.roomId, query.roomId));
      if (query.senderId) conditions.push(eq(messages.senderId, query.senderId));
      if (query.since) conditions.push(gt(messages.createdAt, new Date(query.since)));
      if (query.unreadOnly) {
        conditions.push(eq(messages.recipientId, request.auth.sub));
        conditions.push(isNull(messages.deliveredAt));
      }
      if (query.cursor) {
        // The cursor is the id of the last message from the previous page.
        const cursorRows = await app.db
          .select({ createdAt: messages.createdAt })
          .from(messages)
          .where(eq(messages.id, query.cursor))
          .limit(1);
        const cursorRow = cursorRows[0];
        if (cursorRow) {
          conditions.push(
            or(
              lt(messages.createdAt, cursorRow.createdAt),
              and(eq(messages.createdAt, cursorRow.createdAt), lt(messages.id, query.cursor)),
            )!,
          );
        }
      }

      // Receipts/reactions ride along as grouped JSON in the SAME query, so
      // list cost stays flat whether this page has 1 row or 50 (no N+1, no
      // follow-up round trips). jsonb_agg over empty joins yields [null], so
      // filter that row out below.
      const rows = await app.db
        .select({
          message: messages,
          reactions: sql<string[]>`coalesce((select jsonb_agg(r.emoji) from ${app.schema.messageReactions} r where r.message_id = ${messages.id}), '[]'::jsonb)`,
          receipts: sql<{ userId: string; type: string; at: string }[]>`
            coalesce((
              select jsonb_agg(jsonb_build_object('userId', mr.user_id, 'type', mr.type, 'at', to_char(mr.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by mr.at)
              from ${app.schema.messageReceipts} mr
              where mr.message_id = ${messages.id}
            ), '[]'::jsonb)`,
        })
        .from(messages)
        .where(and(...conditions))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(query.limit + 1);

      const page = rows.slice(0, query.limit);
      const nextCursor = rows.length > query.limit && page.length > 0 ? page[page.length - 1]!.message.id : undefined;
      return {
        items: page.map((entry) =>
          MessageSchema.parse({
            id: entry.message.id,
            kind: entry.message.kind,
            senderId: entry.message.senderId,
            recipientId: entry.message.recipientId,
            roomId: entry.message.roomId,
            replyToId: entry.message.replyToId,
            objectId: entry.message.objectId,
            durationMs: entry.message.durationMs,
            waveform: entry.message.waveform,
            createdAt: entry.message.createdAt.toISOString(),
            expiresAt: entry.message.expiresAt ? entry.message.expiresAt.toISOString() : null,
            playOnce: entry.message.playOnce,
            deliveredAt: entry.message.deliveredAt ? entry.message.deliveredAt.toISOString() : null,
            readAt: entry.message.readAt ? entry.message.readAt.toISOString() : null,
            reactions: (entry.reactions ?? []).filter(Boolean),
            receipts: entry.receipts ?? [],
            pinnedAt: entry.message.pinnedAt ? entry.message.pinnedAt.toISOString() : null,
          }),
        ),
        nextCursor,
      };
    },
  );

  app.get(
    '/v1/drops/:id',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const rows = await app.db.select().from(messages).where(eq(messages.id, params.id)).limit(1);
      const message = rows[0];
      if (!message) throw notFound('message');
      if (!(await canAccessMessage(app, request.auth.sub, message))) {
        throw forbidden('you are not a participant of this message');
      }
      return toMessage(app, message);
    },
  );

  app.post(
    '/v1/drops/:id/receipt',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      const body = ReceiptRequestSchema.parse(request.body);
      const rows = await app.db.select().from(messages).where(eq(messages.id, params.id)).limit(1);
      const message = rows[0];
      if (!message) throw notFound('message');
      // 1:1: only the recipient. Room Drop: any member except the sender —
      // the per-user row below is their individual listened/delivered state.
      const isDirectRecipient = message.recipientId === request.auth.sub;
      const isRoomRecipient =
        message.roomId !== null &&
        message.senderId !== request.auth.sub &&
        (await isRoomMember(app, message.roomId, request.auth.sub));
      if (!isDirectRecipient && !isRoomRecipient) {
        throw forbidden('only the recipient or a room member may send a receipt');
      }

      await app.db
        .insert(app.schema.messageReceipts)
        .values({
          messageId: message.id,
          userId: request.auth.sub,
          type: body.type,
          at: new Date(body.at),
        })
        .onConflictDoNothing();

      // The global deliveredAt/readAt columns describe the single 1:1
      // recipient; patching them for a multi-recipient room Drop would claim
      // "read" for everyone after the first member's receipt. Room state is
      // exposed per member via `receipts` instead.
      const patch: Record<string, unknown> = {};
      if (isDirectRecipient) {
        if (body.type === 'delivered' && !message.deliveredAt) patch.deliveredAt = new Date(body.at);
        if (body.type === 'read' && !message.readAt) patch.readAt = new Date(body.at);
      }
      if (Object.keys(patch).length > 0) {
        await app.db.update(messages).set(patch).where(eq(messages.id, message.id));
      }

      const eventType =
        body.type === 'delivered'
          ? 'drop.delivered'
          : body.type === 'read'
            ? 'drop.read'
            : 'drop.played';
      opts.hub.deliver(
        message.senderId,
        opts.hub.event(eventType, { messageId: message.id, from: request.auth.sub }),
      );
      reply.status(204);
      return undefined;
    },
  );

  app.post(
    '/v1/drops/:id/reaction',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = ReactionRequestSchema.parse(request.body);
      const rows = await app.db.select().from(messages).where(eq(messages.id, params.id)).limit(1);
      const message = rows[0];
      if (!message) throw notFound('message');
      if (!(await canAccessMessage(app, request.auth.sub, message))) {
        throw forbidden('you are not a participant of this message');
      }
      await app.db
        .insert(app.schema.messageReactions)
        .values({ messageId: message.id, userId: request.auth.sub, emoji: body.emoji })
        .onConflictDoNothing();
      return toMessage(app, message);
    },
  );

  app.post(
    '/v1/drops/:id/pin',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = request.params as { id: string };
      const body = PinMessageRequestSchema.parse(request.body ?? {});
      const rows = await app.db.select().from(messages).where(eq(messages.id, params.id)).limit(1);
      const message = rows[0];
      if (!message) throw notFound('message');
      if (!message.roomId) throw badRequest('only room Drops can be pinned');
      if (!(await isRoomMember(app, message.roomId, request.auth.sub))) {
        throw forbidden('you are not a member of this room');
      }
      // One pin timestamp per Drop (the room UI surfaces the pinned set);
      // any member may pin/unpin, recorded in pinnedBy for audit.
      await app.db
        .update(messages)
        .set(body.pinned ? { pinnedAt: new Date(), pinnedBy: request.auth.sub } : { pinnedAt: null, pinnedBy: null })
        .where(eq(messages.id, message.id));
      const updated = await app.db.select().from(messages).where(eq(messages.id, message.id)).limit(1);
      return toMessage(app, updated[0]!);
    },
  );

  app.delete(
    '/v1/drops/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      const rows = await app.db.select().from(messages).where(eq(messages.id, params.id)).limit(1);
      const message = rows[0];
      if (!message) throw notFound('message');
      if (message.recipientId !== request.auth.sub && message.senderId !== request.auth.sub) {
        throw forbidden('you are not a participant of this message');
      }
      await app.db.update(messages).set({ deletedAt: new Date() }).where(eq(messages.id, message.id));
      reply.status(204);
      return undefined;
    },
  );

  /* ---------------- local ciphertext transport (development only) ---------------- */

  app.put(
    '/v1/media/local/:objectId',
    {
      preHandler: [app.authenticate],
          },
    async (request, reply) => {
      if (app.media.mode !== 'local' || !app.media.putLocal) {
        throw badRequest('direct ciphertext upload is only available in development mode');
      }
      const params = request.params as { objectId: string };
      const rows = await app.db
        .select()
        .from(mediaObjects)
        .where(and(eq(mediaObjects.id, params.objectId), eq(mediaObjects.ownerId, request.auth.sub)))
        .limit(1);
      const object = rows[0];
      if (!object) throw notFound('media object');
      const data = request.body as Buffer;
      if (!Buffer.isBuffer(data)) throw badRequest('expected a raw ciphertext body');
      if (data.byteLength !== object.byteLength) {
        throw conflict('uploaded size does not match the declared size');
      }
      const objectId = (request.query as { objectId?: string }).objectId ?? params.objectId;
      await app.db
        .update(mediaObjects)
        .set({ status: 'complete' })
        .where(eq(mediaObjects.id, objectId));
      await app.media.putLocal(object.storageKey, data);
      reply.status(204);
      return undefined;
    },
  );

  app.get(
    '/v1/media/local/:storageKey',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      if (app.media.mode !== 'local' || !app.media.getLocal) {
        throw badRequest('local ciphertext transport is only available in development mode');
      }
      const params = request.params as { storageKey: string };
      const allowed = await canReadMediaByKey(app, request.auth.sub, params.storageKey);
      if (!allowed) throw forbidden('you are not authorized for this object');
      const bytes = await app.media.getLocal(params.storageKey);
      reply
        .header('content-type', 'application/octet-stream')
        .header('content-length', String(bytes.byteLength))
        .header('cache-control', 'no-store');
      return reply.send(bytes);
    },
  );
}

async function isRoomMember(app: FastifyInstance, roomId: string, userId: string): Promise<boolean> {
  const rows = await app.db
    .select({ userId: app.schema.roomMembers.userId })
    .from(app.schema.roomMembers)
    .where(and(eq(app.schema.roomMembers.roomId, roomId), eq(app.schema.roomMembers.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

type MessageRow = typeof messages.$inferSelect;

async function canAccessMessage(app: FastifyInstance, userId: string, message: MessageRow): Promise<boolean> {
  if (message.senderId === userId || message.recipientId === userId) return true;
  if (message.roomId) return isRoomMember(app, message.roomId, userId);
  return false;
}

async function canReadMedia(
  app: FastifyInstance,
  userId: string,
  objectId: string,
  ownerId: string,
): Promise<boolean> {
  if (ownerId === userId) return true;
  const referenced = await app.db.select().from(messages).where(eq(messages.objectId, objectId));
  if (referenced.length === 0) return false;
  for (const m of referenced) {
    if (await canAccessMessage(app, userId, m)) return true;
  }
  return false;
}

async function canReadMediaByKey(
  app: FastifyInstance,
  userId: string,
  storageKey: string,
): Promise<boolean> {
  const rows = await app.db.select().from(mediaObjects).where(eq(mediaObjects.storageKey, storageKey)).limit(1);
  const object = rows[0];
  if (!object) return false;
  if (object.ownerId === userId) return true;
  const referenced = await app.db.select().from(messages).where(eq(messages.objectId, object.id));
  for (const m of referenced) {
    if (await canAccessMessage(app, userId, m)) return true;
  }
  return false;
}

export async function toMessage(app: FastifyInstance, row: typeof messages.$inferSelect) {
  const [reactions, receiptRows] = await Promise.all([
    app.db
      .select()
      .from(app.schema.messageReactions)
      .where(eq(app.schema.messageReactions.messageId, row.id)),
    app.db
      .select()
      .from(app.schema.messageReceipts)
      .where(eq(app.schema.messageReceipts.messageId, row.id))
      .orderBy(app.schema.messageReceipts.at),
  ]);
  return MessageSchema.parse({
    id: row.id,
    kind: row.kind,
    senderId: row.senderId,
    recipientId: row.recipientId,
    roomId: row.roomId,
    replyToId: row.replyToId,
    objectId: row.objectId,
    durationMs: row.durationMs,
    waveform: row.waveform,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    playOnce: row.playOnce,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    reactions: reactions.map((r) => r.emoji),
    receipts: receiptRows.map((r) => ({ userId: r.userId, type: r.type, at: r.at.toISOString() })),
    pinnedAt: row.pinnedAt ? row.pinnedAt.toISOString() : null,
  });
}

/**
 * Serialize many messages with ONE reactions query instead of one per row.
 * On a 1-OCPU VM a 50-row inbox otherwise costs 51 round trips.
 */
export async function toMessages(app: FastifyInstance, rows: (typeof messages.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  // One batched query each for reactions and receipts (same reason as the
  // reactions batch below: a 50-row room page must not cost 100 round trips).
  const [reactionRows, receiptRows] = await Promise.all([
    app.db.select().from(app.schema.messageReactions).where(inArray(app.schema.messageReactions.messageId, ids)),
    app.db
      .select()
      .from(app.schema.messageReceipts)
      .where(inArray(app.schema.messageReceipts.messageId, ids))
      .orderBy(app.schema.messageReceipts.at),
  ]);
  const byMessage = new Map<string, string[]>();
  for (const reaction of reactionRows) {
    const bucket = byMessage.get(reaction.messageId) ?? [];
    bucket.push(reaction.emoji);
    byMessage.set(reaction.messageId, bucket);
  }
  const receiptsByMessage = new Map<string, { userId: string; type: string; at: string }[]>();
  for (const receipt of receiptRows) {
    const bucket = receiptsByMessage.get(receipt.messageId) ?? [];
    bucket.push({ userId: receipt.userId, type: receipt.type, at: receipt.at.toISOString() });
    receiptsByMessage.set(receipt.messageId, bucket);
  }
  return rows.map((row) =>
    MessageSchema.parse({
      id: row.id,
      kind: row.kind,
      senderId: row.senderId,
      recipientId: row.recipientId,
      roomId: row.roomId,
      replyToId: row.replyToId,
      objectId: row.objectId,
      durationMs: row.durationMs,
      waveform: row.waveform,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      playOnce: row.playOnce,
      deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      reactions: byMessage.get(row.id) ?? [],
      receipts: receiptsByMessage.get(row.id) ?? [],
      pinnedAt: row.pinnedAt ? row.pinnedAt.toISOString() : null,
    }),
  );
}