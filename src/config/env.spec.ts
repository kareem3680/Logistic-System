import { describe, expect, it } from 'vitest';
import { configWarnings, mailTransportOf, validateEnv } from './env.js';

const base = {
  JWT_SECRET: 'x'.repeat(40),
  MONGODB_URI: 'mongodb://localhost/test',
};

describe('validateEnv', () => {
  it("reads the Express app's variable names when the new ones are missing", () => {
    const env = validateEnv({
      JWT_SECRET: base.JWT_SECRET,
      MONGO_URI: 'mongodb://legacy/db',
      EMAIL_FROM: 'noreply@legacy.test',
      EMAIL_BRAND_NAME: 'Legacy',
      MAIN_HOST_PROD: 'https://app.test',
      LOCAL_HOST: 'http://localhost:3000',
    });
    expect(env).toMatchObject({
      MONGODB_URI: 'mongodb://legacy/db',
      MAIL_FROM: 'noreply@legacy.test',
      MAIL_BRAND_NAME: 'Legacy',
      ALLOWED_ORIGINS: 'https://app.test,http://localhost:3000',
    });
  });

  it('prefers the new names over the legacy ones', () => {
    expect(
      validateEnv({ ...base, MONGO_URI: 'mongodb://legacy/db' }).MONGODB_URI,
    ).toBe(base.MONGODB_URI);
  });

  it('sends production mail through Brevo when BREVO_API_KEY is set, and needs SMTP_URL otherwise', () => {
    const prod = { ...base, NODE_ENV: 'production' };
    expect(mailTransportOf(validateEnv({ ...prod, BREVO_API_KEY: 'k' }))).toBe(
      'brevo',
    );
    expect(() => validateEnv(prod)).toThrow(/SMTP_URL is required/);
    expect(() => validateEnv({ ...prod, MAIL_TRANSPORT: 'log' })).toThrow(
      /not allowed in production/,
    );
    expect(() => validateEnv({ ...base, MAIL_TRANSPORT: 'brevo' })).toThrow(
      /BREVO_API_KEY is required/,
    );
  });

  it('warns about a short secret in production without refusing to start', () => {
    const env = validateEnv({
      ...base,
      NODE_ENV: 'production',
      BREVO_API_KEY: 'k',
      JWT_SECRET: 'short',
    });
    expect(configWarnings(env)).toHaveLength(1);
    expect(configWarnings(validateEnv(base))).toEqual([]);
  });
});
