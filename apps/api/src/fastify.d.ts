import type { RealtimeHub } from './lib/ws.js';
import type { MediaStore } from './lib/storage.js';
import type { PushSender } from './lib/push.js';
import type { AnyDatabase } from '@hushh/database';
import type { schema } from '@hushh/database';
import type { ApiEnv } from './env.js';
import type bcryptns from 'bcryptjs';

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: import('fastify').FastifyRequest) => Promise<void>;
    env: ApiEnv;
    hub: RealtimeHub;
    media: MediaStore;
    push: PushSender;
    db: AnyDatabase;
    schema: typeof schema;
    appVersion: string;
    bcrypt: typeof bcryptns;
    checkDb(): Promise<void>;
  checkRedis(): Promise<void>;
  checkRedisState(): Promise<'ok' | 'unconfigured' | 'error'>;
  }
  interface FastifyRequest {
    auth: { sub: string; deviceId: string; sessionId: string };
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; deviceId: string; sessionId: string };
    user: { sub: string; deviceId: string; sessionId: string };
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Kept for backwards compatibility with older @fastify/jwt releases. */
    auth?: { sub: string; deviceId: string; sessionId: string };
  }
}