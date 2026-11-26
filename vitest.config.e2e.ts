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
    },
  },
});
