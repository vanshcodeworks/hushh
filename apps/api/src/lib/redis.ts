import { Redis } from '@upstash/redis';

/**
 * Upstash Redis client (serverless HTTP-based Redis).
 *
 * Credentials come from the environment only — never hardcode them:
 *   UPSTASH_REDIS_REST_URL   e.g. https://eu2-....upstash.io
 *   UPSTASH_REDIS_REST_TOKEN REST API token
 *
 * The client is optional. HUSHH runs fully without Redis: rate limiting and the
 * realtime hub fall back to in-process state, which is correct for the single
 * VM this app deploys to today. When Redis is configured, rate limits become
 * shared across processes and restarts.
 */

let client: Redis | null = null;
let configured = false;

function readEnv(): { url?: string; token?: string } {
  return {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  };
}

/** True when both credentials are present. */
export function isRedisConfigured(): boolean {
  const { url, token } = readEnv();
  return Boolean(url && token);
}

/**
 * Returns a shared client, or null when Redis is not configured. Callers must
 * handle null and fall back to local behaviour.
 */
export function getRedis(): Redis | null {
  const { url, token } = readEnv();
  if (!url || !token) return null;
  if (!client) {
    client = new Redis({
      url,
      token,
      // Fail fast rather than hang a request when Upstash is unreachable.
      retry: { retries: 2 },
      signal: () => AbortSignal.timeout(4000),
      // Batching cuts the number of HTTP round trips on a constrained CPU.
      enableAutoPipelining: true,
      latencyLogging: false,
    });
  }
  configured = true;
  return client;
}

/**
 * Verifies connectivity. Used by /ready so a misconfigured or unreachable
 * Redis degrades to local rate limiting instead of failing the service.
 */
export async function checkRedis(): Promise<'ok' | 'unconfigured' | 'error'> {
  const redis = getRedis();
  if (!redis) return 'unconfigured';
  try {
    await redis.ping();
    return 'ok';
  } catch {
    return 'error';
  }
}

export function redisConfiguredForLogging(): boolean {
  return configured || isRedisConfigured();
}