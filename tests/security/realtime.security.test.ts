import { describe, expect, it } from 'vitest';
import {
  ClientHelloSchema,
  ClientMessageSchema,
  RealtimeEventSchema,
} from '../../packages/contracts/src/realtime.js';

const userA = '66666666-6666-4666-8666-666666666666';
const userB = '77777777-7777-4777-8777-777777777777';
const eventId = '88888888-8888-4888-8888-888888888888';
const at = '2026-12-07T12:00:00.000Z';

describe('realtime signaling invariants', () => {
  it('accepts a signaling frame without media keys or audio', () => {
    const event = RealtimeEventSchema.parse({
      eventId,
      at,
      type: 'call.offer',
      callId: '99999999-9999-4999-8999-999999999999',
      from: userA,
      sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
      fingerprint: 'a2b3c4d5e6f70819',
      audio: 'base64-opus',
      mediaKey: 'base64-key',
    });
    expect(event.type).toBe('call.offer');
    expect(JSON.stringify(event)).not.toMatch(/audio|mediaKey|plaintext|transcript/i);
  });

  it('rejects unknown event and client frame types', () => {
    expect(RealtimeEventSchema.safeParse({ eventId, at, type: 'call.hack' }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ type: 'call.incoming' }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ type: 'ack', eventId: 'not-a-uuid' }).success).toBe(false);
  });

  it('requires a token in the hello frame', () => {
    expect(ClientHelloSchema.safeParse({ type: 'hello' }).success).toBe(false);
    expect(ClientHelloSchema.safeParse({ type: 'hello', accessToken: 'token' }).success).toBe(true);
  });

  it('delivers identity and revocation events without plaintext', () => {
    const event = RealtimeEventSchema.parse({
      eventId,
      at,
      type: 'device.revoked',
      deviceId: 'device-abc123',
      userId: userB,
      transcript: 'secret',
    });
    expect(event.type).toBe('device.revoked');
    expect(JSON.stringify(event)).not.toMatch(/transcript|audio|plaintext/i);
  });

  // Requires a live server: auth timeout (4401), eventId dedupe and replay.
  it.todo('assert WebSocket closes with 4401 when hello is not received within 5 seconds');
  it.todo('assert unacked events are replayed with the same eventId after reconnect');
});
