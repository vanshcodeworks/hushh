import { createPgDb, migratePgDb } from '@hushh/database';
import { buildApp, loadEnv } from './app.js';
import { LocalMediaStore, S3MediaStore } from './lib/storage.js';
import { FcmPushSender } from './lib/push.js';

/**
 * Production entrypoint. Listens on 0.0.0.0:PORT and shuts down gracefully.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required. Run migrations with `pnpm db:migrate` first.');
  }
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30_000,
  });
  const db = createPgDb(pool);

  if (process.env.MIGRATE_ON_START === 'true') {
    await migratePgDb(db);
  }

  const media =
    process.env.R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_ENDPOINT
      ? new S3MediaStore({
          bucket: process.env.R2_BUCKET,
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          endpoint: process.env.R2_ENDPOINT,
        })
      : await LocalMediaStore.open(process.env.MEDIA_LOCAL_DIR ?? './.media-dev');

  const push =
    process.env.FCM_SERVICE_ACCOUNT
      ? await FcmPushSender.create(process.env.FCM_SERVICE_ACCOUNT)
      : undefined;

  const app = await buildApp({ env, db, media, push });
  const port = env.PORT;
  const host = env.HOST;

  await app.listen({ host, port });

  const shutdown = async (signal: string) => {
    app.log.info(`received ${signal}, shutting down`);
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});