import type { CryptoAdapter } from '@hushh/contracts';
import * as CryptoModule from '@hushh/crypto';

/**
 * Boundary to the real crypto implementation. The adapter owns keystore keys;
 * this module never reads, logs or persists private material.
 * Supported factory exports: createCryptoAdapter / getCryptoAdapter / createHushhCrypto
 * (or a default export). Adjust if @hushh/crypto settles on a different name.
 */
const moduleShape = CryptoModule as unknown as Record<string, unknown>;

export function getCryptoAdapter(): CryptoAdapter {
  const factory =
    moduleShape.createCryptoAdapter ??
    moduleShape.getCryptoAdapter ??
    moduleShape.createHushhCrypto ??
    moduleShape.default;
  if (typeof factory !== 'function') {
    throw new Error('The crypto adapter is unavailable in this build. Device identity cannot be created.');
  }
  const adapter = factory() as CryptoAdapter;
  if (typeof adapter.createDeviceIdentity !== 'function') {
    throw new Error('The crypto adapter does not implement CryptoAdapter.');
  }
  return adapter;
}
