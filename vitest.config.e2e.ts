import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      AWS_REGION: 'us-east-1',
      REPORT_QUEUE_URL: 'http://localhost:4566/000000000000/reports',
      REPORT_BUCKET: 'reports-local',
      REPORT_TABLE_NAME: 'reports-jobs',
      // The suite overrides the repository providers, so these names are only
      // needed to satisfy config validation.
      IDEMPOTENCY_TABLE_NAME: 'reports-idempotency',
      JWT_SECRET: 'e2e-only-secret-that-is-at-least-32-chars',
      REDIS_URL: 'redis://localhost:6379',
      // Memory throttling keeps the suite hermetic: no Redis required.
      THROTTLE_STORAGE: 'memory',
      // Effectively off for the functional tests; the throttle spec sets its
      // own limit through process.env before the app is built.
      THROTTLE_LIMIT: '1000',
      THROTTLE_TTL_SECONDS: '60',
    },
  },
});
