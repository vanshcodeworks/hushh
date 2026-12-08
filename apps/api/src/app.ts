import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import compress from '@fastify/compress';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import fastifyFactory, { type FastifyInstance } from 'fastify';
import type { AnyDatabase } from '@hushh/database';
import { loadEnv, type ApiEnv } from './env.js';
import { registerAuthPlugin } from './plugins/auth.js';
import { registerWebSocketProtocol } from './plugins/websocket.js';
import { registerAuth } from './modules/auth.js';
import { registerUsers } from './modules/users.js';
import { registerDevices } from './modules/devices.js';
import { registerContacts } from './modules/contacts.js';
import { registerMessages } from './modules/messages.js';
import { registerCalls } from './modules/calls.js';
import { registerCapsules } from './modules/capsules.js';
import { registerWave } from './modules/wave.js';
import { registerRooms } from './modules/rooms.js';
import { registerNotifications } from './modules/notifications.js';
import { registerHealth } from './modules/health.js';
import { enforceRingTimeout, startJobs } from './jobs/expiry.js';
import { RealtimeHub } from './lib/ws.js';
import { enforceRateLimit } from './lib/rate-limit.js';
import { checkRedis } from './lib/redis.js';
import { LocalMediaStore, type MediaStore } from './lib/storage.js';
import { NoopPushSender, type PushSender } from './lib/push.js';
import * as schema from '@hushh/database';

export interface AppOptions {
  env?: ApiEnv;
  db: AnyDatabase;
  media?: MediaStore;
  push?: PushSender;
  hub?: RealtimeHub;
  version?: string;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();
  const hub = options.hub ?? new RealtimeHub();
  const media =
    options.media ??
    (await LocalMediaStore.open(options.env?.MEDIA_LOCAL_DIR ?? join(process.cwd(), '.media-dev')));
  const push = options.push ?? new NoopPushSender();

  const app = fastifyFactory({
    logger: {
      level: env.LOG_LEVEL,
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.password',
        '*.refreshToken',
        '*.accessToken',
        '*.privateKey',
        '*.token',
        'body.password',
        'body.refreshToken',
      ],
      serializers: {
        req(request: { method: string; url: string }) {
          return { method: request.method, url: request.url };
        },
      },
    },
    genReqId: () => createHash('sha1').update(`${Date.now()}:${Math.random()}`).digest('base64url').slice(0, 12),
    trustProxy: true,
  });

  app.decorate('env', env);
  app.decorate('hub', hub);
  app.decorate('media', media);
  app.decorate('push', push);
  app.decorate('db', options.db as never);
  app.decorate('schema', schema);
  app.decorate('appVersion', options.version ?? '0.1.0');
  app.decorate('bcrypt', bcrypt);
  app.decorate('checkDb', async () => {
    const db = options.db as unknown as { $client?: { exec?: (sql: string) => Promise<unknown> }; query?: unknown };
    if (db.$client && typeof db.$client.exec === 'function') {
      await db.$client.exec('select 1');
      return;
    }
    if (db.query) return;
    throw new Error('database does not expose a query interface');
  });

  app.decorate('checkRedis', async () => {
    await checkRedis();
  });
  app.decorate('checkRedisState', () => checkRedis());

  await app.register(websocket);

  // Gzip JSON responses: metadata payloads compress ~5x, which matters when the
  // DB and API share a 1-OCPU/1-GB VM.
  await app.register(compress, { global: true, encodings: ['gzip', 'deflate'] });

  // Raw ciphertext bodies are handled explicitly by the media route.
  app.addContentTypeParser(
    'application/octet-stream',
    function (request, payload, done) {
      const chunks: Buffer[] = [];
      payload.on('data', (chunk: Buffer) => chunks.push(chunk));
      payload.on('end', () => done(null, Buffer.concat(chunks)));
      payload.on('error', done);
    },
  );
  await app.register(cors, { origin: env.APP_ORIGIN === '*' ? true : env.APP_ORIGIN.split(',') });
  await app.register(jwt, { secret: env.JWT_SECRET, decoratorName: 'auth' });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
    allowList: ['/health', '/ready'],
  });

  // When Upstash Redis is configured the limit is shared across processes; the
  // in-process limiter above stays registered as the fallback.
  app.addHook('preHandler', async (request) => {
    if (request.url === '/health' || request.url === '/ready') return;
    await enforceRateLimit(app, request);
  });
  registerAuthPlugin(app);
  registerWebSocketProtocol(app, { hub });

  app.setErrorHandler((error, request, reply) => {
    const asRecord = error as { statusCode?: number; code?: string; message?: string; name?: string };
    const statusCode = typeof asRecord.statusCode === 'number' ? asRecord.statusCode : 500;
    const code = asRecord.code ?? (statusCode === 429 ? 'rate_limited' : 'internal_error');
    const message =
      statusCode >= 500 && env.NODE_ENV === 'production'
        ? 'internal server error'
        : (asRecord.message ?? 'error');
    request.log.error({ err: { code, name: asRecord.name, message } }, 'request failed');
    reply.status(statusCode).send({ error: { code, message, requestId: request.id } });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({ error: { code: 'not_found', message: 'route not found', requestId: request.id } });
  });

  registerHealth(app);
  registerAuth(app, { hub });
  registerUsers(app);
  registerDevices(app, { hub });
  registerContacts(app, { hub });
  registerMessages(app, { hub });
  registerCalls(app, { hub });
  registerCapsules(app, { hub });
  registerWave(app, { hub });
  registerRooms(app, { hub });
  registerNotifications(app);

  const stopJobs = startJobs(app, { hub, intervalMs: 5 * 60 * 1000 });
  const ringInterval = setInterval(() => void enforceRingTimeout(app, { hub }), 60 * 1000);
  ringInterval.unref?.();

  app.addHook('onClose', async () => {
    stopJobs();
    clearInterval(ringInterval);
  });

  return app;
}

export { loadEnv };
export type { ApiEnv };