import { defineConfig } from 'vitest/config';
import {
  coverageBase,
  MODULE_FLOOR,
  PORTED_MODULES,
} from './vitest.coverage.js';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['test/support/e2e-env.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      ...coverageBase,
      reportsDirectory: 'coverage/e2e',
      thresholds: {
        statements: 80,
        branches: 57,
        functions: 88,
        lines: 83,
        'src/modules/**': {
          statements: 90,
          branches: 70,
          functions: 95,
          lines: 92,
        },
        ...Object.fromEntries(
          PORTED_MODULES.map((m) => [`src/modules/${m}/**`, MODULE_FLOOR]),
        ),
      },
    },
  },
});
