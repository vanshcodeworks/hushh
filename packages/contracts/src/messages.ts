import { z } from 'zod';
import { base64, id, isoDate, pagination } from './common.js';

export const MessageKindSchema = z.enum(['drop', 'ping', 'voicemail', 'capsule', 'wave', 'room_drop']);
export type MessageKind = z.infer<typeof MessageKindSchema>;

export const DeliveryStateSchema = z.enum(['queued', 'uploading', 'sent', 'delivered', 'read', 'failed', 'expired']);
export type DeliveryState = z.infer<typeof DeliveryStateSchema>;

/**
 * Encrypted envelope. `ciphertext` is base64 of an AEAD-encrypted Opus file.
 * The server MUST treat this field as opaque bytes and never attempt to parse audio.
 */
export const EncryptedEnvelopeSchema = z.object({
  version: z.literal(1),
  algorithm: z.enum(['XChaCha20-Poly1305', 'AES-256-GCM']),
  nonce: base64,
  ciphertext: base64,
  ephemeralPublicKey: base64,
  wrappedKeys: z.record(z.string(), base64),
});
export type EncryptedEnvelope = z.infer<typeof EncryptedEnvelopeSchema>;

export const WaveformSchema = z.array(z.number().min(0).max(1)).max(160);
export type Waveform = z.infer<typeof WaveformSchema>;

export const CreateMessageRequestSchema = z.object({
  /** Client-generated UUID v4; used for idempotency/de-duplication. */
  id,
  kind: MessageKindSchema,
  recipientId: id.optional(),
  roomId: id.optional(),
  replyToId: id.optional(),
  objectId: id,
  durationMs: z.number().int().min(1).max(3600000),
  waveform: WaveformSchema,
  expiresAt: isoDate.optional(),
  playOnce: z.boolean().default(false),
  reactions: z.array(z.string().max(8)).max(20).default([]),
});
export type CreateMessageRequest = z.infer<typeof CreateMessageRequestSchema>;

/**
 * One member's receipt for a message. For 1:1 Drops this mirrors the single
 * `deliveredAt`/`readAt`; for room Drops (many recipients) the global fields
 * stay null and per-member state lives here — one row per user/type, the
 * strongest receipt that user sent.
 */
export const MessageReceiptSchema = z.object({
  userId: id,
  type: z.enum(['delivered', 'read', 'played']),
  at: isoDate,
});
export type MessageReceipt = z.infer<typeof MessageReceiptSchema>;

export const MessageSchema = z.object({
  id,
  kind: MessageKindSchema,
  senderId: id,
  recipientId: id.nullable(),
  roomId: id.nullable(),
  replyToId: id.nullable(),
  objectId: id,
  durationMs: z.number().int(),
  waveform: WaveformSchema,
  createdAt: isoDate,
  expiresAt: isoDate.nullable(),
  playOnce: z.boolean(),
  deliveredAt: isoDate.nullable(),
  readAt: isoDate.nullable(),
  reactions: z.array(z.string()),
  /**
   * Per-user receipts (room Drops especially). Defaults to [] so payloads
   * from older servers still parse.
   */
  receipts: z.array(MessageReceiptSchema).default([]),
  /**
   * When this (room) Drop was pinned, else null. Defaults to null so
   * payloads from older servers still parse.
   */
  pinnedAt: isoDate.nullable().default(null),
});
export type Message = z.infer<typeof MessageSchema>;

/** Pin/unpin a room Drop. `pinned: false` unpins. */
export const PinMessageRequestSchema = z.object({ pinned: z.boolean().default(true) });
export type PinMessageRequest = z.infer<typeof PinMessageRequestSchema>;

export const ListMessagesQuerySchema = pagination.extend({
  kind: MessageKindSchema.optional(),
  senderId: id.optional(),
  roomId: id.optional(),
  since: isoDate.optional(),
  unreadOnly: z.coerce.boolean().default(false),
});
export type ListMessagesQuery = z.infer<typeof ListMessagesQuerySchema>;

export const ReceiptRequestSchema = z.object({
  type: z.enum(['delivered', 'read', 'played']),
  at: isoDate,
});
export type ReceiptRequest = z.infer<typeof ReceiptRequestSchema>;

export const ReactionRequestSchema = z.object({ emoji: z.string().min(1).max(8) });
export type ReactionRequest = z.infer<typeof ReactionRequestSchema>;

export const MediaUploadRequestSchema = z.object({
  contentType: z.literal('application/octet-stream'),
  sizeBytes: z.number().int().min(1).max(25 * 1024 * 1024),
  checksumSha256: base64,
  filenameHint: z.string().max(128).optional(),
});
export type MediaUploadRequest = z.infer<typeof MediaUploadRequestSchema>;

export const MediaUploadResponseSchema = z.object({
  objectId: id,
  uploadUrl: z.string().url(),
  method: z.literal('PUT'),
  requiredHeaders: z.record(z.string()),
  expiresAt: isoDate,
});
export type MediaUploadResponse = z.infer<typeof MediaUploadResponseSchema>;

export const MediaCompleteRequestSchema = z.object({ objectId: id, checksumSha256: base64 });
export type MediaCompleteRequest = z.infer<typeof MediaCompleteRequestSchema>;

export const MediaDownloadResponseSchema = z.object({
  downloadUrl: z.string().url(),
  expiresAt: isoDate,
  byteLength: z.number().int(),
  checksumSha256: z.string(),
});
export type MediaDownloadResponse = z.infer<typeof MediaDownloadResponseSchema>;
