import { z } from 'zod';
import { id, isoDate } from './common.js';

export const CallStatusSchema = z.enum([
  'ringing',
  'connecting',
  'connected',
  'reconnecting',
  'ended',
  'missed',
  'declined',
  'busy',
  'failed',
]);
export type CallStatus = z.infer<typeof CallStatusSchema>;

export const EndReasonSchema = z.enum([
  'normal',
  'rejected',
  'busy',
  'timeout',
  'network',
  'identity_mismatch',
  'revoked',
  'error',
]);
export type EndReason = z.infer<typeof EndReasonSchema>;

export const StartCallRequestSchema = z.object({
  calleeId: id,
  /** DTLS-SRTP certificate fingerprint of the caller's PeerConnection, base64 SHA-256. */
  offerFingerprint: z.string().optional(),
});
export type StartCallRequest = z.infer<typeof StartCallRequestSchema>;

export const CallSchema = z.object({
  id,
  callerId: id,
  calleeId: id,
  status: CallStatusSchema,
  direction: z.enum(['incoming', 'outgoing']),
  startedAt: isoDate,
  connectedAt: isoDate.nullable(),
  endedAt: isoDate.nullable(),
  durationSeconds: z.number().int(),
  endReason: EndReasonSchema.nullable(),
  peerFingerprint: z.string().nullable(),
  identityVerified: z.boolean(),
});
export type Call = z.infer<typeof CallSchema>;

export const CallAnswerRequestSchema = z.object({
  answerFingerprint: z.string().optional(),
  verifiedFingerprint: z.string().optional(),
});
export type CallAnswerRequest = z.infer<typeof CallAnswerRequestSchema>;

export const CallEndRequestSchema = z.object({ reason: EndReasonSchema.default('normal') });
export type CallEndRequest = z.infer<typeof CallEndRequestSchema>;

/** Well-defined lifecycle states for the client-side call state machine. */
export const CALL_STATES = [
  'idle',
  'outgoing:ringing',
  'outgoing:connecting',
  'incoming:ringing',
  'connecting',
  'connected',
  'reconnecting',
  'ending',
  'ended',
] as const;
export type CallState = (typeof CALL_STATES)[number];

export const CALL_TRANSITIONS: Record<CallState, readonly CallState[]> = {
  idle: ['outgoing:ringing', 'incoming:ringing'],
  'outgoing:ringing': ['outgoing:connecting', 'ending', 'ended'],
  'outgoing:connecting': ['connected', 'reconnecting', 'ending', 'ended'],
  'incoming:ringing': ['connecting', 'ending', 'ended'],
  connecting: ['connected', 'reconnecting', 'ending', 'ended'],
  connected: ['reconnecting', 'ending', 'ended'],
  // Repeated network loss must be tolerated (idempotent) rather than dropped.
  reconnecting: ['connected', 'reconnecting', 'ending', 'ended'],
  ending: ['ended'],
  ended: ['idle'],
};

export function canTransition(from: CallState, to: CallState): boolean {
  return (CALL_TRANSITIONS[from] as readonly CallState[]).includes(to);
}
