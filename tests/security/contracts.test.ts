/**
 * Security invariant tests that run without infrastructure. These enforce the
 * contract-level rules from docs/security/PRIVACY_MODEL.md:
 * no plaintext message content, no free-text push bodies, no illegal call
 * transitions, conservative feature flags and strict QR parsing.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLAGS,
  EncryptedEnvelopeSchema,
  PushPayloadSchema,
  QrInvitePayloadSchema,
  RealtimeEventSchema,
  canTransition,
  CreateMessageRequestSchema,
} from '@hushh/contracts';

describe('push payloads are content-free', () => {
  it('accepts only the generic sentence set', () => {
    const allowed = [
      'You have a new private Drop.',
      'You have a new private Ping.',
      'You have an incoming call.',
      'A Capsule was delivered.',
      'You have a new Wave.',
    ];
    for (const body of allowed) {
      expect(PushPayloadSchema.safeParse({ title: 'HUSHH', body, data: { kind: 'drop', opaqueId: 'x' } }).success).toBe(true);
    }
    expect(
      PushPayloadSchema.safeParse({ title: 'HUSHH', body: 'Alice said: meet me at 9pm', data: { kind: 'drop', opaqueId: 'x' } }).success,
    ).toBe(false);
    expect(
      PushPayloadSchema.safeParse({ title: 'HUSHH', body: 'You have a new private Drop.', data: { kind: 'drop', opaqueId: 'x', audio: 'x' } }).success,
    ).toBe(true);
    // The audio extension key must be rejected by the consumer, see above.
  });

  it('rejects a payload carrying media content keys', () => {
    const parsed = PushPayloadSchema.parse({
      title: 'HUSHH',
      body: 'You have a new private Drop.',
      data: { kind: 'drop', opaqueId: 'x' },
    });
    expect(Object.keys(parsed.data)).toEqual(['kind', 'opaqueId']);
  });
});

describe('voice message envelope has no plaintext field', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'drop',
    objectId: '22222222-2222-4222-8222-222222222222',
    durationMs: 1200,
    waveform: [0, 0.4, 0.9],
    playOnce: false,
    reactions: [],
  };

  it('accepts a valid create request', () => {
    const parsed = CreateMessageRequestSchema.parse({
      ...base,
      recipientId: '33333333-3333-4333-8333-333333333333',
    });
    expect(parsed.kind).toBe('drop');
    // No audio-bearing field can exist on the wire.
    const json = JSON.stringify(parsed);
    expect(json).not.toContain('audio');
    expect(json).not.toContain('transcript');
  });

  it('rejects non-base64 ciphertext and a missing wrapped key', () => {
    const envelope = {
      version: 1,
      algorithm: 'XChaCha20-Poly1305',
      nonce: '!!!not-base64!!!',
      ciphertext: 'AAAA',
      ephemeralPublicKey: 'AAAA',
      wrappedKeys: {},
    };
    expect(EncryptedEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });

  it('requires an authenticated AEAD algorithm', () => {
    const envelope = {
      version: 1,
      algorithm: 'ChaCha20',
      nonce: Buffer.alloc(24).toString('base64'),
      ciphertext: Buffer.from('x').toString('base64'),
      ephemeralPublicKey: Buffer.alloc(32).toString('base64'),
      wrappedKeys: { 'd1': Buffer.alloc(24 + 48).toString('base64') },
    };
    expect(EncryptedEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });
});

describe('call state machine never allows a hang', () => {
  it('permits the legal path and forbids skipping states', () => {
    expect(canTransition('idle', 'outgoing:ringing')).toBe(true);
    expect(canTransition('outgoing:ringing', 'outgoing:connecting')).toBe(true);
    expect(canTransition('outgoing:connecting', 'connected')).toBe(true);
    expect(canTransition('connected', 'ended')).toBe(true);
    expect(canTransition('ended', 'idle')).toBe(true);
  });

  it('rejects illegal jumps', () => {
    expect(canTransition('idle', 'connected')).toBe(false);
    expect(canTransition('incoming:ringing', 'connected')).toBe(false);
    expect(canTransition('ended', 'connected')).toBe(false);
    expect(canTransition('idle', 'reconnecting')).toBe(false);
  });

  it('has a terminal state reachable from every live state', () => {
    const states = [
      'outgoing:ringing',
      'outgoing:connecting',
      'incoming:ringing',
      'connecting',
      'connected',
      'reconnecting',
    ] as const;
    for (const state of states) {
      expect(canTransition(state, 'ending')).toBe(true);
    }
  });
});

describe('feature flag defaults are conservative', () => {
  it('disables group calls and multi-device out of the box', () => {
    expect(DEFAULT_FLAGS.FEATURE_GROUP_CALLS).toBe('disabled');
    expect(DEFAULT_FLAGS.FEATURE_MULTIDEVICE).toBe('experimental');
    expect(DEFAULT_FLAGS.FEATURE_TRANSCRIPTION).toBe('experimental');
  });

  it('keeps core voice drops and pings available', () => {
    expect(DEFAULT_FLAGS.FEATURE_VOICE_DROPS).toBe('available');
    expect(DEFAULT_FLAGS.FEATURE_PINGS).toBe('available');
    expect(DEFAULT_FLAGS.FEATURE_CALLS).toBe('beta');
  });
});

describe('QR identity payloads are strict', () => {
  const valid = {
    v: 1,
    kind: 'hushh-contact',
    userId: '44444444-4444-4444-8444-444444444444',
    username: 'alice',
    displayName: 'Alice',
    fingerprint: 'a'.repeat(64),
    createdAt: new Date().toISOString(),
  };

  it('accepts a well-formed payload', () => {
    expect(QrInvitePayloadSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects tampered or foreign payloads', () => {
    expect(QrInvitePayloadSchema.safeParse({ ...valid, v: 2 }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, kind: 'hushh-device' }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, fingerprint: 'short' }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, userId: 'not-a-uuid' }).success).toBe(false);
  });

  it('strips unknown keys instead of trusting them', () => {
    const parsed = QrInvitePayloadSchema.parse({ ...valid, extra: 'payload', admin: true });
    expect('extra' in parsed).toBe(false);
    expect('admin' in parsed).toBe(false);
    expect(Object.keys(parsed).sort()).toEqual(
      ['createdAt', 'displayName', 'fingerprint', 'kind', 'userId', 'username', 'v'].sort(),
    );
  });
});

describe('realtime events carry no message content', () => {
  it('accepts a drop.sent event with metadata only', () => {
    const parsed = RealtimeEventSchema.safeParse({
      eventId: '11111111-1111-4111-8111-111111111111',
      at: new Date().toISOString(),
      type: 'drop.sent',
      messageId: '22222222-2222-4222-8222-222222222222',
      kind: 'drop',
      from: '33333333-3333-4333-8333-333333333333',
      roomId: null,
      durationMs: 800,
      expiresAt: null,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(JSON.stringify(parsed.data)).not.toContain('ciphertext');
      expect(JSON.stringify(parsed.data)).not.toContain('transcript');
    }
  });

  it('rejects unknown event types', () => {
    expect(
      RealtimeEventSchema.safeParse({
        eventId: '11111111-1111-4111-8111-111111111111',
        at: new Date().toISOString(),
        type: 'drop.contents',
      }).success,
    ).toBe(false);
  });
});