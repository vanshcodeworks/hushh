import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';

export type PgDatabase = ReturnType<typeof drizzleNodePg>;
export type PgliteDatabase = ReturnType<typeof drizzlePglite>;
export type AnyDatabase = PgDatabase | PgliteDatabase;

/** Create a Drizzle instance from a node-postgres Pool or driver. */
export function createPgDb(pool: unknown): PgDatabase {
  return drizzleNodePg(pool as never);
}

/** Create a Drizzle instance from a PGlite driver (tests and local single-process runs). */
export function createPgliteDb(driver: unknown): PgliteDatabase {
  return drizzlePglite(driver as never);
}

export async function migratePgDb(db: PgDatabase): Promise<void> {
  await migratePg(db, { migrationsFolder: migrationsFolder() });
}

export async function migratePgliteDb(db: PgliteDatabase): Promise<void> {
  await migratePglite(db, { migrationsFolder: migrationsFolder() });
}

function migrationsFolder(): string {
  return fileURLToPath(new URL('../drizzle', import.meta.url));
}

export * from './schema.js';