import { describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { createTestApp } from './setup.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

const BCRYPT_PASSWORD = 'correct-horse-battery-staple';

function identity(seed: string) {
  const b64 = (input: string) => Buffer.from(input).toString('base64');
  return {
    id: `device-${seed}`,
    name: 'Pixel',
    platform: 'android' as const,
    identityPublicKey: b64(`id-${seed}`),
    signingPublicKey: b64(`sign-${seed}`),
    signedPreKeyPublic: b64(`pre-${seed}`),
    signedPreKeySignature: b64(`sig-${seed}`),
    oneTimePreKeys: [{ id: 1, publicKey: b64(`otk-${seed}`) }],
    registrationId: 3,
  };
}

async function registerUser(app: App['app'], username: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      username,
      displayName: username.toUpperCase(),
      password: BCRYPT_PASSWORD,
      device: identity(username),
    },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as { accessToken: string; user: { id: string } };
}

/** Median of N runs, so a single GC pause cannot decide the assertion. */
async function median(fn: () => Promise<unknown>, runs = 5): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)] as number;
}

describe('list endpoints stay flat as data grows', () => {
  it('GET /v1/contacts does not cost one query per contact', async () => {
    const { app } = await createTestApp({ env: { BCRYPT_ROUNDS: '10' } });
    const owner = await registerUser(app, 'owner');

    const makeFriend = async (name: string) => {
      const friend = await registerUser(app, name);
      const req = await app.inject({
        method: 'POST',
        url: '/v1/contacts/request',
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: { username: name },
      });
      const request = req.json() as { id: string };
      await app.inject({
        method: 'POST',
        url: '/v1/contacts/accept',
        headers: { authorization: `Bearer ${friend.accessToken}` },
        payload: { requestId: request.id },
      });
      return friend;
    };

    await makeFriend('alpha');

    const list = () =>
      app.inject({ method: 'GET', url: '/v1/contacts', headers: { authorization: `Bearer ${owner.accessToken}` } });

    const small = await median(list);
    for (let i = 0; i < 20; i++) await makeFriend(`friend${i}`);
    const large = await median(list);

    // Batched: ~3 queries regardless of contact count. An N+1 implementation
    // would scale roughly 21x, not 1x. Threshold allows shared-CI noise
    // (small denominators swing ratios); 21x would still fail loudly.
    expect(large / small).toBeLessThan(3.5);

    const body = await app.inject({
      method: 'GET',
      url: '/v1/contacts',
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(body.json().length).toBe(21);
    await app.close();
  });

  it('GET /v1/drops does not cost one query per message', async () => {
    const { app } = await createTestApp();
    const sender = await registerUser(app, 'dropsender');
    const recipient = await registerUser(app, 'dropreceiver');

    const req = await app.inject({
      method: 'POST',
      url: '/v1/contacts/request',
      headers: { authorization: `Bearer ${sender.accessToken}` },
      payload: { username: 'dropreceiver' },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/contacts/accept',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      payload: { requestId: (req.json() as { id: string }).id },
    });

    const ciphertext = Buffer.from('opaque-ciphertext');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');

    const sendOne = async () => {
      const upload = await app.inject({
        method: 'POST',
        url: '/v1/media/upload-url',
        headers: { authorization: `Bearer ${sender.accessToken}` },
        payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
      });
      const { objectId } = upload.json() as { objectId: string };
      await app.inject({
        method: 'PUT',
        headers: { authorization: `Bearer ${sender.accessToken}`, 'content-type': 'application/octet-stream' },
        payload: ciphertext,
        query: { objectId },
        url: `/v1/media/local/${objectId}`,
      });
      await app.inject({
        method: 'POST',
        url: '/v1/drops',
        headers: { authorization: `Bearer ${sender.accessToken}` },
        payload: {
          id: randomUUID(),
          kind: 'drop',
          recipientId: recipient.user.id,
          objectId,
          durationMs: 700,
          waveform: [0.1, 0.4, 0.9],
          playOnce: false,
        },
      });
    };

    await sendOne();
    const list = () =>
      app.inject({ method: 'GET', url: '/v1/drops', headers: { authorization: `Bearer ${recipient.accessToken}` } });

    const small = await median(list, 3);
    for (let i = 0; i < 30; i++) await sendOne();
    const large = await median(list, 3);

    expect(large / small).toBeLessThan(3.5);
    await app.close();
  });
});