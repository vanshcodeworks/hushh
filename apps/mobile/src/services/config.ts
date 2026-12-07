import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;

function read(key: string): string | undefined {
  const value = extra[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Android emulator loopback by default; override via app.json `extra.apiBaseUrl`. */
export const API_BASE_URL = (read('apiBaseUrl') ?? read('EXPO_PUBLIC_API_URL') ?? 'http://10.0.2.2:3000').replace(/\/$/, '');

export const WS_URL = `${API_BASE_URL.replace(/^http/, 'ws')}/v1/ws`;

export const REQUEST_TIMEOUT_MS = 15_000;
