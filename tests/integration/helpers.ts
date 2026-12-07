// Shared helpers for the (currently unexecuted) API integration scaffolds.
// No secrets are stored here; fixtures use obviously fake base64 material.
import { AuthResponseSchema } from '../../packages/contracts/src/auth.js';

export const API_BASE_URL = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  headers.set('x-request-id', crypto.randomUUID());
  return fetch(`${API_BASE_URL}/v1${path}`, { ...init, headers });
}

const fakeKey = (seed: string): string => Buffer.from(seed, 'utf8').toString('base64');

export function deviceFixture(deviceId = `qa-device-${Date.now()}`) {
  return {
    id: deviceId,
    name: 'QA Android device',
    platform: 'android' as const,
    identityPublicKey: fakeKey('identity-public'),
    signingPublicKey: fakeKey('signing-public'),
    signedPreKeyPublic: fakeKey('signed-prekey-public'),
    signedPreKeySignature: fakeKey('signed-prekey-signature'),
    oneTimePreKeys: [{ id: 1, publicKey: fakeKey('one-time-prekey-1') }],
    registrationId: 12345,
  };
}

export async function registerUser() {
  const username = `qa_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const response = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username,
      displayName: 'QA User',
      password: 'qa-test-password-123',
      device: deviceFixture(),
    }),
  });
  if (!response.ok) {
    throw new Error(`registerUser failed: ${response.status} ${await response.text()}`);
  }
  return AuthResponseSchema.parse(await response.json());
}

export function authHeaders(accessToken: string): HeadersInit {
  return { authorization: `Bearer ${accessToken}` };
}
