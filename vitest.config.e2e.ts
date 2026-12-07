import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['test/support/e2e-env.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
