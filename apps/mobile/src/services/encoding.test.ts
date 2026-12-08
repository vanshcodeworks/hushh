import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ NativeModules: {} }));
vi.mock('react-native-webrtc', () => ({
  RTCPeerConnection: class {},
  RTCIceCandidate: class {},
  RTCSessionDescription: class {},
  mediaDevices: {},
}));

import { bytesToBase64 as webrtcBytesToBase64 } from '../features/calls/webrtc';
import { base64ToBytes as signalingBase64ToBytes } from '../features/calls/signaling';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  concatBytes,
  sha256Base64,
  utf8ToBytes,
} from './encoding';
import { newDeviceId, uuid } from './uuid';

/** Deterministic byte source so failures reproduce exactly. */
function sampleBytes(length: number): Uint8Array {
  let state = 0x12345678;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = (state >>> 16) & 0xff;
  }
  return out;
}

describe('mobile base64 encoders', () => {
  it('roundtrips every length 0..66 through encoding.ts', () => {
    for (let length = 0; length <= 66; length += 1) {
      const bytes = sampleBytes(length);
      const encoded = bytesToBase64(bytes);
      // Canonical padded form: same bytes Node's Buffer produces.
      expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
      expect(encoded.length % 4).toBe(0);
      expect(base64ToBytes(encoded)).toEqual(bytes);
      // Unpadded and URL-safe spellings decode to the same bytes.
      expect(base64ToBytes(encoded.replace(/=+$/, ''))).toEqual(bytes);
      expect(base64ToBytes(encoded.replace(/\+/g, '-').replace(/\//g, '_'))).toEqual(bytes);
    }
  });

  it('roundtrips every length 0..66 through webrtc.bytesToBase64', () => {
    for (let length = 0; length <= 66; length += 1) {
      const bytes = sampleBytes(length);
      expect(webrtcBytesToBase64(bytes)).toBe(bytesToBase64(bytes));
      expect(base64ToBytes(webrtcBytesToBase64(bytes))).toEqual(bytes);
    }
  });

  it('decodes every length 0..66 through signaling.base64ToBytes', () => {
    for (let length = 0; length <= 66; length += 1) {
      const bytes = sampleBytes(length);
      expect(signalingBase64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    }
  });

  it('rejects invalid base64 characters', () => {
    expect(() => base64ToBytes('not*base64!')).toThrow('Invalid base64 input');
  });
});

describe('mobile UTF-8 helpers', () => {
  const samples = ['', 'ascii', 'café résumé', ',  em dash , ', '🔥🎙️ emoji', '日本語テスト', 'a'.repeat(200)];

  it('matches Buffer UTF-8 encoding', () => {
    for (const sample of samples) {
      expect(utf8ToBytes(sample)).toEqual(new Uint8Array(Buffer.from(sample, 'utf8')));
    }
  });

  it('encodes lone surrogates as U+FFFD like TextEncoder', () => {
    for (const sample of ['\ud800', '\udc00 lone', 'x\ud800y']) {
      expect(utf8ToBytes(sample)).toEqual(new Uint8Array(Buffer.from(sample, 'utf8')));
    }
  });

  it('roundtrips through bytesToUtf8', () => {
    for (const sample of samples) {
      expect(bytesToUtf8(utf8ToBytes(sample))).toBe(sample);
    }
  });

  it('replaces invalid sequences instead of throwing', () => {
    expect(bytesToUtf8(new Uint8Array([0xff, 0x61]))).toBe('�a');
    expect(bytesToUtf8(new Uint8Array([0xe2, 0x82]))).toBe('�'); // truncated € 
  });
});

describe('sha256Base64 / concatBytes', () => {
  it('matches known SHA-256 vectors', async () => {
    await expect(sha256Base64(new Uint8Array())).resolves.toBe(
      '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=',
    );
    await expect(sha256Base64(utf8ToBytes('abc'))).resolves.toBe(
      'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=',
    );
  });

  it('concatenates in order, including empty parts', () => {
    expect(concatBytes(new Uint8Array([1]), new Uint8Array(), new Uint8Array([2, 3]))).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });
});

describe('uuid', () => {
  it('produces v4-shaped uuids', () => {
    const value = uuid();
    expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('does not repeat',( ) => {
    const seen = new Set(Array.from({ length: 100 }, () => uuid()));
    expect(seen.size).toBe(100);
  });

  it('produces dev_ ids', () => {
    expect(newDeviceId()).toMatch(/^dev_[0-9a-f]{24}$/);
  });
});
