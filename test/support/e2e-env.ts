import { randomBytes } from 'node:crypto';

/**
 * Runs before each e2e file is loaded. The tests need a disposable MongoDB (a local replica set, e.g. the one in
 * docker-compose); each file gets its own database, dropped when the file ends. A non-local URI is refused, so a
 * test run can never touch a real database.
 */
const base =
  process.env.TEST_MONGODB_URI ??
  'mongodb://localhost:27017/?directConnection=true';
const url = new URL(base);
if (!['localhost', '127.0.0.1', '[::1]', 'mongo'].includes(url.hostname)) {
  throw new Error(
    `TEST_MONGODB_URI must point at a local, disposable MongoDB (got host ${url.hostname})`,
  );
}
url.pathname = `/styles_e2e_${randomBytes(4).toString('hex')}`;

Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGODB_URI: url.toString(),
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ACCESS_EXPIRE: '15m',
  MAIL_TRANSPORT: 'log',
  OBSERVE_APP_KEY: '',
  OBSERVE_APP_SECRET: '',
  LOG_LEVEL: 'error',
  ...(process.env.TEST_REDIS_URL
    ? { REDIS_URL: process.env.TEST_REDIS_URL }
    : { REDIS_URL: '' }),
});
