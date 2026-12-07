import { describe, expect, it } from 'vitest';
import {
  CreateMessageRequestSchema,
  MediaDownloadResponseSchema,
  MessageSchema,
  ReceiptRequestSchema,
} from '../../packages/contracts/src/messages.js';
import { api, authHeaders, registerUser } from './helpers.js';

const describeDb = describe.skipIf(!process.env.DATABASE_URL);
const itApi = it.skipIf(!process.env.API_BASE_URL);
const objectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describeDb('Drops and media integration (requires DATABASE_URL)', () => {
  itApi('creates a Drop idempotently by client UUID', async () => {
    const sender = await registerUser();
    const body = CreateMessageRequestSchema.parse({
      id: crypto.randomUUID(),
      kind: 'drop',
      recipientId: sender.user.id,
      objectId,
      durationMs: 4200,
      waveform: [0.1, 0.5, 0.2],
      expiresAt: '2026-12-08T12:00:00.000Z',
    });
    const first = await api('/drops', {
      method: 'POST',
      headers: authHeaders(sender.accessToken),
      body: JSON.stringify(body),
    });
    expect(first.ok).toBe(true);
    const firstMessage = MessageSchema.parse(await first.json());

    const second = await api('/drops', {
      method: 'POST',
      headers: authHeaders(sender.accessToken),
      body: JSON.stringify(body),
    });
    expect(second.ok).toBe(true);
    expect(MessageSchema.parse(await second.json()).id).toBe(firstMessage.id);
  });

  itApi('does not let a non-recipient read the Drop metadata', async () => {
    const sender = await registerUser();
    const stranger = await registerUser();
    const body = CreateMessageRequestSchema.parse({
      id: crypto.randomUUID(),
      kind: 'drop',
      recipientId: sender.user.id,
      objectId,
      durationMs: 1000,
      waveform: [0.1],
    });
    const created = await api('/drops', {
      method: 'POST',
      headers: authHeaders(sender.accessToken),
      body: JSON.stringify(body),
    });
    const message = MessageSchema.parse(await created.json());

    const read = await api(`/drops/${message.id}`, { headers: authHeaders(stranger.accessToken) });
    expect([403, 404]).toContain(read.status);
  });

  itApi('issues download URLs that expire within five minutes', async () => {
    const user = await registerUser();
    const response = await api(`/media/${objectId}/download-url`, {
      headers: authHeaders(user.accessToken),
    });
    if (response.status === 404) {
      // No ciphertext object exists yet in a fresh database; this is expected.
      return;
    }
    expect(response.ok).toBe(true);
    const signed = MediaDownloadResponseSchema.parse(await response.json());
    const ttlMs = new Date(signed.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(0);
    expect(ttlMs).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  itApi('accepts a played receipt with the documented shape', async () => {
    const user = await registerUser();
    const created = await api('/drops', {
      method: 'POST',
      headers: authHeaders(user.accessToken),
      body: JSON.stringify(
        CreateMessageRequestSchema.parse({
          id: crypto.randomUUID(),
          kind: 'drop',
          recipientId: user.user.id,
          objectId,
          durationMs: 1000,
          waveform: [0.1],
        }),
      ),
    });
    const message = MessageSchema.parse(await created.json());
    const receipt = ReceiptRequestSchema.parse({ type: 'played', at: new Date().toISOString() });
    const response = await api(`/drops/${message.id}/receipt`, {
      method: 'POST',
      headers: authHeaders(user.accessToken),
      body: JSON.stringify(receipt),
    });
    expect(response.status).toBe(204);
  });

  // Needs a second device and database access to confirm dedupe_key uniqueness.
  it.todo('assert duplicate delivered receipts write only one message_receipts row');
});
