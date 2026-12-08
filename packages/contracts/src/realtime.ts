import { z } from 'zod';
import { id, isoDate } from './common.js';
import { EndReasonSchema } from './calls.js';

const base = { eventId: z.string().uuid(), at: isoDate };

const callIncoming = z.object({
  ...base,
  type: z.literal('call.incoming'),
  callId: id,
  from: id,
  callerName: z.string().max(64),
  callerFingerprint: z.string(),
});
const callAccepted = z.object({ ...base, type: z.literal('call.accepted'), callId: id, by: id, fingerprint: z.string() });
const callRejected = z.object({ ...base, type: z.literal('call.rejected'), callId: id, by: id, reason: EndReasonSchema });
const callEnded = z.object({ ...base, type: z.literal('call.ended'), callId: id, by: id, reason: EndReasonSchema });
const callOffer = z.object({ ...base, type: z.literal('call.offer'), callId: id, from: id, sdp: z.string().max(100000), fingerprint: z.string() });
const callAnswer = z.object({ ...base, type: z.literal('call.answer'), callId: id, from: id, sdp: z.string().max(100000), fingerprint: z.string() });
const callIce = z.object({
  ...base,
  type: z.literal('call.ice_candidate'),
  callId: id,
  from: id,
  candidate: z.string().max(2000),
  sdpMid: z.string().nullable(),
  sdpMLineIndex: z.number().int().nullable(),
});
const callReconnect = z.object({ ...base, type: z.literal('call.reconnect'), callId: id, from: id });

const dropSent = z.object({
  ...base,
  type: z.literal('drop.sent'),
  messageId: id,
  kind: z.enum(['drop', 'ping', 'voicemail', 'capsule', 'wave', 'room_drop']),
  from: id,
  roomId: id.nullable(),
  durationMs: z.number().int(),
  expiresAt: isoDate.nullable(),
});
const dropReceipt = z.object({
  ...base,
  type: z.enum(['drop.delivered', 'drop.read', 'drop.played', 'drop.expired']),
  messageId: id,
  from: id,
});

const contactEvent = z.object({
  ...base,
  type: z.enum(['contact.requested', 'contact.accepted', 'contact.rejected', 'contact.blocked', 'contact.unblocked']),
  from: id,
  requestId: id.optional(),
});
const identityChanged = z.object({
  ...base,
  type: z.literal('identity.changed'),
  from: id,
  deviceId: z.string(),
  newFingerprint: z.string(),
});
const presence = z.object({ ...base, type: z.literal('presence.updated'), userId: id, availability: z.string() });
const capsuleEvent = z.object({
  ...base,
  type: z.enum(['capsule.scheduled', 'capsule.delivered', 'capsule.cancelled']),
  capsuleId: id,
  from: id,
});
const roomEvent = z.object({
  ...base,
  type: z.enum(['room.invited', 'room.joined', 'room.left', 'room.removed']),
  roomId: id,
  from: id,
  userId: id.optional(),
});
const deviceRevoked = z.object({ ...base, type: z.literal('device.revoked'), deviceId: z.string(), userId: id });
/** Sent once right after a successful hello so clients can mark the socket authenticated. */
const helloAck = z.object({ ...base, type: z.literal('hello.ack'), userId: id, deviceId: z.string() });
const waveEvent = z.object({ ...base, type: z.literal('wave.posted'), waveId: id, from: id });

export const RealtimeEventSchema = z.discriminatedUnion('type', [
  callIncoming,
  callAccepted,
  callRejected,
  callEnded,
  callOffer,
  callAnswer,
  callIce,
  callReconnect,
  dropSent,
  dropReceipt,
  contactEvent,
  identityChanged,
  presence,
  capsuleEvent,
  roomEvent,
  deviceRevoked,
  waveEvent,
  helloAck,
]);
export type RealtimeEvent = z.infer<typeof RealtimeEventSchema>;
export type RealtimeEventType = RealtimeEvent['type'];

export const ClientHelloSchema = z.object({ type: z.literal('hello'), accessToken: z.string() });
export const ClientEventAckSchema = z.object({ type: z.literal('ack'), eventId: z.string().uuid() });
export const ClientCallOfferSchema = z.object({
  type: z.literal('call.offer'),
  callId: id,
  sdp: z.string().max(100000),
  fingerprint: z.string(),
  /** Client-generated id for idempotent relay by the server. */
  eventId: z.string().uuid().optional(),
});
export const ClientCallAnswerSchema = z.object({
  type: z.literal('call.answer'),
  callId: id,
  sdp: z.string().max(100000),
  fingerprint: z.string(),
  eventId: z.string().uuid().optional(),
});
export const ClientCallIceSchema = z.object({
  type: z.literal('call.ice_candidate'),
  callId: id,
  candidate: z.string().max(2000),
  sdpMid: z.string().nullable(),
  sdpMLineIndex: z.number().int().nullable(),
  eventId: z.string().uuid().optional(),
});
export const ClientMessageSchema = z.discriminatedUnion('type', [
  ClientHelloSchema,
  ClientEventAckSchema,
  ClientCallOfferSchema,
  ClientCallAnswerSchema,
  ClientCallIceSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
