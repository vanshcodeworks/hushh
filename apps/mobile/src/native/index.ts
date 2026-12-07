/**
 * Native surface barrel — everything that only exists in a native build.
 *
 * Two halves:
 *
 * 1. The Kotlin `HushhNativeModule` (apps/mobile/modules/hushh-native): Android Keystore
 *    envelope wrapping for the device identity seed. See the file's KDoc for why the seed
 *    is wrapped rather than stored as a key, and what is and is not guaranteed.
 * 2. The home screen widget bridge (src/widgets/bridge.ts).
 *
 * Both halves are optional at runtime. `requireOptionalNativeModule` returns `null` when
 * the module is not linked (Expo Go, a stale dev client, or a test environment), and the
 * widget bridge no-ops when `expo-widgets` is unavailable. `hushhNativeAvailable()` lets
 * the caller say "we need a new build" instead of crashing.
 *
 * NOTHING in this file reads audio, key material or ciphertext. It moves opaque base64
 * blobs; see `src/services/crypto-adapter.ts` for the boundary that turns a seed into
 * usable keys.
 */

import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** Shaped to `apps/mobile/modules/hushh-native/.../HushhNativeModule.kt`. */
export interface HushhNativeModuleSpec {
  /** Create/reuse the AES-GCM wrapping key for `alias`, wrap a fresh 32-byte seed with it. */
  generateWrappedSeed(alias: string): Promise<{ wrapped: string; hardwareBacked: boolean }>;
  /** Decrypt a wrapped seed. Returns base64 of the plaintext seed. */
  unwrapSeed(alias: string, wrapped: string): Promise<string>;
  /** Remove the wrapping key. Anything it wrapped becomes permanently undecryptable. */
  deleteAlias(alias: string): Promise<boolean>;
  /** Whether the wrapping key for `alias` is in StrongBox or the Trusted Environment. */
  isHardwareBacked(alias: string): Promise<boolean>;
}

const MODULE_NAME = 'HushhNative';

let cachedModule: HushhNativeModuleSpec | null | undefined;

/**
 * The native module, or `null` when it is not linked. Cached: `requireOptionalNativeModule`
 * is cheap, but the Keystore calls it fronts are not.
 */
export function getNativeModule(): HushhNativeModuleSpec | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    cachedModule = requireOptionalNativeModule<HushhNativeModuleSpec>(MODULE_NAME) ?? null;
  } catch {
    // A build without expo-modules-core, or a platform with no native side.
    cachedModule = null;
  }
  return cachedModule;
}

/**
 * Whether the Keystore bridge is usable right now. Keystore wrapping is an Android-only
 * feature; on other platforms this is `false` and the caller must not offer identity
 * creation rather than pretend it worked.
 */
export function hushhNativeAvailable(): boolean {
  return Platform.OS === 'android' && getNativeModule() !== null;
}

/** Device-identity aliases. One wrapping key per `(userId, deviceId)` pair. */
export const keystoreAlias = {
  identity: (userId: string, deviceId: string): string => `hushh.identity.${userId}.${deviceId}`,
  signing: (userId: string, deviceId: string): string => `hushh.signing.${userId}.${deviceId}`,
  prekeys: (userId: string, deviceId: string): string => `hushh.prekeys.${userId}.${deviceId}`,
} as const;

/**
 * Create the wrapping key for an alias and return the wrapped seed plus a truthful
 * hardware-backing report. Throws when the native module is missing, so onboarding can
 * show "reinstall the app" instead of silently producing an identity that cannot decrypt.
 */
export async function generateWrappedSeed(alias: string): Promise<{
  wrapped: string;
  hardwareBacked: boolean;
}> {
  const native = getNativeModule();
  if (!native) {
    throw new Error(
      'HUSHH cannot create a device identity in this build. Rebuild the app so the ' +
        'Android Keystore module is included.',
    );
  }
  return native.generateWrappedSeed(alias);
}

/** Unwrap a seed. The plaintext stays in the JS heap for as long as the caller keeps it. */
export async function unwrapSeed(alias: string, wrapped: string): Promise<string> {
  const native = getNativeModule();
  if (!native) {
    throw new Error('The Android Keystore module is unavailable in this build.');
  }
  return native.unwrapSeed(alias, wrapped);
}

/**
 * Destroy the wrapping key for an alias. Called from device revocation and from the
 * "delete my data" flow; after it returns, nothing wrapped by that alias can be recovered.
 */
export async function deleteKeystoreAlias(alias: string): Promise<boolean> {
  const native = getNativeModule();
  if (!native) return false;
  return native.deleteAlias(alias);
}

/** Report whether an alias's wrapping key is hardware-backed. `false` if the alias is new. */
export async function isKeystoreHardwareBacked(alias: string): Promise<boolean> {
  const native = getNativeModule();
  if (!native) return false;
  return native.isHardwareBacked(alias);
}

export * from '../widgets/bridge';