import type { FastifyInstance } from 'fastify';

/**
 * Health endpoints. `database` and `redis` are reported honestly: an optional
 * dependency that is not configured reports `unconfigured` rather than `ok`, so
 * an operator can never mistake "not used" for "healthy".
 */
export function registerHealth(app: FastifyInstance): void {
  app.get('/health', async () => {
    let database: 'ok' | 'error' = 'ok';
    try {
      await app.checkDb();
    } catch {
      database = 'error';
    }
    let redis: 'ok' | 'error' | 'unconfigured' = 'unconfigured';
    try {
      const state = await app.checkRedisState();
      redis = state;
    } catch {
      redis = 'error';
    }
    const degraded = database === 'error' || redis === 'error';
    return {
      status: degraded ? 'degraded' : 'ok',
      service: 'hushh-api' as const,
      version: app.appVersion,
      uptimeSeconds: Math.round(process.uptime()),
      checks: { database, redis },
    };
  });

  app.get('/ready', async (_request, reply) => {
    try {
      await app.checkDb();
      return { ready: true };
    } catch {
      reply.status(503).send({ ready: false });
      return undefined;
    }
  });
}