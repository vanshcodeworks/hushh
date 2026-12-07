import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  PUBLIC_API_BASE_URL: z.string().url().default('http://127.0.0.1:3000'),
  DATABASE_URL: z.string().min(1).optional(),
  JWT_ACCESS_SECRET: secret.optional(),
  JWT_REFRESH_SECRET: secret.optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(3600).max(31536000).default(2_592_000),
  CORS_ORIGINS: z.string().default('*'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  BODY_LIMIT_BYTES: z.coerce.number().int().min(1024).default(26 * 1024 * 1024),
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_BUCKET: z.string().min(1).optional(),
  R2_ENDPOINT: z.string().url().optional(),
  MEDIA_LOCAL_DIR: z.string().min(1).default('./.local-media'),
  FCM_SERVICE_ACCOUNT: z.string().min(1).optional(),
  EMAIL_VERIFY_CODE: z.string().regex(/^\d{6}$/).optional(),
  LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
  RING_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  EXPIRY_JOB_MS: z.coerce.number().int().min(10_000).default(300_000),
});

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
}

export interface AppConfig {
  readonly NODE_ENV: 'development' | 'test' | 'production';
  readonly PORT: number;
  readonly HOST: string;
  readonly PUBLIC_API_BASE_URL: string;
  readonly DATABASE_URL?: string;
  readonly JWT_ACCESS_SECRET: string;
  readonly JWT_REFRESH_SECRET: string;
  readonly ACCESS_TOKEN_TTL_SECONDS: number;
  readonly REFRESH_TOKEN_TTL_SECONDS: number;
  readonly CORS_ORIGINS: string;
  readonly RATE_LIMIT_MAX: number;
  readonly RATE_LIMIT_WINDOW_MS: number;
  readonly BODY_LIMIT_BYTES: number;
  readonly r2?: R2Config;
  readonly MEDIA_LOCAL_DIR: string;
  readonly FCM_SERVICE_ACCOUNT?: string;
  readonly EMAIL_VERIFY_CODE?: string;
  readonly LOG_LEVEL: 'silent' | 'error' | 'warn' | 'info' | 'debug';
  readonly RING_TIMEOUT_MS: number;
  readonly EXPIRY_JOB_MS: number;
}

const TEST_ACCESS_SECRET = 'test-only-access-secret-not-for-production';
const TEST_REFRESH_SECRET = 'test-only-refresh-secret-not-for-production';

/**
 * Fails fast with field names only. Never includes values (they may be secrets).
 * The in-memory repository used by tests does not need DATABASE_URL.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || 'root').join(', ');
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  const raw = parsed.data;
  const problems: string[] = [];
  if (raw.NODE_ENV !== 'test') {
    if (!raw.DATABASE_URL) problems.push('DATABASE_URL');
    if (!raw.JWT_ACCESS_SECRET) problems.push('JWT_ACCESS_SECRET');
    if (!raw.JWT_REFRESH_SECRET) problems.push('JWT_REFRESH_SECRET');
  }
  const r2Parts = [raw.R2_ACCOUNT_ID, raw.R2_ACCESS_KEY_ID, raw.R2_SECRET_ACCESS_KEY, raw.R2_BUCKET];
  if (r2Parts.some((part) => part !== undefined) && r2Parts.some((part) => part === undefined)) {
    problems.push('R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET (all or none)');
  }
  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join(', ')}`);
  }
  let r2: R2Config | undefined;
  if (raw.R2_ACCOUNT_ID && raw.R2_ACCESS_KEY_ID && raw.R2_SECRET_ACCESS_KEY && raw.R2_BUCKET) {
    r2 = {
      accountId: raw.R2_ACCOUNT_ID,
      accessKeyId: raw.R2_ACCESS_KEY_ID,
      secretAccessKey: raw.R2_SECRET_ACCESS_KEY,
      bucket: raw.R2_BUCKET,
      endpoint: raw.R2_ENDPOINT ?? `https://${raw.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    };
  }
  return {
    NODE_ENV: raw.NODE_ENV,
    PORT: raw.PORT,
    HOST: raw.HOST,
    PUBLIC_API_BASE_URL: raw.PUBLIC_API_BASE_URL.replace(/\/$/, ''),
    DATABASE_URL: raw.DATABASE_URL,
    JWT_ACCESS_SECRET: raw.JWT_ACCESS_SECRET ?? TEST_ACCESS_SECRET,
    JWT_REFRESH_SECRET: raw.JWT_REFRESH_SECRET ?? TEST_REFRESH_SECRET,
    ACCESS_TOKEN_TTL_SECONDS: raw.ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS: raw.REFRESH_TOKEN_TTL_SECONDS,
    CORS_ORIGINS: raw.CORS_ORIGINS,
    RATE_LIMIT_MAX: raw.RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS: raw.RATE_LIMIT_WINDOW_MS,
    BODY_LIMIT_BYTES: raw.BODY_LIMIT_BYTES,
    r2,
    MEDIA_LOCAL_DIR: raw.MEDIA_LOCAL_DIR,
    FCM_SERVICE_ACCOUNT: raw.FCM_SERVICE_ACCOUNT,
    EMAIL_VERIFY_CODE: raw.EMAIL_VERIFY_CODE,
    LOG_LEVEL: raw.LOG_LEVEL,
    RING_TIMEOUT_MS: raw.RING_TIMEOUT_MS,
    EXPIRY_JOB_MS: raw.EXPIRY_JOB_MS,
  };
}
