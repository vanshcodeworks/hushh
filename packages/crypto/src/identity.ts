import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { DeviceBundle } from '@hushh/contracts';
import { concat, toBase64, toHex } from './base64.js';
import type { DeviceKeyMaterial, KeyStore } from './keystore.js';

const DEFAULT_ONE_TIME_PREKEYS = 8;

export interface LocalIdentity {
  deviceId: string;
  bundle: DeviceBundle;
}

/** Deterministic public fingerprint: SHA-256 over both public identity keys. */
export function fingerprintOf(identityPublicKey: Uint8Array, signingPublicKey: Uint8Array): string {
  return toHex(sha256(concat(identityPublicKey, signingPublicKey)));
}

export function formatFingerprint(fingerprint: string): string {
  return fingerprint.replace(/[^a-f0-9]/gi, '').toUpperCase().replace(/(.{8})(?=.)/g, '$1 ');
}

export async function createIdentity(
  store: KeyStore,
  deviceId: string,
  oneTimePreKeyCount = DEFAULT_ONE_TIME_PREKEYS,
): Promise<LocalIdentity> {
  if (deviceId.length < 8) throw new Error('deviceId must be at least 8 characters');
  const existing = await store.load(deviceId);
  if (existing) {
    return { deviceId, bundle: await publicBundleFor(store, deviceId, existing) };
  }

  const identityPrivateKey = randomBytes(32);
  const signingPrivateKey = randomBytes(32);
  const signedPreKeyPrivateKey = randomBytes(32);
  const identityPublicKey = x25519.getPublicKey(identityPrivateKey);
  const signingPublicKey = ed25519.getPublicKey(signingPrivateKey);
  const signedPreKeyPublic = x25519.getPublicKey(signedPreKeyPrivateKey);
  const signedPreKeySignature = ed25519.sign(signedPreKeyPublic, signingPrivateKey);

  const oneTimePreKeys: { id: number; publicKey: string }[] = [];
  const oneTimePreKeyPrivateKeys: Record<string, Uint8Array> = {};
  for (let i = 1; i <= oneTimePreKeyCount; i++) {
    const privateKey = randomBytes(32);
    oneTimePreKeyPrivateKeys[String(i)] = privateKey;
    oneTimePreKeys.push({ id: i, publicKey: toBase64(x25519.getPublicKey(privateKey)) });
  }

  const material: DeviceKeyMaterial = {
    identityPrivateKey,
    signingPrivateKey,
    signedPreKeyPrivateKey,
    oneTimePreKeyPrivateKeys,
  };
  await store.save(deviceId, material);
  await store.setCurrentDeviceId(deviceId);

  const registrationBytes = randomBytes(4);
  let registrationId = 1;
  for (const byte of registrationBytes) {
    registrationId = (registrationId * 256 + byte) % 0x7ffffff0;
  }
  if (registrationId < 1) registrationId = 1;
  const bundle: DeviceBundle = {
    deviceId,
    identityPublicKey: toBase64(identityPublicKey),
    signingPublicKey: toBase64(signingPublicKey),
    signedPreKeyPublic: toBase64(signedPreKeyPublic),
    signedPreKeySignature: toBase64(signedPreKeySignature),
    oneTimePreKeys,
    registrationId,
    fingerprint: fingerprintOf(identityPublicKey, signingPublicKey),
  };
  return { deviceId, bundle };
}

async function publicBundleFor(
  _store: KeyStore,
  deviceId: string,
  material: DeviceKeyMaterial,
): Promise<DeviceBundle> {
  const identityPublicKey = x25519.getPublicKey(material.identityPrivateKey);
  const signingPublicKey = ed25519.getPublicKey(material.signingPrivateKey);
  return {
    deviceId,
    identityPublicKey: toBase64(identityPublicKey),
    signingPublicKey: toBase64(signingPublicKey),
    signedPreKeyPublic: toBase64(x25519.getPublicKey(material.signedPreKeyPrivateKey)),
    signedPreKeySignature: toBase64(ed25519.sign(x25519.getPublicKey(material.signedPreKeyPrivateKey), material.signingPrivateKey)),
    oneTimePreKeys: Object.entries(material.oneTimePreKeyPrivateKeys).map(([id, privateKey]) => ({
      id: Number(id),
      publicKey: toBase64(x25519.getPublicKey(privateKey)),
    })),
    registrationId: 1,
    fingerprint: fingerprintOf(identityPublicKey, signingPublicKey),
  };
}

export async function getPublicBundle(store: KeyStore, deviceId: string): Promise<DeviceBundle> {
  const material = await store.load(deviceId);
  if (!material) throw new Error('device identity not found');
  return publicBundleFor(store, deviceId, material);
}

export async function destroyIdentity(store: KeyStore, deviceId: string): Promise<void> {
  const material = await store.load(deviceId);
  if (material) {
    material.identityPrivateKey.fill(0);
    material.signingPrivateKey.fill(0);
    material.signedPreKeyPrivateKey.fill(0);
    for (const key of Object.values(material.oneTimePreKeyPrivateKeys)) key.fill(0);
  }
  await store.delete(deviceId);
}
