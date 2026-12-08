import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Redis } from '@upstash/redis';
import { Ratelimit } from '@upstash/ratelimit';
import { getRedis, isRedisConfigured } from './redis.js';
import { rateLimited } from './errors.js';

/**
 * Rate limiting.
 *
 * When Upstash Redis is configured the limit is shared across processes and
 * survives restarts. Without it, HUSHH uses @fastify/rate-limit's in-process
 * store — correct for the single-VM deployment, and never a hard failure.
 *
 * Keys are namespaced per route class (`rl:<name>:<identifier>`) so one bucket
 * cannot starve another.
 */
const LIMITS = {
  auth: { requests: 10, window: '1 m' },
  messages: { requests: 120, window: '1 m' },
  default: { requests: 300, window: '1 m' },
} as const;

export type RateLimitClass = keyof typeof LIMITS;

function classFor(route: string): RateLimitClass {
  if (route.startsWith('/v1/auth/')) return 'auth';
  if (route.startsWith('/v1/drops') || route.startsWith('/v1/capsules')) return 'messages';
  return 'default';
}

const limiters = new Map<RateLimitClass, Ratelimit>();

function limiterFor(name: RateLimitClass, redis: Redis): Ratelimit {
  const existing = limiters.get(name);
  if (existing) return existing;
  const created = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(LIMITS[name].requests, LIMITS[name].window as `${number} ${'s' | 'm' | 'h' | 'd'}`),
    prefix: `hushh:rl:${name}`,
    // Avoid a hard dependency on analytics when running self-hosted.
    analytics: false,
  });
  limiters.set(name, created);
  return created;
}

/** Identifier for the caller: the authenticated user, else the IP. */
function identifierFor(request: FastifyRequest): string {
  const auth = request.user as unknown as { sub?: string } | undefined;
  if (auth?.sub) return `u:${auth.sub}`;
  const forwarded = request.headers['x-forwarded-for'];
  const ip = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return `ip:${(ip ?? request.ip ?? 'unknown').split(',')[0]!.trim()}`;
}

/** Sliding-window limiter backed by Upstash, or null when Redis is off. */
export async function enforceRateLimit(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<void> {
  if (!isRedisConfigured()) return; // in-process @fastify/rate-limit handles it
  const redis = getRedis();
  if (!redis) return;

  const name = classFor(request.url);
  const limiter = limiterFor(name, redis);
  const identifier = identifierFor(request);
  const { success, limit, remaining, reset } = await limiter.limit(identifier);

  void limit;
  void remaining;
  app.log.debug({ route: request.url, remaining }, 'rate limit checked');

  if (!success) {
    const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
    throw rateLimited(`too many requests — retry in ${retryAfter}s`);
  }
}

export { LIMITS };