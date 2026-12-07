import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

/**
 * Applies migrations using the DATABASE_URL connection string.
 * Usage: pnpm --filter @hushh/database migrate
 * Note: the migrations folder is the single source of truth; the Drizzle schema
 * (src/schema.ts) mirrors it for typed access.
 */
export async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Set it before running migrations.');
    process.exitCode = 1;
    return;
  }
  const pool = new Pool({ connectionString: url });
  const dir = fileURLToPath(new URL('../drizzle', import.meta.url));
  const files = (await readdirSafe(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(`${dir}/${file}`, 'utf8');
    console.log(`applying ${file}`);
    await pool.query(sql);
  }
  await pool.end();
  console.log(`applied ${files.length} migration(s)`);
}

async function readdirSafe(dir: string): Promise<string[]> {
  const { readdir } = await import('node:fs/promises');
  return readdir(dir);
}

void main();