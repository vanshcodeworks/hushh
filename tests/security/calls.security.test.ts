import { describe, expect, it } from 'vitest';
import {
  CALL_STATES,
  CallEndRequestSchema,
  CallSchema,
  CallStatusSchema,
  EndReasonSchema,
  canTransition,
} from '../../packages/contracts/src/calls.js';
import { RealtimeEventSchema } from '../../packages/contracts/src/realtime.js';

const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const callId = '33333333-3333-4333-8333-333333333333';
const at = '2026-12-07T12:00:00.000Z';

describe('call state machine invariants', () => {
  it('starts only from idle and never re-enters an active state from ended', () => {
    expect(CALL_STATES).toHaveLength(9);
    expect(canTransition('idle', 'outgoing:ringing')).toBe(true);
    expect(canTransition('idle', 'incoming:ringing')).toBe(true);
    expect(canTransition('idle', 'connected')).toBe(false);
    expect(canTransition('ended', 'connected')).toBe(false);
    expect(canTransition('ended', 'outgoing:ringing')).toBe(false);
    expect(canTransition('connected', 'reconnecting')).toBe(true);
    expect(canTransition('reconnecting', 'connected')).toBe(true);
  });

  it('requires ending before a new call can start from ended', () => {
    expect(canTransition('ended', 'idle')).toBe(true);
    expect(canTransition('idle', 'ended')).toBe(false);
    expect(canTransition('outgoing:ringing', 'connected')).toBe(false);
    expect(canTransition('outgoing:ringing', 'outgoing:connecting')).toBe(true);
  });

  it('models identity mismatches, revocation and ring timeout as explicit end reasons', () => {
    for (const reason of ['identity_mismatch', 'revoked', 'timeout', 'network'] as const) {
      expect(EndReasonSchema.safeParse(reason).success).toBe(true);
    }
    expect(CallEndRequestSchema.parse({})).toEqual({ reason: 'normal' });
    expect(CallStatusSchema.safeParse('connected').success).toBe(true);
  });

  it('never accepts plaintext fields in a call record', () => {
    const call = {
      id: callId,
      callerId: userA,
      calleeId: userB,
      status: 'ended',
      direction: 'outgoing',
      startedAt: at,
      connectedAt: null,
      endedAt: at,
      durationSeconds: 0,
      endReason: 'timeout',
      peerFingerprint: 'a2b3c4d5e6f70819',
      identityVerified: false,
      transcript: 'secret audio transcript',
      audio: 'base64-encoded-opus',
    };
    const parsed = CallSchema.parse(call);
    expect(Object.keys(parsed)).not.toContain('transcript');
    expect(Object.keys(parsed)).not.toContain('audio');
    expect(JSON.stringify(parsed)).not.toMatch(/transcript|audio/i);
  });

  it('reports identity changes with fingerprints, not media', () => {
    const event = RealtimeEventSchema.parse({
      eventId: '44444444-4444-4444-8444-444444444444',
      at,
      type: 'identity.changed',
      from: userA,
      deviceId: 'device-abc123',
      newFingerprint: 'a2b3c4d5e6f70819',
      audio: 'base64-encoded-opus',
    });
    expect(event.type).toBe('identity.changed');
    expect(JSON.stringify(event)).not.toMatch(/audio|transcript|plaintext/i);
  });
});
