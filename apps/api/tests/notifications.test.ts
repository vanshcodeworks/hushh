import { describe, expect, it } from 'vitest';
import { createTestApp } from './setup.js';
import { channelIdForKind, fcmDataForPayload } from '../src/lib/push.js';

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

describe('push quick-action categories', () => {
  it('attaches categoryId for drop/ping/call and none for capsule/wave', () => {
    const base = { title: 'HUSHH' as const };
    expect(fcmDataForPayload({ ...base, body: 'You have a new private Drop.', data: { kind: 'drop', opaqueId: 'd1' } })).toEqual({
      kind: 'drop',
      opaqueId: 'd1',
      categoryId: 'hushh-drop',
    });
    expect(fcmDataForPayload({ ...base, body: 'You have a new private Ping.', data: { kind: 'ping', opaqueId: 'p1' } }).categoryId).toBe(
      'hushh-drop',
    );
    expect(fcmDataForPayload({ ...base, body: 'You have an incoming call.', data: { kind: 'call', opaqueId: 'c1' } }).categoryId).toBe(
      'hushh-call',
    );
    expect(fcmDataForPayload({ ...base, body: 'A Capsule was delivered.', data: { kind: 'capsule', opaqueId: 'x1' } })).toEqual({
      kind: 'capsule',
      opaqueId: 'x1',
    });
  });

  it('routes call pushes to the calls channel and everything else to messages', () => {
    expect(channelIdForKind('call')).toBe('calls');
    expect(channelIdForKind('drop')).toBe('messages');
    expect(channelIdForKind('ping')).toBe('messages');
    expect(channelIdForKind('capsule')).toBe('messages');
    expect(channelIdForKind('wave')).toBe('messages');
  });
});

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
