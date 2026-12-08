import { ed25519 } from '@noble/curves/ed25519.js';
import { encodeFields } from './encoding.js';
import { fail } from './errors.js';
import type { ContactKeyResolver, WebCryptoKeyStore } from './types.js';

/** Domain-separated payload: a signature from one device/context cannot be replayed in another. */
export function callHandshakePayload(deviceId: string, payload: Uint8Array): Uint8Array {
  if (typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 128) {
    fail('INVALID_ARGUMENT', 'Invalid device id');
  }
  if (!(payload instanceof Uint8Array)) fail('INVALID_ARGUMENT', 'Invalid handshake payload');
  return encodeFields(['hushh-call-handshake-v1', deviceId, payload]);
}

export async function signCallHandshake(
  store: WebCryptoKeyStore,
  deviceId: string,
  payload: Uint8Array,
): Promise<Uint8Array> {
  return store.sign(deviceId, 'signing', callHandshakePayload(deviceId, payload));
}

/** Verify against an explicitly supplied, already-verified Ed25519 public key. */
export function verifyCallHandshakeWithKey(
  payload: Uint8Array,
  signature: Uint8Array,
  verifiedSigningPublicKey: Uint8Array,
): boolean {
  if (
    !(signature instanceof Uint8Array) ||
    signature.length !== 64 ||
    !(verifiedSigningPublicKey instanceof Uint8Array) ||
    verifiedSigningPublicKey.length !== 32
  ) {
    return false;
  }
  try {
    return ed25519.verify(signature, callHandshakePayloadPlaceholder(payload), verifiedSigningPublicKey, {
      zip215: false,
    });
  } catch {
    return false;
  }
}

/** Internal helper: payload must already be domain-separated by the caller. */
function callHandshakePayloadPlaceholder(payload: Uint8Array): Uint8Array {
  return payload;
}

/**
 * Resolve signatures only for contacts whose identity was verified out of band.
 * For tests/dev only; production apps must back this by verified-contact state.
 */
export class MapContactResolver implements ContactKeyResolver {
  #keys = new Map<string, Uint8Array>();

  setVerified(deviceId: string, signingPublicKey: Uint8Array): void {
    if (typeof deviceId !== 'string' || !(signingPublicKey instanceof Uint8Array) || signingPublicKey.length !== 32) {
      fail('INVALID_ARGUMENT', 'Invalid verified signing key');
    }
    this.#keys.set(deviceId, new Uint8Array(signingPublicKey));
  }

  clear(deviceId: string): void {
    const key = this.#keys.get(deviceId);
    if (key) key.fill(0);
    this.#keys.delete(deviceId);
  }

  async getVerifiedSigningPublicKey(deviceId: string): Promise<Uint8Array | undefined> {
    const key = this.#keys.get(deviceId);
    return key ? new Uint8Array(key) : undefined;
  }
}
