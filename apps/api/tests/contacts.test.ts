import { describe, expect, it } from 'vitest';
import { ContactSchema } from '@hushh/contracts';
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

async function pairContacts(
  app: App['app'],
  a: Awaited<ReturnType<typeof registerUser>>,
  b: Awaited<ReturnType<typeof registerUser>>,
  calleeUsername: string,
) {
  const req = await app.inject({
    method: 'POST',
    url: '/v1/contacts/request',
    headers: { authorization: `Bearer ${a.accessToken}` },
    payload: { username: calleeUsername },
  });
  return app.inject({
    method: 'POST',
    url: '/v1/contacts/accept',
    headers: { authorization: `Bearer ${b.accessToken}` },
    payload: { requestId: (req.json() as { id: string }).id },
  });
}

describe('contacts contract shapes', () => {
  it('returns a full Contact from accept and from PATCH', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'contacta');
    const b = await registerUser(app, 'contactb');

    const accepted = await pairContacts(app, a, b, 'contactb');
    expect(accepted.statusCode).toBe(200);
    // Clients parse ContactSchema from POST /contacts/accept (fixed in
    // 4d23645); PATCH used to return { updated: true } and failed the same way.
    const contact = ContactSchema.parse(accepted.json());
    expect(contact.userId).toBe(a.user.id);

    const patched = await app.inject({
      method: 'PATCH',
      headers: { authorization: `Bearer ${b.accessToken}` },
      url: `/v1/contacts/${contact.id}`,
      payload: { isFavourite: true },
    });
    expect(patched.statusCode).toBe(200);
    const updated = ContactSchema.parse(patched.json());
    expect(updated.id).toBe(contact.id);
    expect(updated.isFavourite).toBe(true);
    await app.close();
  });

  it('reports a fingerprint mismatch as verified:false instead of throwing', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'verifaa');
    const b = await registerUser(app, 'verifbb');
    const accepted = await pairContacts(app, a, b, 'verifbb');
    const contact = ContactSchema.parse(accepted.json());

    const mismatch = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${b.accessToken}` },
      url: `/v1/contacts/${a.user.id}/verify`,
      payload: { fingerprint: '0'.repeat(64) },
    });
    expect(mismatch.statusCode).toBe(200);
    expect((mismatch.json() as { verified: boolean }).verified).toBe(false);
    expect(contact.userId).toBe(a.user.id);
    await app.close();
  });

  it('blocks and unblocks by user id', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'blockaa');
    const b = await registerUser(app, 'blockbb');
    await pairContacts(app, a, b, 'blockbb');

    const blocked = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${b.accessToken}` },
      url: `/v1/contacts/${a.user.id}/block`,
    });
    expect(blocked.statusCode).toBe(200);

    const unblocked = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${b.accessToken}` },
      url: `/v1/contacts/${a.user.id}/unblock`,
    });
    expect(unblocked.statusCode).toBe(200);
    await app.close();
  });

  it('deletes the account with the DELETE_ACCOUNT confirmation the API requires', async () => {
    const { app } = await createTestApp();
    const a = await registerUser(app, 'deleteme');
    const deleted = await app.inject({
      method: 'DELETE',
      headers: { authorization: `Bearer ${a.accessToken}` },
      url: '/v1/users/me',
      payload: { confirmation: 'DELETE_ACCOUNT' },
    });
    expect(deleted.statusCode).toBe(204);
    await app.close();
  });
});
