import { fail } from './errors.js';

/**
 * Labels are scoped by deviceId. A native implementation may add additional
 * indirection (e.g. Android Keystore aliases) but MUST NOT change these semantics.
 */
export type KeyLabel = 'identity' | 'signing' | 'signedPrekey' | `oneTime:${number}`;
export type KeyAlgorithm = 'X25519' | 'Ed25519';

/**
 * Keystore boundary implemented by platform adapters.
 *
 * SECURITY CONTRACT:
 * - Private key bytes MUST NEVER be returned by any method.
 * - `generateKeyPair` returns ONLY the 32-byte public key.
 * - `x25519SharedSecret` performs ECDH inside the keystore; `sign` signs inside the keystore.
 * - `deleteDeviceKeys` must make all labeled keys unusable and zeroize any JS-side copies.
 * - Implementations must fail closed (throw) rather than exporting private keys if a
 *   platform cannot perform X25519 ECDH or Ed25519 signing natively.
 */
export interface WebCryptoKeyStore {
  generateKeyPair(deviceId: string, label: KeyLabel, algorithm: KeyAlgorithm): Promise<Uint8Array>;
  getPublicKey(deviceId: string, label: KeyLabel, algorithm: KeyAlgorithm): Promise<Uint8Array>;
  x25519SharedSecret(deviceId: string, label: KeyLabel, remotePublicKey: Uint8Array): Promise<Uint8Array>;
  sign(deviceId: string, label: KeyLabel, payload: Uint8Array): Promise<Uint8Array>;
  currentDeviceId(): Promise<string>;
  setCurrentDeviceId(deviceId: string): Promise<void>;
  deleteDeviceKeys(deviceId: string): Promise<void>;
  deleteKeyPair(deviceId: string, label: KeyLabel): Promise<void>;
}

/**
 * Resolver for *verified* contact signing keys. The crypto layer will not use an
 * unverified key supplied by the server to verify a call handshake.
 */
export interface ContactKeyResolver {
  /** Return the Ed25519 signing key only if this device identity was out-of-band verified. */
  getVerifiedSigningPublicKey(deviceId: string): Promise<Uint8Array | undefined>;
}

export function assertKeyLabel(label: KeyLabel): void {
  const valid =
    label === 'identity' || label === 'signing' || label === 'signedPrekey' || /^oneTime:\d+$/.test(label);
  if (!valid) fail('INVALID_ARGUMENT', 'Invalid key label');
}

export function assertDeviceId(deviceId: unknown): asserts deviceId is string {
  if (typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 128) {
    fail('INVALID_ARGUMENT', 'Invalid device id');
  }
}

export function assertDisplayName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || name.length < 1 || name.length > 64) {
    fail('INVALID_ARGUMENT', 'Invalid device name');
  }
}
