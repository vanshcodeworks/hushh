import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { sha1 } from '@noble/hashes/sha1.js';
import type {
  CryptoAdapter,
  DeviceBundle,
  EncryptedEnvelope,
  TrustQrPayload,
} from '@hushh/contracts';
import { concat, fromBase64, toBase64, utf8 } from './base64.js';
import { decryptVoice, encryptVoice } from './envelope.js';
import { createIdentity, destroyIdentity, getPublicBundle } from './identity.js';
import { fingerprintOf } from './identity.js';
import type { KeyStore } from './keystore.js';
import { MemoryKeyStore } from './keystore.js';

/**
 * Crypto adapter implementing the application-level envelope described in
 * docs/security/CRYPTOGRAPHY_DECISION.md. This is not the Signal Protocol.
 */
export class HushhCryptoAdapter implements CryptoAdapter {
  constructor(
    private readonly store: KeyStore,
    /** Verified peer identities keyed by `${userId}:${deviceId}` for call handshakes. */
    private readonly peers: PeerRegistry = new InMemoryPeerRegistry(),
  ) {}

  async createDeviceIdentity(deviceId: string, deviceName: string): Promise<DeviceBundle> {
    void deviceName;
    return (await createIdentity(this.store, deviceId)).bundle;
  }

  async destroyDeviceIdentity(deviceId: string): Promise<void> {
    await destroyIdentity(this.store, deviceId);
  }

  async currentDeviceId(): Promise<string> {
    return this.store.currentDeviceId();
  }

  async localBundle(): Promise<DeviceBundle> {
    return getPublicBundle(this.store, await this.store.currentDeviceId());
  }

  async encryptVoice(plaintext: Uint8Array, recipients: DeviceBundle[]): Promise<EncryptedEnvelope> {
    const local = await this.localBundle();
    const material = await this.store.load(local.deviceId);
    if (!material) throw new Error('no local device identity');
    return encryptVoice({
      plaintext,
      senderIdentityPrivateKey: material.identityPrivateKey,
      senderFingerprint: local.fingerprint,
      recipients,
    });
  }

  async decryptVoice(envelope: EncryptedEnvelope, sender: DeviceBundle): Promise<Uint8Array> {
    const local = await this.localBundle();
    const material = await this.store.load(local.deviceId);
    if (!material) throw new Error('no local device identity');
    return decryptVoice({
      envelope,
      recipientIdentityPrivateKey: material.identityPrivateKey,
      recipientDeviceId: local.deviceId,
      senderFingerprint: sender.fingerprint,
    });
  }

  async signCallHandshake(deviceId: string, payload: Uint8Array): Promise<Uint8Array> {
    const material = await this.store.load(deviceId);
    if (!material) throw new Error('unknown device identity');
    return ed25519.sign(payload, material.signingPrivateKey);
  }

  async verifyCallHandshake(deviceId: string, payload: Uint8Array, signature: Uint8Array): Promise<boolean> {
    const peer = await this.peers.get(deviceId);
    if (!peer) return false;
    try {
      return ed25519.verify(signature, payload, fromBase64(peer.signingPublicKey));
    } catch {
      return false;
    }
  }

  /** Advertise trust only after the user completes a Trust Check for this device. */
  async trustPeer(bundle: DeviceBundle): Promise<void> {
    if (!bundle.signingPublicKey) throw new Error('peer bundle missing signing key');
    await this.peers.set(bundle.deviceId, bundle);
  }

  async forgetPeer(deviceId: string): Promise<void> {
    await this.peers.remove(deviceId);
  }

  safetyNumber(localFingerprint: string, remoteFingerprint: string): string {
    const sorted = [localFingerprint, remoteFingerprint].sort();
    const first = sorted[0] ?? '';
    const second = sorted[1] ?? '';
    const digest = sha256(concat(utf8(first), utf8(second)));
    const digits: number[] = [];
    for (let i = 0; i < 15; i++) {
      const high = digest[i * 2] ?? 0;
      const low = digest[i * 2 + 1] ?? 0;
      digits.push(((high << 8) | low) % 100000);
    }
    return digits.map((d) => String(d).padStart(5, '0')).join(' ');
  }

  deriveTurnCredentials?(secret: string, username: string, ttlSeconds: number): { username: string; credential: string; expiresAt: number } {
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    const turnUser = `${expiresAt}:${username}`;
    const credential = toBase64(hmac(sha1, utf8(secret), utf8(turnUser)));
    return { username: turnUser, credential, expiresAt };
  }
}

export interface PeerRegistry {
  get(deviceId: string): Promise<Pick<DeviceBundle, 'signingPublicKey' | 'fingerprint'> | null>;
  set(deviceId: string, bundle: DeviceBundle): Promise<void>;
  remove(deviceId: string): Promise<void>;
}

export class InMemoryPeerRegistry implements PeerRegistry {
  private readonly map = new Map<string, DeviceBundle>();
  async get(deviceId: string) {
    return this.map.get(deviceId) ?? null;
  }
  async set(deviceId: string, bundle: DeviceBundle) {
    this.map.set(deviceId, bundle);
  }
  async remove(deviceId: string) {
    this.map.delete(deviceId);
  }
}

/** Parse and strictly validate a scanned QR payload. Never trust without fingerprint comparison. */
export function parseTrustQr(raw: string): TrustQrPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('QR payload is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('QR payload is not an object');
  const value = parsed as Partial<TrustQrPayload>;
  if (value.v !== 1 || value.kind !== 'hushh-contact' || typeof value.userId !== 'string' || typeof value.fingerprint !== 'string') {
    throw new Error('QR payload is not a HUSHH contact identity');
  }
  if (value.fingerprint.length !== 64 || /[^a-f0-9]/i.test(value.fingerprint)) {
    throw new Error('QR payload fingerprint is malformed');
  }
  if (value.fingerprint !== value.fingerprint.toLowerCase()) {
    throw new Error('QR payload fingerprint must be lowercase hex');
  }
  return {
    v: 1,
    kind: 'hushh-contact',
    userId: value.userId,
    displayName: value.displayName,
    fingerprint: value.fingerprint,
    issuedAt: typeof value.issuedAt === 'number' ? value.issuedAt : 0,
  };
}

export function fingerprintMatches(bundle: DeviceBundle, expected: string): boolean {
  const computed = fingerprintOf(fromBase64(bundle.identityPublicKey), fromBase64(bundle.signingPublicKey));
  return computed === expected;
}

export function callHandshakePayload(callId: string, localDeviceId: string, peerDeviceId: string, at: number): Uint8Array {
  return utf8(JSON.stringify({ callId, localDeviceId, peerDeviceId, at }));
}

/**
 * Factory used by the mobile app. The caller supplies a KeyStore whose backing
 * is platform secure storage; see docs/security/KEY_MANAGEMENT.md for the
 * storage contract and the native Keystore hardening path.
 */
export function createCryptoAdapter(store: KeyStore, peers?: PeerRegistry): CryptoAdapter {
  return new HushhCryptoAdapter(store, peers);
}

/** Test/single-process default: in-memory keys, never persisted. */
export function createEphemeralCryptoAdapter(peers?: PeerRegistry): CryptoAdapter {
  return new HushhCryptoAdapter(new MemoryKeyStore(), peers);
}