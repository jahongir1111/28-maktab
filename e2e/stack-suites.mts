/**
 * Runs the e2e suites that need a running stack (smoke, modules, live, mobile) each against its own fresh
 * THROWAWAY database: the database is dropped and created (its name must contain "e2e"), the production server
 * (server/dist + web/dist) starts on a free port with local SMS and LiveKit stand-ins (packages/core/src/testing/
 * fake-sms.ts, fake-livekit.ts) and a TEST-ONLY platform owner, an administrator is created, the suite runs, the
 * server stops.
 *
 *   npm run build                                    (and for «mobile»: cd mobile && npx expo export --platform web --output-dir dist-web)
 *   PLAYWRIGHT_MODULE=… npx tsx e2e/stack-suites.mts [smoke] [modules] [live] [mobile]
 *   E2E_STACK_DB=postgres://postgres@localhost:5432/maktab28_stack_e2e   (default)
 *
 * Every login and password here is invented TEST-ONLY data for the throwaway database.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startFakeLiveKit } from '../packages/core/src/testing/fake-livekit.ts';
import { startFakeSms } from '../packages/core/src/testing/fake-sms.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_STACK_DB ?? 'postgres://postgres@localhost:5432/maktab28_stack_e2e';
const SUITES: Record<string, string> = { smoke: 'e2e/smoke.mjs', modules: 'e2e/modules.mjs', live: 'e2e/live.mjs', mobile: 'e2e/mobile-web.mjs' };
const ADMIN = { login: 'qa-admin', password: 'StackE2eAdmin2026', name: 'QA Administrator' }; // TEST-ONLY
const OWNER = { login: 'qa-platforma', password: 'StackE2eOwner2026', name: 'QA Platforma egasi' }; // TEST-ONLY
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);

const freePort = () =>
  new Promise<number>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => res(typeof a === 'object' && a ? a.port : 0));
    });
  });

async function resetDatabase() {
  const name = new URL(DB).pathname.slice(1);
  if (!/e2e/.test(name)) throw new Error(`Refusing to reset "${name}": the database name must contain "e2e"`);
  const adminUrl = new URL(DB);
  adminUrl.pathname = '/postgres';
  const c = new pg.Client({ connectionString: adminUrl.toString() });
  await c.connect();
  await c.query(`drop database if exists "${name}" with (force)`);
  await c.query(`create database "${name}"`);
  await c.end();
}

const run = (cmd: string, args: string[], env: NodeJS.ProcessEnv, show = true) =>
  new Promise<number>((res) => {
    const p = spawn(cmd, args, { cwd: ROOT, env, stdio: show ? 'inherit' : 'ignore' });
    p.on('exit', (code) => res(code ?? 1));
  });

const results: { suite: string; code: number }[] = [];
for (const suite of wanted) {
  const file = SUITES[suite];
  if (!file) throw new Error(`Unknown suite «${suite}» (${Object.keys(SUITES).join(', ')})`);
  console.log(`\n===== e2e:${suite} — fresh database ${new URL(DB).pathname.slice(1)} =====`);
  await resetDatabase();
  const sms = await startFakeSms();
  const lk = await startFakeLiveKit('TEST_ONLY_LK_KEY', 'test-only-livekit-secret-0123456789abcdef');
  const port = await freePort();
  const BASE = `http://localhost:${port}`;
  const uploads = mkdtempSync(join(tmpdir(), 'm28-stack-uploads-'));
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    DATABASE_URL: DB,
    PUBLIC_ORIGIN: BASE,
    UPLOAD_DIR: uploads,
    BACKUP_HOUR: 'off',
    BACKUP_DIR: `${uploads}-backups`,
    ANTHROPIC_API_KEY: '',
    AI_ENABLED: 'off',
    ESKIZ_BASE_URL: sms.url,
    ESKIZ_EMAIL: 'test-only@example.com',
    ESKIZ_PASSWORD: 'test-only-eskiz-password',
    // Only the live suite has LiveKit (the stand-in); the others run live through the website (relay mode,
    // docs/LIVE.md «0»; its own suite: e2e/live-relay.mts).
    ...(suite === 'live' ? { LIVEKIT_URL: lk.wsUrl, LIVEKIT_API_URL: lk.url, LIVEKIT_API_KEY: 'TEST_ONLY_LK_KEY', LIVEKIT_API_SECRET: 'test-only-livekit-secret-0123456789abcdef' } : {}),
    SUPER_ADMIN_LOGIN: OWNER.login,
    SUPER_ADMIN_PASSWORD: OWNER.password,
    SUPER_ADMIN_NAME: OWNER.name,
  };
  let server: ChildProcess | null = null;
  let log = '';
  try {
    server = spawn(process.execPath, ['server/dist/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (d) => (log += d));
    server.stderr?.on('data', (d) => (log += d));
    const deadline = Date.now() + 40_000;
    for (;;) {
      const ok = await fetch(`http://127.0.0.1:${port}/api/health`)
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) break;
      if (server.exitCode !== null || Date.now() > deadline) throw new Error(`server did not start:\n${log.slice(-2000)}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    const made = await run(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', ADMIN.login, '--name', ADMIN.name], { ...env, ADMIN_PASSWORD: ADMIN.password }, false);
    if (made !== 0) throw new Error('create-admin failed');
    const out = join(ROOT, 'e2e/shots', `stack-${suite}`);
    mkdirSync(out, { recursive: true });
    const code = await run(process.execPath, [file], {
      ...process.env,
      E2E_BASE: BASE,
      E2E_API: BASE,
      E2E_OUT: out,
      E2E_ADMIN_LOGIN: ADMIN.login,
      E2E_ADMIN_PASSWORD: ADMIN.password,
      E2E_OWNER_LOGIN: OWNER.login,
      E2E_OWNER_PASSWORD: OWNER.password,
      E2E_SMS_STANDIN: sms.url.replace(/\/api$/, ''),
      E2E_LIVEKIT_STANDIN: lk.url,
      E2E_DATABASE_URL: DB,
      E2E_UPLOAD_DIR: uploads,
    });
    results.push({ suite, code });
  } catch (err) {
    console.error(err);
    results.push({ suite, code: 1 });
  } finally {
    server?.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    await sms.close();
    await lk.close();
  }
}
console.log(`\n===== ${results.map((r) => `${r.suite}: ${r.code === 0 ? 'PASS' : `FAIL (${r.code})`}`).join(' · ')} =====`);
process.exit(results.every((r) => r.code === 0) ? 0 : 1);
