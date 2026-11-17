import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Unit tests of the shared core (no database needed; the URL below is never connected to).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://unused@localhost:1/unit_tests_do_not_connect',
      UPLOAD_DIR: join(tmpdir(), 'm28-core-unit-uploads'),
    },
  },
});
