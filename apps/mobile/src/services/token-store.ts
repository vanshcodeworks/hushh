import * as SecureStore from 'expo-secure-store';
import type { TokenPair } from '@hushh/contracts';
import { newDeviceId } from './uuid';

const KEYS = {
  access: 'hushh.accessToken',
  refresh: 'hushh.refreshToken',
  device: 'hushh.deviceId',
} as const;

let accessToken: string | null = null;
let refreshToken: string | null = null;
let deviceId: string | null = null;
let hydrated = false;

const tokenListeners = new Set<() => void>();
const authLostListeners = new Set<() => void>();

export async function hydrateTokens(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  [accessToken, refreshToken, deviceId] = await Promise.all([
    SecureStore.getItemAsync(KEYS.access),
    SecureStore.getItemAsync(KEYS.refresh),
    SecureStore.getItemAsync(KEYS.device),
  ]);
  emitTokens();
}

export async function setTokens(pair: TokenPair): Promise<void> {
  accessToken = pair.accessToken;
  refreshToken = pair.refreshToken;
  await Promise.all([
    SecureStore.setItemAsync(KEYS.access, pair.accessToken),
    SecureStore.setItemAsync(KEYS.refresh, pair.refreshToken),
  ]);
  emitTokens();
}

export async function clearTokens(): Promise<void> {
  accessToken = null;
  refreshToken = null;
  await Promise.all([SecureStore.deleteItemAsync(KEYS.access), SecureStore.deleteItemAsync(KEYS.refresh)]);
  emitTokens();
}

export function getAccessToken(): string | null {
  return accessToken;
}

export async function getRefreshToken(): Promise<string | null> {
  return refreshToken;
}

export async function getDeviceId(): Promise<string> {
  if (!hydrated) await hydrateTokens();
  if (deviceId) return deviceId;
  deviceId = newDeviceId();
  await SecureStore.setItemAsync(KEYS.device, deviceId);
  return deviceId;
}

export async function forgetDeviceId(): Promise<void> {
  deviceId = null;
  await SecureStore.deleteItemAsync(KEYS.device);
}

export function subscribeTokens(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

export function onAuthLost(listener: () => void): () => void {
  authLostListeners.add(listener);
  return () => authLostListeners.delete(listener);
}

export function notifyAuthLost(): void {
  for (const listener of authLostListeners) listener();
}

function emitTokens(): void {
  for (const listener of tokenListeners) listener();
}
