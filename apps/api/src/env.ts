import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  APP_ORIGIN: z.string().default('*'),
  /**
   * bcrypt cost. 12 is the desktop default but costs ~300 ms on a 1-OCPU ARM
   * core; 10 keeps login under ~80 ms there while remaining acceptable for a
   * private testing deployment. Never below 10.
   */
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  /** Node-postgres pool ceiling. Keep it below Postgres max_connections. */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_ENDPOINT: z.string().optional(),
  FCM_SERVICE_ACCOUNT: z.string().optional(),
  TURN_URLS: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_SECRET: z.string().optional(),
  PGLITE_DATA_DIR: z.string().optional(),
  MEDIA_LOCAL_DIR: z.string().optional(),
});

export type ApiEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ');
    throw new Error(`invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}