import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;

function read(key: string): string | undefined {
  const value = extra[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * app.config.ts publishes `extra.apiUrl` / `extra.wsUrl` (from EXPO_PUBLIC_API_URL /
 * EXPO_PUBLIC_WS_URL). Older key spellings are accepted for compatibility.
 * Android emulator loopback is the last-resort default for local dev only.
 */
export const API_BASE_URL = (read('apiUrl') ?? read('apiBaseUrl') ?? read('EXPO_PUBLIC_API_URL') ?? 'http://10.0.2.2:3000').replace(/\/$/, '');

export const WS_URL = read('wsUrl') ?? `${API_BASE_URL.replace(/^http/, 'ws')}/v1/ws`;

export const REQUEST_TIMEOUT_MS = 15_000;
