import type { CoverageOptions } from 'vitest/node';

/** What both suites measure: the NestJS code, without the Express app being retired. */
export const coverageBase = {
  provider: 'v8',
  include: ['src/**/*.ts'],
  exclude: ['src/legacy/**', 'src/**/*.spec.ts', 'src/main.ts'],
  reporter: ['text-summary', 'json-summary', 'html'],
} satisfies CoverageOptions;

/** Ported feature modules: each must keep this floor in the e2e + integration run. Add a module when it is ported. */
export const PORTED_MODULES = [
  'identity/auth',
  'identity/companies',
  'identity/password',
  'identity/users',
  'fleet/drivers',
  'fleet/trucks',
  'fleet/maintenance',
  'fleet/service-centers',
  'crm/customers',
  'crm/job-applications',
  'workspace/palettes',
  'communication/notifications',
  'communication/chat',
  'communication/realtime',
  'dispatch/comments',
  'dispatch/loads',
  'dispatch/settings',
  'dispatch/summary',
  'driver-portal/driver-loads',
  'driver-portal/pay-check',
  'driver-portal/fcm-tokens',
  'driver-portal/time-off',
];

export const MODULE_FLOOR = {
  statements: 80,
  branches: 50,
  functions: 85,
  lines: 80,
};
