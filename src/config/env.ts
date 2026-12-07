import { z } from 'zod';

const toBool = z.enum(['true', 'false']).transform((value) => value === 'true');

const trustProxy = z
  .string()
  .default('false')
  .transform((value, ctx) => {
    if (value === 'false') return false;
    if (value === 'true') {
      ctx.addIssue({
        code: 'custom',
        message:
          'TRUST_PROXY=true lets clients forge their address: give a hop count or addresses',
      });
      return z.NEVER;
    }
    return /^\d+$/.test(value) ? Number(value) : value;
  });

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    MONGODB_URI: z.string().min(1),
    MONGODB_TLS: toBool.optional(),
    MONGODB_TLS_CA: z.string().optional(),
    REDIS_URL: z.string().optional(),
    REDIS_CONNECT_TIMEOUT: z.coerce.number().int().positive().default(5000),
    CACHE_TTL: z.coerce.number().int().positive().default(3600),
    JWT_SECRET: z.string().min(1),
    JWT_ACCESS_EXPIRE: z.string().optional(),
    JWT_EXPIRE_IN: z.string().optional(),
    MAIL_TRANSPORT: z.enum(['smtp', 'log']).optional(),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('noreply@example.com'),
    MAIL_BRAND_NAME: z.string().default('Styles Dispatch'),
    THROTTLE_TTL: z.coerce.number().int().positive().default(60_000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
    TRUST_PROXY: trustProxy,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'log', 'info', 'debug', 'verbose'])
      .default('info'),
    ALLOWED_ORIGINS: z.string().default(''),
    SOCKET_RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60_000),
    SOCKET_RATE_LIMIT_MAX_COUNT: z.coerce.number().int().positive().default(20),
    SOCKET_RATE_LIMITER_CLEANUP_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(300_000),
    SOCKET_RATE_LIMITER_TTL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(600_000),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_REDIRECT_URI: z.string().optional(),
    GOOGLE_REFRESH_TOKEN: z.string().optional(),
    GOOGLE_DRIVE_FOLDER_ID: z.string().optional(),
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  })
  .superRefine((env, ctx) => {
    const transport =
      env.MAIL_TRANSPORT ?? (env.NODE_ENV === 'production' ? 'smtp' : 'log');
    if (transport === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'SMTP_URL is required when MAIL_TRANSPORT=smtp',
      });
    }
    if (env.NODE_ENV === 'production' && transport === 'log') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'MAIL_TRANSPORT=log is not allowed in production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.REDIS_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required in production (locks, cache)',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      Buffer.byteLength(env.JWT_SECRET) < 32
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 bytes in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new Error(
      `Invalid environment configuration:\n  ${problems.join('\n  ')}`,
    );
  }
  return result.data;
}

export function mailTransportOf(env: Env): 'smtp' | 'log' {
  return env.MAIL_TRANSPORT ?? (env.NODE_ENV === 'production' ? 'smtp' : 'log');
}

/** JWT_ACCESS_EXPIRE, or the Express app's JWT_EXPIRE_IN, as a duration string ('15m', '90d'). */
export function accessTokenTtl(
  env: Pick<Env, 'JWT_ACCESS_EXPIRE' | 'JWT_EXPIRE_IN'>,
): string {
  return env.JWT_ACCESS_EXPIRE ?? env.JWT_EXPIRE_IN ?? '15m';
}

export function allowedOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
