import { x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { DeviceBundle, EncryptedEnvelope } from '@hushh/contracts';
import { concat, fromBase64, toBase64, utf8 } from './base64.js';

export const ENVELOPE_VERSION = 1;
const ALGORITHM = 'XChaCha20-Poly1305';
const KEY_LENGTH = 32;
const NONCE_LENGTH = 24;
const TAG_LENGTH = 16;
const HKDF_INFO_KEY = 'hushh/v1/key-wrap';

export class DecryptionError extends Error {
  constructor(message = 'decryption failed') {
    super(message);
    this.name = 'DecryptionError';
  }
}

function sharedSecretForWrap(
  privateKey: Uint8Array,
  peerPublicKey: Uint8Array,
  salt: Uint8Array,
): Uint8Array {
  const shared = x25519.getSharedSecret(privateKey, peerPublicKey);
  return hkdf(sha256, shared, salt, utf8(HKDF_INFO_KEY), KEY_LENGTH);
}

/** AAD binds the ciphertext to sender, recipients, ephemeral key and nonce. */
export function buildAad(
  senderFingerprint: string,
  recipientDeviceIds: string[],
  ephemeralPublicKey: Uint8Array,
  nonce: Uint8Array,
): Uint8Array {
  const payload = JSON.stringify({
    v: ENVELOPE_VERSION,
    sender: senderFingerprint,
    recipients: [...recipientDeviceIds].sort(),
    ephemeral: toBase64(ephemeralPublicKey),
    nonce: toBase64(nonce),
  });
  return utf8(payload);
}

export interface EncryptInput {
  plaintext: Uint8Array;
  /** Private identity key of the sending device (must exist in a KeyStore). */
  senderIdentityPrivateKey: Uint8Array;
  senderFingerprint: string;
  /** Recipient device bundles; include the sender's own bundle to decrypt locally. */
  recipients: DeviceBundle[];
}

/** Returns ciphertext||tag as base64 (XChaCha20-Poly1305 AEAD). */
export function encryptVoice(input: EncryptInput): EncryptedEnvelope {
  if (input.recipients.length === 0) throw new Error('at least one recipient device is required');

  const contentKey = randomBytes(KEY_LENGTH);
  const nonce = randomBytes(NONCE_LENGTH);
  const ephemeralPrivate = randomBytes(KEY_LENGTH);
  const ephemeralPublic = x25519.getPublicKey(ephemeralPrivate);

  const deviceIds = input.recipients.map((r) => r.deviceId);
  const aad = buildAad(input.senderFingerprint, deviceIds, ephemeralPublic, nonce);
  const sealed = xchacha20poly1305(contentKey, nonce, aad).encrypt(input.plaintext);

  const wrappedKeys: Record<string, string> = {};
  for (const recipient of input.recipients) {
    const recipientPublic = fromBase64(recipient.identityPublicKey);
    const salt = concat(ephemeralPublic, recipientPublic);
    const wrapKey = sharedSecretForWrap(ephemeralPrivate, recipientPublic, salt);

    const wrapNonce = randomBytes(NONCE_LENGTH);
    const wrapped = xchacha20poly1305(wrapKey, wrapNonce, utf8(`wrap:${recipient.deviceId}`)).encrypt(
      contentKey,
    );

    const stored = new Uint8Array(NONCE_LENGTH + wrapped.length);
    stored.set(wrapNonce, 0);
    stored.set(wrapped, NONCE_LENGTH);
    wrappedKeys[recipient.deviceId] = toBase64(stored);
  }

  ephemeralPrivate.fill(0);
  contentKey.fill(0);

  return {
    version: 1,
    algorithm: ALGORITHM,
    nonce: toBase64(nonce),
    ciphertext: toBase64(sealed),
    ephemeralPublicKey: toBase64(ephemeralPublic),
    wrappedKeys,
  };
}

export interface DecryptInput {
  envelope: EncryptedEnvelope;
  /** Private identity key of the local device (from a KeyStore). */
  recipientIdentityPrivateKey: Uint8Array;
  recipientDeviceId: string;
  senderFingerprint: string;
}

export function decryptVoice(input: DecryptInput): Uint8Array {
  const { envelope } = input;
  if (envelope.version !== ENVELOPE_VERSION) throw new DecryptionError('unsupported envelope version');
  if (envelope.algorithm !== ALGORITHM) throw new DecryptionError('unsupported algorithm');

  const wrappedForMe = envelope.wrappedKeys[input.recipientDeviceId];
  if (!wrappedForMe) throw new DecryptionError('no wrapped key for this device');

  const stored = fromBase64(wrappedForMe);
  if (stored.length < NONCE_LENGTH + KEY_LENGTH + TAG_LENGTH) {
    throw new DecryptionError('malformed wrapped key');
  }

  const nonce = fromBase64(envelope.nonce);
  const ephemeralPublic = fromBase64(envelope.ephemeralPublicKey);
  const ciphertext = fromBase64(envelope.ciphertext);
  const recipientPublic = x25519.getPublicKey(input.recipientIdentityPrivateKey);

  const salt = concat(ephemeralPublic, recipientPublic);
  const wrapKey = sharedSecretForWrap(input.recipientIdentityPrivateKey, ephemeralPublic, salt);

  const wrapNonce = stored.slice(0, NONCE_LENGTH);
  const wrappedCiphertext = stored.slice(NONCE_LENGTH);

  let contentKey: Uint8Array;
  try {
    contentKey = xchacha20poly1305(wrapKey, wrapNonce, utf8(`wrap:${input.recipientDeviceId}`)).decrypt(
      wrappedCiphertext,
    );
  } catch {
    throw new DecryptionError('unable to unwrap content key');
  }

  const aad = buildAad(
    input.senderFingerprint,
    Object.keys(envelope.wrappedKeys),
    ephemeralPublic,
    nonce,
  );

  try {
    const plaintext = xchacha20poly1305(contentKey, nonce, aad).decrypt(ciphertext);
    return plaintext;
  } catch {
    throw new DecryptionError('authentication failed');
  } finally {
    contentKey.fill(0);
    wrapKey.fill(0);
  }
}

/** Ciphertext wire length for a given plaintext length (ciphertext + Poly1305 tag). */
export function expectedCiphertextLength(plaintextLength: number): number {
  return plaintextLength + TAG_LENGTH;
}