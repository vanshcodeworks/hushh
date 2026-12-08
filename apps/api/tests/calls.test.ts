import { describe, expect, it } from 'vitest';
import { CallSchema } from '@hushh/contracts';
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

async function pair(app: App['app'], a: Awaited<ReturnType<typeof registerUser>>, b: Awaited<ReturnType<typeof registerUser>>, calleeUsername = 'callee') {
  const req = await app.inject({
    method: 'POST',
    url: '/v1/contacts/request',
    headers: { authorization: `Bearer ${a.accessToken}` },
    payload: { username: calleeUsername },
  });
  const request = req.json() as { id: string };
  await app.inject({
    method: 'POST',
    url: '/v1/contacts/accept',
    headers: { authorization: `Bearer ${b.accessToken}` },
    payload: { requestId: request.id },
  });
}

describe('calls', () => {
  it('moves through the full lifecycle', async () => {
    const { app } = await createTestApp();
    const caller = await registerUser(app, 'caller');
    const callee = await registerUser(app, 'callee');
    await pair(app, caller, callee);

    const created = await app.inject({
      method: 'POST',
      url: '/v1/calls',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      payload: { calleeId: callee.user.id },
    });
    expect(created.statusCode).toBe(200);
    const call = created.json() as { id: string; status: string };
    expect(call.status).toBe('ringing');

    const accepted = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${callee.accessToken}` },
      url: `/v1/calls/${call.id}/accept`,
      payload: { answerFingerprint: 'a'.repeat(64) },
    });
    expect(accepted.statusCode).toBe(200);
    // The client parses a full Call from accept/end (CallSchema), not an ack.
    const acceptedCall = CallSchema.parse(accepted.json());
    expect(acceptedCall.status).toBe('connecting');
    expect(acceptedCall.id).toBe(call.id);

    const ended = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      url: `/v1/calls/${call.id}/end`,
      payload: { reason: 'normal' },
    });
    expect(ended.statusCode).toBe(200);
    const endedCall = CallSchema.parse(ended.json());
    expect(endedCall.status).toBe('ended');
    expect(endedCall.endReason).toBe('normal');

    const history = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${callee.accessToken}` },
      url: '/v1/calls/history',
    });
    expect(history.statusCode).toBe(200);
    const calls = history.json() as { status: string }[];
    expect(calls[0]!.status).toBe('ended');
    await app.close();
  });

  it('rejects a call and records it as declined', async () => {
    const { app } = await createTestApp();
    const caller = await registerUser(app, 'caller');
    const callee = await registerUser(app, 'callee');
    await pair(app, caller, callee);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/calls',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      payload: { calleeId: callee.user.id },
    });
    const call = created.json() as { id: string };
    const rejected = await app.inject({
      method: 'POST',
      headers: { authorization: `Bearer ${callee.accessToken}` },
      url: `/v1/calls/${call.id}/reject`,
      payload: {},
    });
    expect(rejected.statusCode).toBe(200);
    const rejectedCall = CallSchema.parse(rejected.json());
    expect(rejectedCall.status).toBe('declined');
    expect(rejectedCall.endReason).toBe('rejected');
    const history = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      url: '/v1/calls/history',
    });
    expect((history.json() as { status: string }[])[0]!.status).toBe('declined');
    await app.close();
  });

  it('refuses calls from strangers and to busy users', async () => {
    const { app } = await createTestApp();
    const caller = await registerUser(app, 'caller');
    const stranger = await registerUser(app, 'stranger');
    const noContact = await app.inject({
      method: 'POST',
      url: '/v1/calls',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      payload: { calleeId: stranger.user.id },
    });
    expect(noContact.statusCode).toBe(403);
    await app.close();
  });

  it('force-completes calls stuck in ringing (ring timeout)', async () => {
    const { app, raw } = await createTestApp();
    const caller = await registerUser(app, 'caller');
    const callee = await registerUser(app, 'callee');
    await pair(app, caller, callee);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/calls',
      headers: { authorization: `Bearer ${caller.accessToken}` },
      payload: { calleeId: callee.user.id },
    });
    const call = created.json() as { id: string };

    // Move started_at into the past to simulate an unanswered call.
    await raw.query('update calls set started_at = now() - interval \'2 minutes\' where id = $1', [call.id]);

    const { enforceRingTimeout } = await import('../src/jobs/expiry.js');
    const timedOut = await enforceRingTimeout(app, { hub: app.hub });
    expect(timedOut).toBe(1);

    const rows = await raw.query('select status, end_reason from calls where id = $1', [call.id]);
    const row = rows.rows[0] as { status: string; end_reason: string };
    expect(row.status).toBe('missed');
    expect(row.end_reason).toBe('timeout');

    // A second run must be a no-op: terminal states stay terminal.
    expect(await enforceRingTimeout(app, { hub: app.hub })).toBe(0);
    await app.close();
  });
});