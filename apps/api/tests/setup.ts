import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createPgliteDb } from '@hushh/database';
import { LocalMediaStore } from '../src/lib/storage.js';

/**
 * Boots a real PostgreSQL instance in-process (PGlite), applies the migration
 * SQL from packages/database/drizzle, and builds the app around it. This gives
 * integration tests real SQL semantics without external infrastructure.
 */
export async function createTestApp(overrides: { env?: Record<string, string> } = {}) {
  const raw = new PGlite();
  const dir = fileURLToPath(new URL('../../../packages/database/drizzle', import.meta.url));
  // Apply every migration in order (same set migrate.ts applies in prod), so a
  // new migration cannot silently drift from what integration tests exercise.
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await raw.exec(await readFile(join(dir, file), 'utf8'));
  }
  const db = createPgliteDb(raw);

  const media = await LocalMediaStore.open(mkdtempSync(join(tmpdir(), 'hushh-test-')));

  const { loadEnv } = await import('../src/env.js');
  const env = loadEnv({
    ...process.env,
    JWT_SECRET: 'test-secret-that-is-definitely-long-enough',
    JWT_REFRESH_SECRET: 'test-refresh-secret-long-enough-here',
    NODE_ENV: 'test',
    ...overrides.env,
  });

  const { buildApp } = await import('../src/app.js');
  const app = await buildApp({ env, db, media });
  await app.ready();
  return { app, db, media, raw };
}