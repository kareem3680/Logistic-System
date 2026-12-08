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
    MAIL_TRANSPORT: z.enum(['brevo', 'smtp', 'log']).optional(),
    BREVO_API_KEY: z.string().optional(),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('noreply@example.com'),
    MAIL_BRAND_NAME: z.string().default('Logistics System'),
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
    const transport = mailTransportOf(env);
    if (transport === 'brevo' && !env.BREVO_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['BREVO_API_KEY'],
        message: 'BREVO_API_KEY is required when MAIL_TRANSPORT=brevo',
      });
    }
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
  });

export type Env = z.infer<typeof envSchema>;

/** Names the Express app read, accepted when the new name is not set so existing deployments keep working. */
const LEGACY_NAMES: Record<string, string> = {
  MONGODB_URI: 'MONGO_URI',
  MAIL_FROM: 'EMAIL_FROM',
  MAIL_BRAND_NAME: 'EMAIL_BRAND_NAME',
};

function withLegacyNames(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...config };
  for (const [name, legacy] of Object.entries(LEGACY_NAMES)) {
    if (out[name] === undefined && out[legacy] !== undefined)
      out[name] = out[legacy];
  }
  if (out.ALLOWED_ORIGINS === undefined) {
    const hosts = [
      out.MAIN_HOST_DEV,
      out.MAIN_HOST_PROD,
      out.LOCAL_HOST,
    ].filter((host): host is string => typeof host === 'string' && host !== '');
    if (hosts.length) out.ALLOWED_ORIGINS = hosts.join(',');
  }
  return out;
}

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(withLegacyNames(config));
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

export type MailTransportName = 'brevo' | 'smtp' | 'log';

/** MAIL_TRANSPORT, or in production Brevo when BREVO_API_KEY is set (as the Express app sent mail) and SMTP otherwise. */
export function mailTransportOf(
  env: Pick<Env, 'MAIL_TRANSPORT' | 'NODE_ENV' | 'BREVO_API_KEY'>,
): MailTransportName {
  if (env.MAIL_TRANSPORT) return env.MAIL_TRANSPORT;
  if (env.NODE_ENV !== 'production') return 'log';
  return env.BREVO_API_KEY ? 'brevo' : 'smtp';
}

/** Production settings that work but should be fixed; logged at startup. */
export function configWarnings(
  env: Pick<Env, 'NODE_ENV' | 'JWT_SECRET'>,
): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const warnings: string[] = [];
  if (Buffer.byteLength(env.JWT_SECRET) < 32) {
    warnings.push(
      'JWT_SECRET is shorter than 32 bytes: replace it with a longer random secret',
    );
  }
  return warnings;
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
