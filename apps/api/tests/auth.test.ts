import { describe, expect, it } from 'vitest';
import { createTestApp } from './setup.js';
import { loadEnv } from '../src/env.js';

function identity(seed: string) {
  // Deterministic, valid base64 stand-ins for public key material.
  const b64 = (input: string) => Buffer.from(input).toString('base64');
  return {
    id: `device-${seed}`,
    name: 'Pixel',
    platform: 'android' as const,
    identityPublicKey: b64(`identity-${seed}`),
    signingPublicKey: b64(`signing-${seed}`),
    signedPreKeyPublic: b64(`prekey-${seed}`),
    signedPreKeySignature: b64(`signature-${seed}`),
    oneTimePreKeys: [
      { id: 1, publicKey: b64(`otk1-${seed}`) },
      { id: 2, publicKey: b64(`otk2-${seed}`) },
    ],
    registrationId: 42,
  };
}

async function register(app: Awaited<ReturnType<typeof createTestApp>>['app'], username: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      username,
      displayName: username.toUpperCase(),
      password: 'correct-horse-battery-staple',
      device: identity(`${username}-1`),
    },
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

describe('auth', () => {
  it('registers a user and returns tokens', async () => {
    const { app } = await createTestApp();
    const body = await register(app, 'alice');
    expect(body.accessToken).toBeTypeOf('string');
    expect(body.refreshToken).toBeTypeOf('string');
    expect(body.user.username).toBe('alice');
    await app.close();
  });

  it('rejects duplicate usernames', async () => {
    const { app } = await createTestApp();
    await register(app, 'alice');
    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        username: 'alice',
        displayName: 'ALICE',
        password: 'correct-horse-battery-staple',
        device: identity('alice-2'),
      },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it('rejects wrong passwords', async () => {
    const { app } = await createTestApp();
    await register(app, 'alice');
    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { identifier: 'alice', password: 'wrong-password-here!!', deviceId: 'device-alice-1' },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('rotates refresh tokens and revokes the old one', async () => {
    const { app } = await createTestApp();
    const auth = await register(app, 'alice');
    const first = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: auth.refreshToken },
    });
    expect(first.statusCode).toBe(200);
    const replay = await app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: auth.refreshToken },
    });
    expect(replay.statusCode).toBe(401);
    await app.close();
  });

  it('hides password hashes from API responses', async () => {
    const { app } = await createTestApp();
    const auth = await register(app, 'alice');
    const me = await app.inject({
      method: 'GET',
      url: '/v1/users/me',
      headers: { authorization: `Bearer ${auth.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(JSON.stringify(me.json())).not.toContain('passwordHash');
    expect(JSON.stringify(me.json())).not.toContain('correct-horse');
    await app.close();
  });

  it('rejects requests without a token', async () => {
    const { app } = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/v1/users/me' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });
});

describe('env validation', () => {
  it('fails fast on weak secrets', () => {
    expect(() =>
      loadEnv({
        ...process.env,
        NODE_ENV: 'test',
        JWT_SECRET: 'short',
        JWT_REFRESH_SECRET: 'short',
      }),
    ).toThrow();
  });
});