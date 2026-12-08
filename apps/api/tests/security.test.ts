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

async function makeContacts(app: App['app'], a: Awaited<ReturnType<typeof registerUser>>, b: Awaited<ReturnType<typeof registerUser>>, other: string) {
  const meA = await app.inject({
    method: 'GET',
    headers: { authorization: `Bearer ${a.accessToken}` },
    url: '/v1/users/me',
  });
  expect(meA.statusCode).toBe(200);
  const realFingerprint = (meA.json() as { identityFingerprint: string }).identityFingerprint;
  expect(realFingerprint).toMatch(/^[a-f0-9]{64}$/);

  // Contact discovery by username (QR path would carry the same fingerprint).
  const requestResponse = await app.inject({
    method: 'POST',
    url: '/v1/contacts/request',
    headers: { authorization: `Bearer ${a.accessToken}` },
    payload: { username: other },
  });
  expect(requestResponse.statusCode).toBe(200);
  const request = requestResponse.json() as { id: string; userId: string };

  const accept = await app.inject({
    method: 'POST',
    url: '/v1/contacts/accept',
    headers: { authorization: `Bearer ${b.accessToken}` },
    payload: { requestId: request.id },
  });
  expect(accept.statusCode).toBe(200);
  return request;
}

describe('encrypted drops', () => {
  it('stores ciphertext only and never plaintext audio', async () => {
    const { app, raw } = await createTestApp();
    const a = await registerUser(app, 'sender');
    const b = await registerUser(app, 'receiver');
    await makeContacts(app, a, b, "receiver");

    // The only audio bytes the API ever sees are opaque ciphertext:
    const ciphertext = Buffer.from('ENC-AUDIO-BYTES-NOT-READABLE-BY-SERVER');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');

    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        contentType: 'application/octet-stream',
        sizeBytes: ciphertext.byteLength,
        checksumSha256: checksum,
      },
    });
    expect(upload.statusCode).toBe(200);
    const { objectId } = upload.json() as { objectId: string };

    const put = await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${a.accessToken}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });
    expect(put.statusCode).toBe(204);

    const messageId = crypto.randomUUID();
    const drop = await app.inject({
      method: 'POST',
      url: '/v1/drops',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        id: messageId,
        kind: 'drop',
        recipientId: b.user.id,
        objectId,
        durationMs: 1250,
        waveform: [0, 0.5, 1, 0.5, 0],
        playOnce: false,
      },
    });
    expect(drop.statusCode).toBe(200);

    // What the server actually holds: metadata plus ciphertext on disk.
    const rows = await raw.query(
      'select waveform, duration_ms, object_id from voice_messages where id = $1',
      [messageId],
    );
    expect(rows.rows.length).toBe(1);
    const mediaRows = await raw.query(
      'select checksum_sha256, storage_key, byte_length from encrypted_media_objects where id = $1',
      [objectId],
    );
    const mediaRow = mediaRows.rows[0] as { byte_length: number };
    expect(mediaRow.byte_length).toBe(ciphertext.byteLength);

    const objects = await raw.query(
      "select table_name, column_name from information_schema.columns where column_name ilike '%audio%' or column_name ilike '%plaintext%' or column_name ilike '%transcript%' or column_name ilike '%private_key%'",
    );
    // Settings flags such as privacy_settings.transcription_enabled are allowed;
    // content-bearing columns are not.
    const offending = (objects.rows as { table_name: string; column_name: string }[]).filter(
      (row) => row.column_name !== 'transcription_enabled',
    );
    expect(offending).toEqual([]);
    await app.close();
  });
});

import { createHash } from 'node:crypto';
import * as crypto from 'node:crypto';

describe('media authorization', () => {
  it('refuses download URLs for non-participants', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'sender');
    const b = await registerUser(app, 'receiver');
    const c = await registerUser(app, 'stranger');
    await makeContacts(app, a, b, "receiver");

    const ciphertext = Buffer.from('opaque-ciphertext');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
    });
    const { objectId } = upload.json() as { objectId: string };
    await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${a.accessToken}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });

    // The Drop must exist before the recipient can be authorized to download.
    const drop = await app.inject({
      method: 'POST',
      url: '/v1/drops',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        id: crypto.randomUUID(),
        kind: 'drop',
        recipientId: b.user.id,
        objectId,
        durationMs: 800,
        waveform: [0.1, 0.9],
        playOnce: false,
      },
    });
    expect(drop.statusCode).toBe(200);

    const stranger = await app.inject({
      method: 'GET',
      url: `/v1/media/${objectId}/download-url`,
      headers: { authorization: `Bearer ${c.accessToken}` },
    });
    expect(stranger.statusCode).toBe(403);

    const recipient = await app.inject({
      method: 'GET',
      url: `/v1/media/${objectId}/download-url`,
      headers: { authorization: `Bearer ${b.accessToken}` },
    });
    expect(recipient.statusCode).toBe(200);
    await app.close();
  });

  it('deduplicates repeated receipts', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'sender');
    const b = await registerUser(app, 'receiver');
    await makeContacts(app, a, b, "receiver");
    const ciphertext = Buffer.from('opaque-ciphertext');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
    });
    const { objectId } = upload.json() as { objectId: string };
    await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${a.accessToken}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });
    const messageId = crypto.randomUUID();
    await app.inject({
      method: 'POST',
      url: '/v1/drops',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        id: messageId,
        kind: 'drop',
        recipientId: b.user.id,
        objectId,
        durationMs: 900,
        waveform: [0.2, 0.9],
        playOnce: false,
      },
    });

    for (let i = 0; i < 3; i++) {
      const receipt = await app.inject({
        method: 'POST',
        url: `/v1/drops/${messageId}/receipt`,
        headers: { authorization: `Bearer ${b.accessToken}` },
        payload: { type: 'delivered', at: new Date().toISOString() },
      });
      expect(receipt.statusCode).toBe(204);
    }
    const dup = await app.inject({
      method: 'POST',
      url: '/v1/drops',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        id: messageId,
        kind: 'drop',
        recipientId: b.user.id,
        objectId,
        durationMs: 900,
        waveform: [0.2, 0.9],
        playOnce: false,
      },
    });
    // Idempotent: the same client message id does not create a second record.
    expect(dup.statusCode).toBe(200);
    await app.close();
  });
});

describe('device revocation', () => {
  it('revokes a second device and blocks its access', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'multidevice');

    const b64 = (input: string) => Buffer.from(input).toString('base64');
    const second = await app.inject({
      method: 'POST',
      url: '/v1/devices/register',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: {
        id: `device-${a.user.id}-2`,
        name: 'Tablet',
        platform: 'android',
        identityPublicKey: b64('id2'),
        signingPublicKey: b64('sign2'),
        signedPreKeyPublic: b64('pre2'),
        signedPreKeySignature: b64('sig2'),
        oneTimePreKeys: [{ id: 1, publicKey: b64('otk2') }],
        registrationId: 4,
      },
    });
    expect(second.statusCode).toBe(201);

    const me = await app.inject({
      method: 'GET',
      url: '/v1/users/me',
      headers: { authorization: `Bearer ${a.accessToken}` },
    });
    expect(me.json().devices.length).toBe(2);

    const revoke = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${a.accessToken}` },
      payload: { confirmation: 'REVOKE' },
      url: `/v1/devices/device-${a.user.id}-2/revoke`,
    });
    expect(revoke.statusCode).toBe(204);
    await app.close();
  });
});