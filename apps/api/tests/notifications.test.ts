import { describe, expect, it } from 'vitest';
import { createTestApp } from './setup.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

async function registerUser(app: App['app'], username: string) {
  const b64 = (input: string) => Buffer.from(input).toString('base64');
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      username,
      displayName: username.toUpperCase(),
      password: 'correct-horse-battery-staple',
      device: {
        id: `device-${username}`,
        name: 'Pixel',
        platform: 'android',
        identityPublicKey: b64(`id-${username}`),
        signingPublicKey: b64(`sign-${username}`),
        signedPreKeyPublic: b64(`pre-${username}`),
        signedPreKeySignature: b64(`sig-${username}`),
        oneTimePreKeys: [{ id: 1, publicKey: b64(`otk-${username}`) }],
        registrationId: 3,
      },
    },
  });
  return response.json() as { accessToken: string; user: { id: string } };
}

describe('notification devices', () => {
  it('unregisters by push token (the value the mobile client sends)', async () => {
    const { app, raw } = await createTestApp();
    const user = await registerUser(app, 'pushuser');
    const token = 'ExponentPushToken[test-token-123]';

    const registered = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${user.accessToken}` },
      url: '/v1/notifications/devices',
      payload: { token, platform: 'android', deviceId: 'device-pushuser' },
    });
    expect(registered.statusCode).toBe(200);

    const removed = await app.inject({
      method: 'DELETE',
      headers: { authorization: `Bearer ${user.accessToken}` },
      url: `/v1/notifications/devices/${encodeURIComponent(token)}`,
    });
    expect(removed.statusCode).toBe(204);

    const rows = await raw.query('select id from notification_devices where token = $1', [token]);
    expect(rows.rows.length).toBe(0);
    await app.close();
  });
});
