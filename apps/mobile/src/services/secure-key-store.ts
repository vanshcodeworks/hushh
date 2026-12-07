import * as SecureStore from 'expo-secure-store';
import type { DeviceKeyMaterial, KeyStore } from '@hushh/crypto';

/**
 * Private key material lives in the platform secure store (Android Keystore-backed
 * EncryptedSharedPreferences via expo-secure-store). It is never written to
 * AsyncStorage, never serialized to logs and never included in error messages.
 *
 * Hardening path: the Kotlin module in apps/mobile/modules/hushh-native wraps the
 * seed with a hardware-backed AES-GCM key. Until that module ships, the OS keychain
 * is the protection boundary and is documented as such in
 * docs/security/KEY_MANAGEMENT.md.
 */
const IDENTITY_PREFIX = 'hushh.identity.';
const CURRENT_KEY = 'hushh.currentDevice';

function aliasFor(deviceId: string): string {
  return `${IDENTITY_PREFIX}${deviceId}`;
}

/** Base64 without Node's Buffer, so the same code runs on iOS/Android/Hermes. */
function toBase64(bytes: Uint8Array): string {
  const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const charAt = (index: number): string => CHARS[index] as string;
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += charAt((n >> 18) & 63) + charAt((n >> 12) & 63) + charAt((n >> 6) & 63) + charAt(n & 63);
  }
  return out;
}

export class SecureKeyStore implements KeyStore {
  async save(deviceId: string, material: DeviceKeyMaterial): Promise<void> {
    const serialized = {
      i: toBase64(material.identityPrivateKey),
      s: toBase64(material.signingPrivateKey),
      p: toBase64(material.signedPreKeyPrivateKey),
      o: Object.fromEntries(
        Object.entries(material.oneTimePreKeyPrivateKeys).map(([id, bytes]) => [id, toBase64(bytes)]),
      ),
    };
    await SecureStore.setItemAsync(aliasFor(deviceId), JSON.stringify(serialized), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    await SecureStore.setItemAsync(CURRENT_KEY, deviceId, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }

  async load(deviceId: string): Promise<DeviceKeyMaterial | null> {
    const stored = await SecureStore.getItemAsync(aliasFor(deviceId));
    if (!stored) return null;
    const parsed = JSON.parse(stored) as {
      i: string;
      s: string;
      p: string;
      o: Record<string, string>;
    };
    const fromB64 = (value: string): Uint8Array => {
      const binary = atob(value);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
      return out;
    };
    return {
      identityPrivateKey: fromB64(parsed.i),
      signingPrivateKey: fromB64(parsed.s),
      signedPreKeyPrivateKey: fromB64(parsed.p),
      oneTimePreKeyPrivateKeys: Object.fromEntries(
        Object.entries(parsed.o).map(([id, value]) => [id, fromB64(value)]),
      ),
    };
  }

  async delete(deviceId: string): Promise<void> {
    await SecureStore.deleteItemAsync(aliasFor(deviceId));
    if ((await SecureStore.getItemAsync(CURRENT_KEY)) === deviceId) {
      await SecureStore.deleteItemAsync(CURRENT_KEY);
    }
  }

  async listDevices(): Promise<string[]> {
    // expo-secure-store has no key-enumeration API; the server is the source of
    // truth for the device list and this store only holds the local device.
    const current = await this.currentDeviceId().catch(() => null);
    return current ? [current] : [];
  }

  async currentDeviceId(): Promise<string> {
    const current = await SecureStore.getItemAsync(CURRENT_KEY);
    if (!current) throw new Error('no device identity has been created on this device');
    return current;
  }

  async setCurrentDeviceId(deviceId: string): Promise<void> {
    await SecureStore.setItemAsync(CURRENT_KEY, deviceId, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
}