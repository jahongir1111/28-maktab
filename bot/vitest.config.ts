import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const core = resolve(import.meta.dirname, '../packages/core/src');
// A dedicated database that the tests wipe — never point this at real data (name must contain "test").
const testDb = process.env.TEST_BOT_DATABASE_URL ?? 'postgres://postgres@localhost:5433/maktab28_bot_test';
process.env.M28_TEST_DATABASE_URL = testDb; // read by the global setup, which runs in this process

export default defineConfig({
  // Tests run against the shared core's source (like `tsx` in development), not its build.
  resolve: { alias: [{ find: /^@m28\/core\/(.*)\.js$/, replacement: `${core}/$1.ts` }] },
  test: {
    include: ['src/**/*.test.ts'],
    globalSetup: [join(core, 'testing/global-setup.ts')],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDb,
      PUBLIC_ORIGIN: 'http://localhost:5173',
      TELEGRAM_MODE: 'off',
      UPLOAD_DIR: join(tmpdir(), 'm28-bot-test-uploads'),
    },
  },
});
