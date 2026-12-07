import { describe, expect, it } from 'vitest';
import { EncryptedEnvelopeSchema } from '../../packages/contracts/src/messages.js';

const b64 = (value: string): string => Buffer.from(value, 'utf8').toString('base64');
const allowedKeys = [
  'algorithm',
  'ciphertext',
  'ephemeralPublicKey',
  'nonce',
  'version',
  'wrappedKeys',
];

const valid = {
  version: 1,
  algorithm: 'XChaCha20-Poly1305',
  nonce: b64('0123456789ab'),
  ciphertext: b64('encrypted-opus-bytes'),
  ephemeralPublicKey: b64('ephemeral-public-key'),
  wrappedKeys: { 'device-abc123': b64('wrapped-key') },
};

describe('encrypted envelope schema invariants', () => {
  it('accepts a well-formed envelope', () => {
    expect(EncryptedEnvelopeSchema.parse(valid)).toEqual(valid);
  });

  it('has no plaintext, transcript or audio field, even when injected', () => {
    const parsed = EncryptedEnvelopeSchema.parse({
      ...valid,
      plaintext: 'secret audio',
      transcript: 'secret transcript',
      audio: b64('opus'),
      privateKey: b64('private-key'),
    });
    expect(Object.keys(parsed).sort()).toEqual(allowedKeys);
    expect(JSON.stringify(parsed)).not.toMatch(/plaintext|transcript|audio|privateKey/i);
  });

  it('rejects unsupported versions, algorithms and malformed base64', () => {
    expect(EncryptedEnvelopeSchema.safeParse({ ...valid, version: 2 }).success).toBe(false);
    expect(EncryptedEnvelopeSchema.safeParse({ ...valid, algorithm: 'plaintext' }).success).toBe(false);
    expect(EncryptedEnvelopeSchema.safeParse({ ...valid, nonce: 'not base64!' }).success).toBe(false);
    expect(
      EncryptedEnvelopeSchema.safeParse({ ...valid, wrappedKeys: { device: 'not base64!' } }).success,
    ).toBe(false);
  });
});
