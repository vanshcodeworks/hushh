import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CapsuleSchema } from '@hushh/contracts';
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

async function uploadCiphertext(app: App['app'], accessToken: string): Promise<string> {
  const ciphertext = Buffer.from('opaque-ciphertext');
  const checksum = createHash('sha256').update(ciphertext).digest('base64');
  const upload = await app.inject({
    method: 'POST',
    url: '/v1/media/upload-url',
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
  });
  const { objectId } = upload.json() as { objectId: string };
  await app.inject({
    method: 'PUT',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/octet-stream' },
    payload: ciphertext,
    query: { objectId },
    url: `/v1/media/local/${objectId}`,
  });
  return objectId;
}

describe('capsules', () => {
  it('returns contract-valid capsules when note/expiresAt are absent', async () => {
    const { app } = await createTestApp();
    const sender = await registerUser(app, 'capsender');
    const recipient = await registerUser(app, 'caprecipient');

    const req = await app.inject({
      method: 'POST',
      url: '/v1/contacts/request',
      headers: { authorization: `Bearer ${sender.accessToken}` },
      payload: { username: 'caprecipient' },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/contacts/accept',
      headers: { authorization: `Bearer ${recipient.accessToken}` },
      payload: { requestId: (req.json() as { id: string }).id },
    });

    const objectId = await uploadCiphertext(app, sender.accessToken);
    const created = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${sender.accessToken}` },
      url: '/v1/capsules',
      payload: {
        id: randomUUID(),
        recipientId: recipient.user.id,
        objectId,
        deliverAt: new Date(Date.now() + 60_000).toISOString(),
        durationMs: 1200,
        waveform: [0.1, 0.9],
        timezone: 'UTC',
      },
    });
    expect(created.statusCode).toBe(200);
    // CapsuleSchema declares note/expiresAt optional, not nullable; a null
    // from the serializer used to fail client-side parsing here.
    const capsule = CapsuleSchema.parse(created.json());
    expect(capsule.note).toBeUndefined();
    expect(capsule.expiresAt).toBeUndefined();

    const list = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${sender.accessToken}` },
      url: '/v1/capsules',
    });
    expect(list.statusCode).toBe(200);
    for (const row of list.json() as unknown[]) {
      expect(CapsuleSchema.safeParse(row).success).toBe(true);
    }
    await app.close();
  });
});
