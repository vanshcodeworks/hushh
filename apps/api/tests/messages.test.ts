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

describe('room drops: member visibility, per-member receipts, pins, replies', () => {
  async function uploadFor(app: App['app'], token: string): Promise<string> {
    const ciphertext = Buffer.from('opaque-room-ciphertext');
    const checksum = createHash('sha256').update(ciphertext).digest('base64');
    const upload = await app.inject({
      method: 'POST',
      url: '/v1/media/upload-url',
      headers: { authorization: `Bearer ${token}` },
      payload: { contentType: 'application/octet-stream', sizeBytes: ciphertext.byteLength, checksumSha256: checksum },
    });
    const { objectId } = upload.json() as { objectId: string };
    await app.inject({
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      payload: ciphertext,
      query: { objectId },
      url: `/v1/media/local/${objectId}`,
    });
    return objectId;
  }

  it('lets members see/read/pin/reply, keeps global readAt null, and rejects outsiders', async () => {
    const { app } = await createTestApp();
    const owner = await registerUser(app, 'roomowner');
    const member = await registerUser(app, 'roommember');
    const outsider = await registerUser(app, 'roomoutsider');

    const roomRes = await app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { name: 'Roomy', memberIds: [member.user.id] },
    });
    expect(roomRes.statusCode).toBe(200);
    const roomId = (roomRes.json() as { id: string }).id;

    const objectId = await uploadFor(app, owner.accessToken);
    const dropId = randomUUID();
    const drop = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      url: '/v1/drops',
      payload: { id: dropId, kind: 'room_drop', roomId, objectId, durationMs: 1200, waveform: [0.2, 0.8], playOnce: false },
    });
    expect(drop.statusCode).toBe(200);
    const created = MessageSchema.parse(drop.json());
    expect(created.pinnedAt).toBeNull();
    expect(created.receipts).toEqual([]);

    // A member sees another member's room Drop; an outsider gets 403.
    const memberList = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${member.accessToken}` },
      url: `/v1/drops?roomId=${roomId}`,
    });
    expect(memberList.statusCode).toBe(200);
    expect(MessagePageSchema.parse(memberList.json()).items.map((m) => m.id)).toContain(dropId);

    const outsiderList = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${outsider.accessToken}` },
      url: `/v1/drops?roomId=${roomId}`,
    });
    expect(outsiderList.statusCode).toBe(403);

    const outsiderGet = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${outsider.accessToken}` },
      url: `/v1/drops/${dropId}`,
    });
    expect(outsiderGet.statusCode).toBe(403);

    // The sender cannot receipt their own room Drop; a member can, and the
    // per-member receipt does not flip the global 1:1 readAt.
    const senderReceipt = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      url: `/v1/drops/${dropId}/receipt`,
      payload: { type: 'read', at: new Date().toISOString() },
    });
    expect(senderReceipt.statusCode).toBe(403);

    const memberReceipt = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${member.accessToken}` },
      url: `/v1/drops/${dropId}/receipt`,
      payload: { type: 'read', at: new Date().toISOString() },
    });
    expect(memberReceipt.statusCode).toBe(204);

    const afterReceipt = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      url: `/v1/drops/${dropId}`,
    });
    const parsed = MessageSchema.parse(afterReceipt.json());
    expect(parsed.readAt).toBeNull();
    expect(parsed.receipts).toEqual([
      expect.objectContaining({ userId: member.user.id, type: 'read' }),
    ]);

    // Pin by a member, unpin by the owner; outsider pin is rejected.
    const pinned = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${member.accessToken}` },
      url: `/v1/drops/${dropId}/pin`,
      payload: { pinned: true },
    });
    expect(pinned.statusCode).toBe(200);
    expect(MessageSchema.parse(pinned.json()).pinnedAt).not.toBeNull();

    const outsiderPin = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${outsider.accessToken}` },
      url: `/v1/drops/${dropId}/pin`,
      payload: { pinned: true },
    });
    expect(outsiderPin.statusCode).toBe(403);

    const unpinned = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      url: `/v1/drops/${dropId}/pin`,
      payload: { pinned: false },
    });
    expect(MessageSchema.parse(unpinned.json()).pinnedAt).toBeNull();

    // Reply in the same room works and preserves replyToId; a bogus target is 400.
    const replyObjectId = await uploadFor(app, member.accessToken);
    const reply = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${member.accessToken}` },
      url: '/v1/drops',
      payload: {
        id: randomUUID(),
        kind: 'room_drop',
        roomId,
        replyToId: dropId,
        objectId: replyObjectId,
        durationMs: 900,
        waveform: [0.4],
        playOnce: false,
      },
    });
    expect(reply.statusCode).toBe(200);
    expect(MessageSchema.parse(reply.json()).replyToId).toBe(dropId);

    const bogusReply = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${member.accessToken}` },
      url: '/v1/drops',
      payload: {
        id: randomUUID(),
        kind: 'room_drop',
        roomId,
        replyToId: randomUUID(),
        objectId: replyObjectId,
        durationMs: 900,
        waveform: [0.4],
        playOnce: false,
      },
    });
    expect(bogusReply.statusCode).toBe(400);

    await app.close();
  });
});
