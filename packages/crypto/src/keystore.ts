/**
 * Storage boundary for private key material.
 *
 * MemoryKeyStore is for tests and server-side tooling only. On Android the app supplies a
 * KeystoreKeyStore backed by `apps/mobile/modules/hushh-native`, which wraps every 32-byte seed
 * with a hardware-backed Android Keystore AES-GCM key. Private keys are never written to
 * AsyncStorage, JSON files or logs.
 */
export interface DeviceKeyMaterial {
  identityPrivateKey: Uint8Array;
  signingPrivateKey: Uint8Array;
  signedPreKeyPrivateKey: Uint8Array;
  oneTimePreKeyPrivateKeys: Record<string, Uint8Array>;
}

export interface KeyStore {
  save(deviceId: string, material: DeviceKeyMaterial): Promise<void>;
  load(deviceId: string): Promise<DeviceKeyMaterial | null>;
  delete(deviceId: string): Promise<void>;
  listDevices(): Promise<string[]>;
  currentDeviceId(): Promise<string>;
  setCurrentDeviceId(deviceId: string): Promise<void>;
}

export class MemoryKeyStore implements KeyStore {
  private readonly material = new Map<string, DeviceKeyMaterial>();
  private current: string | null = null;

  async save(deviceId: string, material: DeviceKeyMaterial): Promise<void> {
    this.material.set(deviceId, material);
  }
  async load(deviceId: string): Promise<DeviceKeyMaterial | null> {
    return this.material.get(deviceId) ?? null;
  }
  async delete(deviceId: string): Promise<void> {
    this.material.delete(deviceId);
    if (this.current === deviceId) this.current = null;
  }
  async listDevices(): Promise<string[]> {
    return [...this.material.keys()];
  }
  async currentDeviceId(): Promise<string> {
    if (!this.current) throw new Error('no device identity has been created on this device');
    return this.current;
  }
  async setCurrentDeviceId(deviceId: string): Promise<void> {
    this.current = deviceId;
  }
}
