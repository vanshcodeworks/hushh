import { describe, expect, it } from 'vitest';
import { ContactRequestCreateSchema, QrInvitePayloadSchema } from '../../packages/contracts/src/contacts.js';

const userId = '55555555-5555-4555-8555-555555555555';
const valid = {
  v: 1,
  kind: 'hushh-contact',
  userId,
  username: 'alice_01',
  displayName: 'Alice',
  fingerprint: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
  createdAt: '2026-12-07T12:00:00.000Z',
};

describe('QR contact invite invariants', () => {
  it('accepts a well-formed invite and strips injected fields', () => {
    const parsed = QrInvitePayloadSchema.parse({ ...valid, audio: 'base64', privateKey: 'base64' });
    expect(parsed).toEqual(valid);
    expect(JSON.stringify(parsed)).not.toMatch(/audio|privateKey|plaintext/i);
  });

  it('rejects structural tampering', () => {
    expect(QrInvitePayloadSchema.safeParse({ ...valid, v: 2 }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, kind: 'hushh-device-link' }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, userId: 'not-a-uuid' }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, username: undefined }).success).toBe(false);
    expect(QrInvitePayloadSchema.safeParse({ ...valid, fingerprint: undefined }).success).toBe(false);
  });

  it('keeps QR payloads as opaque strings in contact requests', () => {
    const parsed = ContactRequestCreateSchema.parse({
      username: 'alice_01',
      qrPayload: JSON.stringify(valid),
      plaintext: 'secret',
    });
    expect(Object.keys(parsed)).not.toContain('plaintext');
  });

  // A Zod schema proves shape, not authenticity. Replacing one valid fingerprint
  // with another still parses; signature/fingerprint binding must be verified by
  // the crypto layer before the QR result is trusted.
  it.todo('verify QR fingerprint binding and signature in the crypto layer before trusting it');
});
