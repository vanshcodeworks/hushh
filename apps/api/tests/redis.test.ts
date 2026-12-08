import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkRedis, getRedis, isRedisConfigured } from '../src/lib/redis.js';

/**
 * Redis is optional. These tests prove the fallback contract: the API must run
 * unchanged when credentials are absent, and must report `unconfigured` rather
 * than pretending to be healthy.
 */
const ORIGINAL_URL = process.env.UPSTASH_REDIS_REST_URL;
const ORIGINAL_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

function restore(): void {
  if (ORIGINAL_URL === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = ORIGINAL_URL;
  if (ORIGINAL_TOKEN === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = ORIGINAL_TOKEN;
}

describe('redis client is optional', () => {
  beforeEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  afterEach(restore);

  it('reports unconfigured without credentials', async () => {
    expect(isRedisConfigured()).toBe(false);
    expect(getRedis()).toBeNull();
    expect(await checkRedis()).toBe('unconfigured');
  });

  it('does not throw when the limiter is invoked without redis', async () => {
    const { enforceRateLimit } = await import('../src/lib/rate-limit.js');
    const { createTestApp } = await import('./setup.js');
    const { app } = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/v1/users/me' });
    // 401 proves the request reached the auth layer: the rate-limit hook neither
    // blocked it nor crashed without Redis configured.
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('builds a client when credentials are present', () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    expect(isRedisConfigured()).toBe(true);
    expect(getRedis()).not.toBeNull();
  });
});