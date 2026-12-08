import type { DeviceBundle } from './devices.js';
import type { EncryptedEnvelope } from './messages.js';

/**
 * Crypto adapter boundary. Implementations live in @hushh/crypto.
 * No method may log, persist or return private key material.
 */
export interface CryptoAdapter {
  /** Create a device identity. Private key stays in the platform keystore; only public material is returned. */
  createDeviceIdentity(deviceId: string, deviceName: string): Promise<DeviceBundle>;
  /** Remove all local key material for a device. */
  destroyDeviceIdentity(deviceId: string): Promise<void>;
  /** Load the current local device id. */
  currentDeviceId(): Promise<string>;
  /** Public bundle for the local device (identity + signing + prekey material). */
  localBundle(): Promise<DeviceBundle>;
  /** Record a verified peer device so call handshakes can be authenticated. */
  trustPeer(bundle: DeviceBundle): Promise<void>;
  /** Forget a peer device, e.g. after revocation. */
  forgetPeer(deviceId: string): Promise<void>;
  /** Encrypt voice bytes for a set of recipient device bundles. */
  encryptVoice(plaintext: Uint8Array, recipients: DeviceBundle[]): Promise<EncryptedEnvelope>;
  /** Decrypt an envelope whose wrapped key is addressed to the local device. */
  decryptVoice(envelope: EncryptedEnvelope, sender: DeviceBundle): Promise<Uint8Array>;
  /** Stable, comparable safety number for out-of-band verification. */
  safetyNumber(localFingerprint: string, remoteFingerprint: string): string;
  /** Sign a call handshake payload with the device signing key. */
  signCallHandshake(deviceId: string, payload: Uint8Array): Promise<Uint8Array>;
  /** Verify a call handshake signature against a verified contact identity. */
  verifyCallHandshake(deviceId: string, payload: Uint8Array, signature: Uint8Array): Promise<boolean>;
  /** Derive short-lived TURN credentials from a server-provided secret (server-side use only). */
  deriveTurnCredentials?(secret: string, username: string, ttlSeconds: number): { username: string; credential: string; expiresAt: number };
}

/** A parsed QR payload used by Trust Check and contact invites. */
export interface TrustQrPayload {
  v: 1;
  kind: 'hushh-contact' | 'hushh-device-link';
  userId: string;
  deviceId?: string;
  displayName?: string;
  fingerprint: string;
  issuedAt: number;
}

export interface IdentityChange {
  userId: string;
  deviceId: string;
  previousFingerprint: string;
  currentFingerprint: string;
  firstSeenAt: number;
}
