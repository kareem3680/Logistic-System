import { defineConfig } from 'vitest/config';
import { coverageBase } from './vitest.coverage.js';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    coverage: {
      ...coverageBase,
      reportsDirectory: 'coverage/unit',
      thresholds: {
        statements: 55,
        branches: 45,
        functions: 50,
        lines: 55,
        'src/modules/**/*.service.ts': {
          statements: 90,
          branches: 80,
          functions: 90,
          lines: 90,
        },
        'src/shared/{push,storage}/**': {
          statements: 90,
          branches: 80,
          functions: 95,
          lines: 90,
        },
      },
    },
  },
});
