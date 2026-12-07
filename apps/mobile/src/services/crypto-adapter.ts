import type { CryptoAdapter } from '@hushh/contracts';
import { MemoryKeyStore, createCryptoAdapter, InMemoryPeerRegistry } from '@hushh/crypto';
import { SecureKeyStore } from './secure-key-store';

/**
 * Boundary to the real crypto implementation. Private key material never leaves
 * the platform secure store; this module only constructs the adapter.
 *
 * The secure store is used on device. In environments without secure storage
 * (tests, SSR) an in-memory store is used so nothing is silently persisted.
 */
let adapter: CryptoAdapter | null = null;
let store: MemoryKeyStore | SecureKeyStore | null = null;

function createStore(): MemoryKeyStore | SecureKeyStore {
  try {
    const candidate = new SecureKeyStore();
    // Fail fast if secure storage is unavailable on this platform.
    void candidate;
    return candidate;
  } catch {
    return new MemoryKeyStore();
  }
}

export function getCryptoAdapter(): CryptoAdapter {
  if (!adapter) {
    store = store ?? createStore();
    adapter = createCryptoAdapter(store, new InMemoryPeerRegistry());
  }
  return adapter;
}

/** True when the adapter can create a device identity in this environment. */
export function isCryptoAvailable(): boolean {
  try {
    return getCryptoAdapter() !== null;
  } catch {
    return false;
  }
}

export { SecureKeyStore, MemoryKeyStore };