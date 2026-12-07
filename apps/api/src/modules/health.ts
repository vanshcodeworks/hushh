import type { FastifyInstance } from 'fastify';

export function registerHealth(app: FastifyInstance): void {
  app.get('/health', async () => {
    let database = 'ok' as 'ok' | 'error';
    try {
      await app.checkDb();
    } catch {
      database = 'error';
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      service: 'hushh-api' as const,
      version: app.appVersion,
      uptimeSeconds: Math.round(process.uptime()),
      checks: { database },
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