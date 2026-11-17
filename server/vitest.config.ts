import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const core = resolve(import.meta.dirname, '../packages/core/src');
// A dedicated database that the tests wipe — never point this at real data (name must contain "test").
const testDb = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/maktab28_test';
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
      // Test uploads never touch the real upload directory.
      UPLOAD_DIR: join(tmpdir(), 'm28-test-uploads'),
      // Known first-run setup code for the /api/setup tests (the real one is random or set by npm run dev).
      M28_SETUP_CODE: '2468-1357',
      // TEST-ONLY keys: the AI APIs are replaced by a local stand-in (testing/fake-ai.ts) on this port.
      // Tests that need "no AI" install their own provider (setAiProviderForTests).
      ANTHROPIC_API_KEY: 'sk-ant-test-only-key-0001',
      OPENAI_API_KEY: 'sk-test-only-key-0002',
      GEMINI_API_KEY: 'AIza-test-only-key-0003',
      GROQ_API_KEY: 'gsk_test-only-key-0004',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:18765/anthropic',
      OPENAI_BASE_URL: 'http://127.0.0.1:18765/openai/v1',
      GEMINI_BASE_URL: 'http://127.0.0.1:18765/gemini',
      GROQ_BASE_URL: 'http://127.0.0.1:18765/groq/openai/v1',
      AI_PROVIDER: 'anthropic',
      AI_FALLBACK: 'openai,gemini,groq',
    },
  },
});
