import { describe, expect, it } from 'vitest';
import { PushPayloadSchema } from '../../packages/contracts/src/notifications.js';

const validDrop: unknown = {
  title: 'HUSHH',
  body: 'You have a new private Drop.',
  data: { kind: 'drop', opaqueId: 'c1f1b1d2-4a11-4b22-9c33-44aa55bb66cc' },
};

describe('push payload security invariants', () => {
  it('accepts only the documented generic bodies', () => {
    expect(PushPayloadSchema.parse(validDrop)).toEqual(validDrop);
    expect(
      PushPayloadSchema.safeParse({ ...validDrop, body: 'Alice sent a Drop saying hello' }).success,
    ).toBe(false);
  });

  it('never emits plaintext, names, audio or keys, even if a caller injects them', () => {
    const injected = {
      ...validDrop,
      transcript: 'secret audio transcript',
      plaintext: 'secret audio transcript',
      audio: 'base64-encoded-opus',
      privateKey: 'base64-encoded-private-key',
      senderName: 'Alice',
      data: {
        kind: 'drop',
        opaqueId: 'c1f1b1d2-4a11-4b22-9c33-44aa55bb66cc',
        displayName: 'Alice',
        ciphertext: 'base64-encoded-audio',
      },
    };

    const parsed = PushPayloadSchema.parse(injected);
    expect(Object.keys(parsed).sort()).toEqual(['body', 'data', 'title']);
    expect(Object.keys(parsed.data).sort()).toEqual(['kind', 'opaqueId']);
    expect(JSON.stringify(parsed)).not.toMatch(
      /transcript|plaintext|audio|privateKey|senderName|displayName|ciphertext/i,
    );
  });

  it('rejects unknown notification kinds', () => {
    expect(
      PushPayloadSchema.safeParse({
        ...validDrop,
        data: { kind: 'secret-message', opaqueId: 'opaque-id' },
      }).success,
    ).toBe(false);
  });
});
