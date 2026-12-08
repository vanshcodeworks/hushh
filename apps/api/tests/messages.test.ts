import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MessageSchema } from '@hushh/contracts';
import { z } from 'zod';
import { createTestApp } from './setup.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

const MessagePageSchema = z.object({ items: z.array(MessageSchema), nextCursor: z.string().optional() });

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

describe('messages list', () => {
  it('pages newest-first with a working cursor and kind filter', async () => {
    const { app } = await createTestApp();
    const sender = await registerUser(app, 'listsender');
    const recipient = await registerUser(app, 'listrecipient');

    const req = await app.inject({
      method: 'POST',
      url: '/v1/contacts/request',
      headers: { authorization: `Bearer ${sender.accessToken}` },
      payload: { username: 'listrecipient' },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/contacts/accept',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      payload: { requestId: (req.json() as { id: string }).id },
    });

    const ciphertext = Buffer.from('opaque-ciphertext');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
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

    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const id = randomUUID();
      ids.push(id);
      const drop = await app.inject({
        method: 'POST',
        headers: { authorization: `Bearer ${sender.accessToken}` },
        url: '/v1/drops',
        payload: {
          id,
          kind: 'drop',
          recipientId: recipient.user.id,
          objectId,
          durationMs: 800,
          waveform: [0.1, 0.9],
          playOnce: false,
        },
      });
      expect(drop.statusCode).toBe(200);
    }

    const firstPage = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      url: '/v1/drops?limit=2',
    });
    expect(firstPage.statusCode).toBe(200);
    const page1 = MessagePageSchema.parse(firstPage.json());
    expect(page1.items.map((m) => m.id)).toEqual([ids[2], ids[1]]);
    expect(page1.nextCursor).toBe(ids[1]);

    const secondPage = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      url: `/v1/drops?limit=2&cursor=${page1.nextCursor}`,
    });
    const page2 = MessagePageSchema.parse(secondPage.json());
    expect(page2.items.map((m) => m.id)).toEqual([ids[0]]);
    expect(page2.nextCursor).toBeUndefined();

    const pings = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      url: '/v1/drops?kind=ping',
    });
    expect(MessagePageSchema.parse(pings.json()).items).toEqual([]);
    await app.close();
  });
});
