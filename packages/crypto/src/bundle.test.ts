import { describe, expect, it } from 'vitest';
import { fromBase64, toBase64, utf8 } from './base64.js';
import { createIdentity, destroyIdentity, formatFingerprint, getPublicBundle } from './identity.js';
import { MemoryKeyStore, type DeviceKeyMaterial } from './keystore.js';
import { decryptVoice, encryptVoice } from './envelope.js';
import {
  HushhCryptoAdapter,
  InMemoryPeerRegistry,
  callHandshakePayload,
  fingerprintMatches,
  parseTrustQr,
} from './adapter.js';

const plaintext = utf8('this is voice audio: hello hushh');

async function materialFor(store: MemoryKeyStore, deviceId: string): Promise<DeviceKeyMaterial> {
  const material = await store.load(deviceId);
  if (!material) throw new Error(`missing material for ${deviceId}`);
  return material;
}

async function twoDevices() {
  const storeA = new MemoryKeyStore();
  const storeB = new MemoryKeyStore();
  const a = (await createIdentity(storeA, 'device-a-alice')).bundle;
  const b = (await createIdentity(storeB, 'device-b-bobby')).bundle;
  return { storeA, storeB, a, b };
}

describe('base64', () => {
  it('roundtrips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
  });

  it('rejects malformed input', () => {
    expect(() => fromBase64('not*base64!')).toThrow();
  });
});

describe('device identity', () => {
  it('creates public-only bundles and never returns private material', async () => {
    const store = new MemoryKeyStore();
    const { bundle } = await createIdentity(store, 'device-a-alice');
    expect(bundle.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(bundle.oneTimePreKeys.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(bundle).toLowerCase();
    expect(serialized).not.toContain('private');
    for (const value of [
      bundle.identityPublicKey,
      bundle.signingPublicKey,
      bundle.signedPreKeyPublic,
      bundle.signedPreKeySignature,
    ]) {
      expect(() => fromBase64(value)).not.toThrow();
    }
  });

  it('is stable across reloads', async () => {
    const store = new MemoryKeyStore();
    const first = (await createIdentity(store, 'device-x')).bundle;
    const second = await getPublicBundle(store, 'device-x');
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.identityPublicKey).toBe(first.identityPublicKey);
  });

  it('deletes key material', async () => {
    const store = new MemoryKeyStore();
    await createIdentity(store, 'device-x');
    await destroyIdentity(store, 'device-x');
    await expect(getPublicBundle(store, 'device-x')).rejects.toThrow();
  });

  it('formats fingerprints for display', () => {
    expect(formatFingerprint('a'.repeat(64))).toContain(' ');
  });
});

describe('encrypted voice envelope', () => {
  it('roundtrips for the recipient', async () => {
    const { storeA, storeB, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b, a],
    });
    const decrypted = decryptVoice({
      envelope,
      recipientIdentityPrivateKey: (await materialFor(storeB, 'device-b-bobby')).identityPrivateKey,
      recipientDeviceId: b.deviceId,
      senderFingerprint: a.fingerprint,
    });
    expect([...decrypted]).toEqual([...plaintext]);
  });

  it('lets the sender decrypt their own message', async () => {
    const { storeA, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b, a],
    });
    const decrypted = decryptVoice({
      envelope,
      recipientIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      recipientDeviceId: a.deviceId,
      senderFingerprint: a.fingerprint,
    });
    expect([...decrypted]).toEqual([...plaintext]);
  });

  it('rejects a tampered ciphertext', async () => {
    const { storeA, storeB, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b],
    });
    const bytes = fromBase64(envelope.ciphertext);
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
    const tampered = { ...envelope, ciphertext: toBase64(bytes) };
    const attempt = async () =>
      decryptVoice({
        envelope: tampered,
        recipientIdentityPrivateKey: (await materialFor(storeB, 'device-b-bobby')).identityPrivateKey,
        recipientDeviceId: b.deviceId,
        senderFingerprint: a.fingerprint,
      });
    await expect(attempt()).rejects.toThrow();
  });

  it('rejects the wrong sender fingerprint in the AAD', async () => {
    const { storeA, storeB, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b],
    });
    const attempt = async () =>
      decryptVoice({
        envelope,
        recipientIdentityPrivateKey: (await materialFor(storeB, 'device-b-bobby')).identityPrivateKey,
        recipientDeviceId: b.deviceId,
        senderFingerprint: 'deadbeef'.repeat(8),
      });
    await expect(attempt()).rejects.toThrow();
  });

  it('has no wrapped key for an uninvolved device', async () => {
    const storeC = new MemoryKeyStore();
    const c = (await createIdentity(storeC, 'device-c-carol')).bundle;
    const { storeA, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b],
    });
    expect(envelope.wrappedKeys[c.deviceId]).toBeUndefined();
    const attempt = async () =>
      decryptVoice({
        envelope,
        recipientIdentityPrivateKey: (await materialFor(storeC, 'device-c-carol')).identityPrivateKey,
        recipientDeviceId: c.deviceId,
        senderFingerprint: a.fingerprint,
      });
    await expect(attempt()).rejects.toThrow();
  });

  it('produces different ciphertext for the same plaintext (fresh content key and nonce)', async () => {
    const { storeA, a, b } = await twoDevices();
    const senderKey = (await materialFor(storeA, 'device-a-alice')).identityPrivateKey;
    const first = encryptVoice({ plaintext, senderIdentityPrivateKey: senderKey, senderFingerprint: a.fingerprint, recipients: [b] });
    const second = encryptVoice({ plaintext, senderIdentityPrivateKey: senderKey, senderFingerprint: a.fingerprint, recipients: [b] });
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(first.nonce).not.toBe(second.nonce);
  });

  it('does not contain plaintext or keys inside the envelope', async () => {
    const { storeA, a, b } = await twoDevices();
    const envelope = encryptVoice({
      plaintext,
      senderIdentityPrivateKey: (await materialFor(storeA, 'device-a-alice')).identityPrivateKey,
      senderFingerprint: a.fingerprint,
      recipients: [b],
    });
    const json = JSON.stringify(envelope);
    expect(json).not.toContain('hello hushh');
    expect(json).not.toContain('wrappedKeyPlain');
    expect(envelope.wrappedKeys[b.deviceId]?.length ?? 0).toBeGreaterThan(10);
  });
});

describe('adapter', () => {
  it('roundtrips through the adapter API', async () => {
    const storeA = new MemoryKeyStore();
    const storeB = new MemoryKeyStore();
    const adapterA = new HushhCryptoAdapter(storeA);
    const adapterB = new HushhCryptoAdapter(storeB);
    const a = await adapterA.createDeviceIdentity('device-a-alice', 'Pixel');
    const b = await adapterB.createDeviceIdentity('device-b-bobby', 'Galaxy');
    const envelope = await adapterA.encryptVoice(plaintext, [b]);
    const decrypted = await adapterB.decryptVoice(envelope, a);
    expect([...decrypted]).toEqual([...plaintext]);
  });

  it('signs and verifies call handshakes only for trusted peers', async () => {
    const storeA = new MemoryKeyStore();
    const storeB = new MemoryKeyStore();
    const adapterA = new HushhCryptoAdapter(storeA, new InMemoryPeerRegistry());
    const adapterB = new HushhCryptoAdapter(storeB, new InMemoryPeerRegistry());
    const a = await adapterA.createDeviceIdentity('device-a-alice', 'Pixel');
    const b = await adapterB.createDeviceIdentity('device-b-bobby', 'Galaxy');
    const payload = callHandshakePayload('call-1', a.deviceId, b.deviceId, 1);
    const signature = await adapterA.signCallHandshake(a.deviceId, payload);
    await adapterB.trustPeer(a);
    await expect(adapterB.verifyCallHandshake(a.deviceId, payload, signature)).resolves.toBe(true);
    const otherPayload = callHandshakePayload('call-2', a.deviceId, b.deviceId, 2);
    await expect(adapterB.verifyCallHandshake(a.deviceId, otherPayload, signature)).resolves.toBe(false);
  });

  it('computes deterministic, order-independent safety numbers that differ per pair', () => {
    const adapter = new HushhCryptoAdapter(new MemoryKeyStore());
    const ab = adapter.safetyNumber('a'.repeat(64), 'b'.repeat(64));
    expect(ab).toBe(adapter.safetyNumber('a'.repeat(64), 'b'.repeat(64)));
    // Safety numbers must be symmetric: both users compute the same value.
    expect(adapter.safetyNumber('b'.repeat(64), 'a'.repeat(64))).toBe(ab);
    expect(adapter.safetyNumber('a'.repeat(64), 'c'.repeat(64))).not.toBe(ab);
  });

  it('derives TURN credentials server-side only', () => {
    const adapter = new HushhCryptoAdapter(new MemoryKeyStore());
    const creds = adapter.deriveTurnCredentials?.('topsecret', 'alice', 600);
    expect(creds?.username).toContain(':alice');
    expect(creds?.credential.length ?? 0).toBeGreaterThan(10);
    expect(creds?.expiresAt ?? 0).toBeGreaterThan(Date.now() / 1000);
  });
});

describe('trust QR', () => {
  it('accepts a well-formed payload', () => {
    const payload = parseTrustQr(
      JSON.stringify({ v: 1, kind: 'hushh-contact', userId: 'u-1', fingerprint: 'a'.repeat(64), issuedAt: 1 }),
    );
    expect(payload.userId).toBe('u-1');
  });

  it('rejects tampered or foreign payloads', () => {
    expect(() =>
      parseTrustQr(JSON.stringify({ v: 2, kind: 'hushh-contact', userId: 'u-1', fingerprint: 'a'.repeat(64) })),
    ).toThrow();
    expect(() =>
      parseTrustQr(JSON.stringify({ v: 1, kind: 'hushh-contact', userId: 'u-1', fingerprint: 'short' })),
    ).toThrow();
    expect(() => parseTrustQr('not json')).toThrow();
    expect(() =>
      parseTrustQr(JSON.stringify({ v: 1, kind: 'hushh-contact', userId: 'u-1', fingerprint: 'A'.repeat(64) })),
    ).toThrow();
  });

  it('detects identity key substitution', async () => {
    const { a } = await twoDevices();
    expect(fingerprintMatches(a, a.fingerprint)).toBe(true);
    expect(fingerprintMatches(a, 'b'.repeat(64))).toBe(false);
  });
});