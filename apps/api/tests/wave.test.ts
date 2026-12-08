import { describe, expect, it } from 'vitest';
import { WaveSchema } from '@hushh/contracts';
import { createTestApp } from './setup.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

function b64(input: string): string {
  return Buffer.from(input).toString('base64');
}

async function registerUser(app: App['app'], username: string) {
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

/**
 * Regression: GET /v1/wave used to omit `reactionCounts` and `viewed`, which
 * WaveSchema requires, so listWaves() threw client-side and the Wave feature was
 * unusable end-to-end. The response must now validate.
 */
describe('wave', () => {
  it('returns a list that satisfies WaveSchema', async () => {
    const { app } = await createTestApp();
    const author = await registerUser(app, 'waveauthor');

    const list = await app.inject({
      method: 'GET',
      url: '/v1/wave',
      headers: { authorization: `Bearer ${author.accessToken}` },
    });
    expect(list.statusCode).toBe(200);
    // An empty list must still be an array (not undefined).
    expect(Array.isArray(list.json())).toBe(true);
    for (const row of list.json() as unknown[]) {
      const parsed = WaveSchema.safeParse(row);
      if (!parsed.success) {
        console.error(JSON.stringify(parsed.error.issues));
      }
      expect(parsed.success).toBe(true);
    }
    await app.close();
  });

  it('creates a wave and returns it in the contract shape', async () => {
    const { app } = await createTestApp();
    const author = await registerUser(app, 'waveauthor2');
    const viewer = await registerUser(app, 'waveviewer2');

    const req = await app.inject({
      method: 'POST',
      url: '/v1/contacts/request',
      headers: { authorization: `Bearer ${author.accessToken}` },
      payload: { username: 'waveviewer2' },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/contacts/accept',
      headers: { authorization: `Bearer ${viewer.accessToken}` },
      payload: { requestId: (req.json() as { id: string }).id },
    });

    const ciphertext = Buffer.from('opaque-ciphertext');
    const { createHash, randomUUID } = await import('node:crypto');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${author.accessToken}` },
      payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
    });
    const { objectId } = upload.json() as { objectId: string };
    await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${author.accessToken}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await app.inject({
      method: 'POST',
      url: '/v1/wave',
      headers: { authorization: `Bearer ${author.accessToken}` },
      payload: {
        id: randomUUID(),
        objectId,
        caption: 'morning',
        durationMs: 2000,
        waveform: [0.1, 0.5, 0.9],
        recipientIds: [viewer.user.id],
        expiresAt,
      },
    });
    expect(created.statusCode).toBe(200);
    expect(WaveSchema.safeParse(created.json()).success).toBe(true);

    const list = await app.inject({
      method: 'GET',
      url: '/v1/wave',
      headers: { authorization: `Bearer ${author.accessToken}` },
    });
    const rows = list.json() as unknown[];
    expect(rows.length).toBe(1);
    expect(WaveSchema.safeParse(rows[0]).success).toBe(true);

    const reacted = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${viewer.accessToken}` },
      url: `/v1/wave/${(created.json() as { id: string }).id}/react`,
      payload: { emoji: '🔥' },
    });
    expect(reacted.statusCode).toBe(200);
    expect(WaveSchema.safeParse(reacted.json()).success).toBe(true);
    expect((reacted.json() as { reactionCounts: Record<string, number> }).reactionCounts['🔥']).toBe(1);
    await app.close();
  });

  it('creates a wave without a caption and still satisfies WaveSchema', async () => {
    const { app } = await createTestApp();
    const author = await registerUser(app, 'waveauthor3');
    const viewer = await registerUser(app, 'waveviewer3');

    const req = await app.inject({
      method: 'POST',
      url: '/v1/contacts/request',
      headers: { authorization: `Bearer ${author.accessToken}` },
      payload: { username: 'waveviewer3' },
    });
    await app.inject({
      method: 'POST',
      url: '/v1/contacts/accept',
      headers: { authorization: `Bearer ${viewer.accessToken}` },
      payload: { requestId: (req.json() as { id: string }).id },
    });

    const ciphertext = Buffer.from('opaque-ciphertext');
    const { createHash, randomUUID } = await import('node:crypto');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${author.accessToken}` },
      payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
    });
    const { objectId } = upload.json() as { objectId: string };
    await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${author.accessToken}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });

    const created = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${author.accessToken}` },
      url: '/v1/wave',
      payload: {
        id: randomUUID(),
        objectId,
        durationMs: 2000,
        waveform: [0.1, 0.5, 0.9],
        recipientIds: [viewer.user.id],
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    expect(created.statusCode).toBe(200);
    // WaveSchema declares caption optional, not nullable; a null caption
    // used to fail client-side parsing for caption-less waves.
    expect(WaveSchema.safeParse(created.json()).success).toBe(true);
    expect((created.json() as { caption?: string }).caption).toBeUndefined();
    await app.close();
  });
});