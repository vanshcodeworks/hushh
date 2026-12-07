import { describe, expect, it } from 'vitest';
import { LoginRequestSchema, TokenPairSchema } from '../../packages/contracts/src/auth.js';
import { api, authHeaders, deviceFixture, registerUser } from './helpers.js';

// Requires a migrated database and a running API. Skipped by default.
const describeDb = describe.skipIf(!process.env.DATABASE_URL);
const itApi = it.skipIf(!process.env.API_BASE_URL);

describeDb('API auth integration (requires DATABASE_URL)', () => {
  itApi('registers, logs in, refreshes and logs out', async () => {
    const registered = await registerUser();
    expect(registered.tokenType).toBe('Bearer');
    expect(registered.deviceId).toBeTruthy();

    const loginBody = LoginRequestSchema.parse({
      identifier: registered.user.username,
      password: 'qa-test-password-123',
      deviceId: registered.deviceId,
    });
    const login = await api('/auth/login', { method: 'POST', body: JSON.stringify(loginBody) });
    expect(login.status).toBe(200);
    const tokens = TokenPairSchema.parse(await login.json());

    const refresh = await api('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    expect(refresh.status).toBe(200);
    TokenPairSchema.parse(await refresh.json());

    const logout = await api('/auth/logout', {
      method: 'POST',
      headers: authHeaders(tokens.accessToken),
    });
    expect(logout.status).toBe(204);
  });

  itApi('rejects passwords shorter than the contract minimum', async () => {
    const response = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: `qa_short_${Date.now().toString(36)}`,
        displayName: 'Short password',
        password: 'short',
        device: deviceFixture(),
      }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  // Requires a second device session and a revoke call before asserting 401 on
  // the next authenticated request for the revoked device.
  it.todo('returns 401 on the next authenticated request from a revoked device');
});
