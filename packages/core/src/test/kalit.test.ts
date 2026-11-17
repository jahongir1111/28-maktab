import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AI_DEFAULT_MODEL } from '../lib/env-files.js';
import { type FakeAi, startFakeAi } from '../testing/fake-ai.js';

/**
 * ./kalit.sh — AI keys and bot tokens typed in by the school's administrator: scripts/lib/keys.mjs, the
 * launcher commands behind it (scripts/launcher.mjs) and the bash script itself with piped answers. Every
 * project is a fresh temporary copy of the scripts; every key and token here is TEST-ONLY, and the
 * services are local stand-ins (the AI one, and a tiny Telegram getMe).
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const RUNNABLE = existsSync(join(ROOT, 'scripts/lib/keys.mjs')) && existsSync(join(ROOT, 'kalit.sh'));

type Planned = { after: Record<string, string | null>; plan: { rel: string; action: string }[] };
type Keys = {
  AI_DEFAULT_MODELS: Record<string, string>;
  keyProblem: (provider: string, key: string) => string | null;
  keyProvider: (key: string) => string | null;
  maskKey: (key: string) => string;
  maskToken: (token: string) => string;
  planSecrets: (texts: Record<string, string | null>, entries: { vars: string[]; value: string }[], preferred: string[]) => Planned;
};

const GEMINI = 'AIzaTESTONLY000000000000000000000000k001';
const GEMINI_NEW = 'AIzaTESTONLY000000000000000000000000k002';
const GROQ = 'gsk_TESTONLY000000000000000000000000k003';
const CLAUDE = 'sk-ant-TEST-ONLY-000000000000000000000-k004';
const TOKENS = {
  TELEGRAM_BOT_TOKEN: '7000000001:AAF-TEST-ONLY-00000000000000000000t01',
  BOT_ADMIN_TOKEN: '7000000002:AAF-TEST-ONLY-00000000000000000000t02',
  BOT_TEACHER_TOKEN: '7000000003:AAF-TEST-ONLY-00000000000000000000t03',
  BOT_STUDENT_TOKEN: '7000000004:AAF-TEST-ONLY-00000000000000000000t04',
  BOT_PARENT_TOKEN: '7000000005:AAF-TEST-ONLY-00000000000000000000t05',
};
const SECRETS = [GEMINI, GEMINI_NEW, GROQ, CLAUDE, ...Object.values(TOKENS), 'TEST-ONLY-db-pass'];
const DB = 'postgres://maktab:TEST-ONLY-db-pass@localhost:5432/maktab28';

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway project: the scripts copied in, both programs present, the given .env files. */
function project(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'm28-kalit-'));
  temps.push(dir);
  cpSync(join(ROOT, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(join(ROOT, 'kalit.sh'), join(dir, 'kalit.sh'));
  for (const part of ['server', 'bot']) {
    mkdirSync(join(dir, part), { recursive: true });
    writeFileSync(join(dir, part, 'package.json'), '{}');
  }
  for (const [rel, text] of Object.entries(files)) writeFileSync(join(dir, rel), text);
  return dir;
}
const env = (dir: string, rel: string) => parseEnv(readFileSync(join(dir, rel), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n'));
const backups = (dir: string) => (existsSync(join(dir, 'data/env-backups')) ? readdirSync(join(dir, 'data/env-backups')) : []);
const noSecrets = (out: string) => {
  for (const s of SECRETS) expect(out).not.toContain(s);
};

let keys: Keys;
let fake: FakeAi;
let telegram: Server;
let telegramUrl = '';
const launcherEnv = () => ({
  ...process.env,
  NO_COLOR: '1',
  GEMINI_BASE_URL: `${fake.url}/gemini`,
  GROQ_BASE_URL: `${fake.url}/groq/openai/v1`,
  ANTHROPIC_BASE_URL: `${fake.url}/anthropic`,
  OPENAI_BASE_URL: `${fake.url}/openai/v1`,
  TELEGRAM_API_ROOT: telegramUrl,
});
/** Runs a program without blocking this process: the stand-in services live in it. */
function run(cmd: string, args: string[], input: string, extraEnv: Record<string, string> = {}): Promise<{ code: number | null; out: string; stdout: string }> {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { env: { ...launcherEnv(), ...extraEnv }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    child.on('error', fail);
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, out: `${stdout}${stderr}`, stdout });
    });
    child.stdin.end(input);
  });
}
const launcher = (dir: string, args: string[], input = '', extraEnv: Record<string, string> = {}) => run(process.execPath, [join(dir, 'scripts/launcher.mjs'), ...args], input, extraEnv);

beforeAll(async () => {
  if (!RUNNABLE) return;
  keys = (await import(pathToFileURL(join(ROOT, 'scripts/lib/keys.mjs')).href)) as Keys;
  fake = await startFakeAi();
  // Telegram getMe for any TEST-ONLY token: «@test_<bot number>_bot»; a token with «REVOKED» is refused (as after /revoke).
  telegram = createServer((req, res) => {
    const m = /^\/bot(\d+):([^/]+)\/getMe$/.exec(req.url ?? '');
    const ok = m && !m[2]!.includes('REVOKED');
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    res.end(JSON.stringify(ok ? { ok: true, result: { id: Number(m[1]), is_bot: true, username: `test_${m[1]}_bot` } } : { ok: false, error_code: 401, description: 'Unauthorized' }));
  });
  await new Promise<void>((r) => telegram.listen(0, '127.0.0.1', r));
  telegramUrl = `http://127.0.0.1:${(telegram.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await fake?.close();
  await new Promise((r) => (telegram ? telegram.close(r) : r(null)));
});
beforeEach(() => {
  if (!RUNNABLE) return;
  fake.mode = { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' };
  fake.requests = [];
});

describe.runIf(RUNNABLE)('keys and tokens (scripts/lib/keys.mjs)', () => {
  it('recognises a key by its beginning and says plainly what is wrong', async () => {
    expect(keys.keyProblem('gemini', GEMINI)).toBeNull();
    expect(keys.keyProblem('groq', GROQ)).toBeNull();
    expect(keys.keyProblem('anthropic', CLAUDE)).toBeNull();
    expect(keys.keyProblem('gemini', GROQ)).toBe('bu Groq kalitiga o‘xshaydi, Gemini emas — menyuda Groq ni tanlang');
    expect(keys.keyProblem('openai', CLAUDE)).toContain('Claude kalitiga o‘xshaydi');
    expect(keys.keyProblem('groq', 'salom')).toBe('bu Groq kalitiga o‘xshamaydi (namuna: gsk_…)');
    expect(keys.keyProblem('gemini', `${GEMINI} x`)).toContain('bo‘sh joy');
    expect(keys.keyProblem('gemini', '')).toBe('kalit kiritilmadi');
    expect([keys.maskKey(GEMINI), keys.maskKey(GROQ), keys.maskKey(CLAUDE), keys.maskToken(TOKENS.BOT_ADMIN_TOKEN)]).toEqual(['AIza…k001', 'gsk_…k003', 'sk-ant-…k004', '7000000002:…0t02']);
  });

  it('the default models are the programs’ own (packages/core)', async () => {
    expect(keys.AI_DEFAULT_MODELS).toEqual(AI_DEFAULT_MODEL);
  });

  it('a new key goes where the website reads it, filling the commented example under its explanation', async () => {
    const texts = { '.env': null, 'server/.env': `PORT=4000\n# Gemini — Google AI Studio kaliti\n# GEMINI_API_KEY=\nPAYME_KEY=x\n`, 'bot/.env': null };
    const p = keys.planSecrets(texts, [{ vars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], value: GEMINI }], ['server/.env', '.env']);
    expect(p.plan).toEqual([{ rel: 'server/.env', action: 'update' }]);
    expect(p.after['server/.env']).toBe(`PORT=4000\n# Gemini — Google AI Studio kaliti\nGEMINI_API_KEY=${GEMINI}\nPAYME_KEY=x\n`);
  });

  it('a key already written somewhere is replaced there — in every file that has it, under any accepted name', async () => {
    const texts = {
      '.env': `DATABASE_URL=${DB}\nGOOGLE_API_KEY=${GEMINI}\n`,
      'server/.env': 'PORT=4000\n',
      // The bot's copy for PDF/photo imports.
      'bot/.env': `GEMINI_API_KEY=${GEMINI}\nTELEGRAM_MODE=polling\n`,
    };
    const p = keys.planSecrets(texts, [{ vars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], value: GEMINI_NEW }], ['server/.env', '.env']);
    expect(p.plan.map((x) => x.rel)).toEqual(['.env', 'bot/.env']);
    expect(parseEnv(p.after['.env']!)).toEqual({ DATABASE_URL: DB, GOOGLE_API_KEY: GEMINI_NEW, GEMINI_API_KEY: GEMINI_NEW });
    expect(parseEnv(p.after['bot/.env']!)).toEqual({ GEMINI_API_KEY: GEMINI_NEW, TELEGRAM_MODE: 'polling' });
    expect(p.after['server/.env']).toBe('PORT=4000\n');
  });

  it('no settings file at all: the root .env is made, with a header that says what it is', async () => {
    const p = keys.planSecrets({ '.env': null, 'server/.env': null, 'bot/.env': null }, [{ vars: ['GROQ_API_KEY'], value: GROQ }], ['server/.env', '.env']);
    expect(p.plan).toEqual([{ rel: '.env', action: 'create' }]);
    expect(p.after['.env']).toMatch(/^# 28-MAKTAB .*NEVER commit this file\.\nGROQ_API_KEY=gsk_/);
  });

  it('removing the shared bot also clears it under its other names; nothing is added where it was not', async () => {
    const texts = { '.env': `TELEGRAM_TOKEN=${TOKENS.TELEGRAM_BOT_TOKEN}\n`, 'server/.env': null, 'bot/.env': `BOT_ADMIN_TOKEN=${TOKENS.BOT_ADMIN_TOKEN}\n` };
    const p = keys.planSecrets(texts, [{ vars: ['TELEGRAM_BOT_TOKEN', 'BOT_TOKEN', 'TELEGRAM_TOKEN'], value: '' }], ['bot/.env']);
    expect(parseEnv(p.after['.env']!)).toEqual({ TELEGRAM_TOKEN: '', TELEGRAM_BOT_TOKEN: '' });
    expect(p.after['bot/.env']).toBe(texts['bot/.env']);
  });

  it('refuses (writes nothing) when another setting would change — a quoted value over several lines', async () => {
    const texts = { '.env': null, 'server/.env': `GEMINI_API_KEY="first\nsecond"\nPORT=4000\n`, 'bot/.env': null };
    expect(() => keys.planSecrets(texts, [{ vars: ['GEMINI_API_KEY'], value: GEMINI }], ['server/.env'])).toThrow(/hech narsa yozilmadi/);
  });
});

describe.runIf(RUNNABLE)('launcher commands behind ./kalit.sh', () => {
  it('set-ai-key: in place, backed up first, Windows line endings kept, other settings untouched, key never printed', async () => {
    const site = ['﻿# 28-MAKTAB website — local settings', `DATABASE_URL=${DB}`, `GEMINI_API_KEY=${GEMINI}`, 'PAYME_KEY=TEST-ONLY-payme', ''].join('\r\n');
    const dir = project({ 'server/.env': site });
    const r = await launcher(dir, ['set-ai-key', 'gemini'], GEMINI_NEW);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('✓ GEMINI_API_KEY = AIza…k002 → server/.env');
    noSecrets(r.out);
    expect(env(dir, 'server/.env')).toEqual({ DATABASE_URL: DB, GEMINI_API_KEY: GEMINI_NEW, PAYME_KEY: 'TEST-ONLY-payme' });
    expect(readFileSync(join(dir, 'server/.env'), 'utf8')).toContain('\r\n');
    expect(backups(dir)).toHaveLength(1);
    expect(readFileSync(join(dir, 'data/env-backups', backups(dir)[0]!, 'server/.env'), 'utf8')).toBe(site);
    // The same key again: nothing to do, no new backup.
    expect((await launcher(dir, ['set-ai-key', 'gemini'], GEMINI_NEW)).out).toContain('o‘zgarish yo‘q');
    expect(backups(dir)).toHaveLength(1);
    expect((await launcher(dir, ['ai-keys'])).out.trim()).toBe('Claude yo‘q · ChatGPT yo‘q · Gemini AIza…k002 (server/.env) · Groq yo‘q');
  });

  it('set-ai-key: a key of another service is refused and nothing is written', async () => {
    const dir = project({ 'server/.env': 'PORT=4000\n' });
    const r = await launcher(dir, ['set-ai-key', 'gemini'], GROQ);
    expect(r.code).toBe(3);
    expect(r.out).toContain('Groq kalitiga o‘xshaydi');
    noSecrets(r.out);
    expect(readFileSync(join(dir, 'server/.env'), 'utf8')).toBe('PORT=4000\n');
  });

  it('check-ai-key: asks the service’s free model list — working key, wrong key, missing model, refused country, no connection', async () => {
    const dir = project({});
    let r = await launcher(dir, ['check-ai-key', 'groq'], GROQ);
    expect([r.code, r.out.trim()]).toEqual([0, 'kalit ishlaydi ✓ (openai/gpt-oss-120b bor)']);
    r = await launcher(dir, ['check-ai-key', 'gemini'], GEMINI);
    expect([r.code, r.out.trim()]).toEqual([0, 'kalit ishlaydi ✓ (gemini-3.8-flash bor)']);
    // Google's key goes in a header, never in the address.
    expect(fake.requests.map((q) => [q.provider, q.url.includes(GEMINI), q.url.includes(GROQ)])).toEqual([
      ['groq', false, false],
      ['gemini', false, false],
    ]);
    fake.mode.gemini = 'auth';
    r = await launcher(dir, ['check-ai-key', 'gemini'], GEMINI);
    expect(r.code).toBe(3);
    expect(r.out).toContain('xizmat bu kalitni tanimadi');
    fake.mode.gemini = 'location';
    r = await launcher(dir, ['check-ai-key', 'gemini'], GEMINI);
    expect(r.code).toBe(3);
    expect(r.out).toContain('bu mamlakatdan');
    const other = await launcher(dir, ['check-ai-key', 'groq'], GROQ, { GROQ_MODEL: 'no-such-model' });
    expect(other.stdout).toContain('no-such-model bu kalit uchun ro‘yxatda yo‘q');
    const offline = await launcher(dir, ['check-ai-key', 'groq'], GROQ, { GROQ_BASE_URL: 'http://127.0.0.1:9/openai/v1' });
    expect(offline.code).toBe(4);
    expect(offline.stdout).toContain('ulanib bo‘lmadi');
    for (const out of [r.out, other.stdout, offline.stdout]) noSecrets(out);
  });

  it('write-tokens: the five bots into bot/.env (made when missing), masked in the output; duplicates refused', async () => {
    const dir = project({ '.env': `DATABASE_URL=${DB}\n` });
    const lines = Object.entries(TOKENS).map(([k, v]) => `${k}=${v}`);
    let r = await launcher(dir, ['write-tokens'], `${lines.join('\n')}\n`);
    expect(r.code, r.out).toBe(0);
    noSecrets(r.out);
    expect(r.out).toContain('✓ BOT_PARENT_TOKEN = 7000000005:…0t05 → bot/.env');
    expect(env(dir, 'bot/.env')).toEqual(TOKENS);
    // The database still comes from the root .env: nothing was copied or changed there.
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(`DATABASE_URL=${DB}\n`);
    expect((await launcher(dir, ['tokens'])).out.trim()).toBe('all admin teacher student parent');
    // One token in two places would make the bots take turns with Telegram (409): refused, nothing written.
    r = await launcher(dir, ['write-tokens'], `BOT_ADMIN_TOKEN=${TOKENS.BOT_TEACHER_TOKEN}\n`);
    expect(r.code).toBe(3);
    expect(r.out).toContain('Bitta token ikki joyga yozilgan');
    expect(env(dir, 'bot/.env')).toEqual(TOKENS);
    // «-» removes one.
    r = await launcher(dir, ['write-tokens'], 'BOT_PARENT_TOKEN=-\n');
    expect(r.code, r.out).toBe(0);
    expect(env(dir, 'bot/.env').BOT_PARENT_TOKEN).toBe('');
    expect((await launcher(dir, ['write-tokens'], 'BOT_ADMIN_TOKEN=salom\n')).code).toBe(3);
  });
});

describe.runIf(RUNNABLE)('a token file handed over (import-tokens, ./kalit.sh bot FOLDER)', () => {
  /** A folder as unpacked from an archive: FOLDER/28-maktab-env/bot/.env, Windows line endings, comments. */
  const handed = (tokens: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'm28-env-pkg-'));
    temps.push(dir);
    mkdirSync(join(dir, '28-maktab-env', 'bot'), { recursive: true });
    const lines = ['# 28-MAKTAB — Telegram bot tokenlari (MAXFIY)', ...Object.entries(tokens).map(([k, v]) => `${k}=${v}`), ''];
    writeFileSync(join(dir, '28-maktab-env', 'bot', '.env'), lines.join('\r\n'));
    return dir;
  };

  it('each token is checked with Telegram, then written where it already is — no second copy that disagrees', async () => {
    // The shared bot's old token sits in the root .env; the roles have no file yet.
    const dir = project({ '.env': `DATABASE_URL=${DB}\nTELEGRAM_BOT_TOKEN=7000000009:AAF-TEST-ONLY-old0000000000000000000\n` });
    const r = await launcher(dir, ['import-tokens', handed(TOKENS)]);
    expect(r.code, r.out).toBe(0);
    for (const line of ['✓ Umumiy / yordam boti: @test_7000000001_bot', '✓ Ota-ona: @test_7000000005_bot', '✓ TELEGRAM_BOT_TOKEN = 7000000001:…0t01 → .env']) expect(r.out).toContain(line);
    noSecrets(r.out);
    expect(env(dir, '.env')).toEqual({ DATABASE_URL: DB, TELEGRAM_BOT_TOKEN: TOKENS.TELEGRAM_BOT_TOKEN });
    const { TELEGRAM_BOT_TOKEN: _shared, ...roles } = TOKENS;
    expect(env(dir, 'bot/.env')).toEqual(roles);
    expect(r.out).not.toContain('har xil qiymat');
  });

  it('one token Telegram refuses: nothing is written at all', async () => {
    const dir = project({ '.env': `DATABASE_URL=${DB}\n` });
    const r = await launcher(dir, ['import-tokens', handed({ ...TOKENS, BOT_TEACHER_TOKEN: '7000000003:AAF-TEST-ONLY-REVOKED-000000000000000' })]);
    expect(r.code).toBe(3);
    expect(r.out).toContain('✗ O‘qituvchi: Telegram bu tokenni tanimadi');
    expect(r.out).toContain('BOT_TEACHER_TOKEN: Telegram qabul qilmadi — hech narsa yozilmadi');
    expect(existsSync(join(dir, 'bot/.env'))).toBe(false);
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(`DATABASE_URL=${DB}\n`);
  });

  it.runIf(process.platform !== 'win32' && spawnSync('bash', ['--version']).status === 0)('./kalit.sh bot FOLDER (a relative path typed in the project folder)', async () => {
    const pkg = handed(TOKENS);
    const dir = project({});
    const r = await run('bash', ['-c', `cd "${dir}" && ./kalit.sh bot "${relative(dir, pkg).replaceAll('\\', '/')}"`], '');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('5 ta token');
    expect(r.out).toContain('Tayyor');
    noSecrets(r.out);
    expect(env(dir, 'bot/.env')).toEqual(TOKENS);
  });
});

const BASH = process.platform !== 'win32' && spawnSync('bash', ['--version']).status === 0;

describe.runIf(RUNNABLE && BASH)('./kalit.sh (bash, answers piped in)', () => {
  const kalit = (dir: string, input: string, ...args: string[]) => run('bash', [join(dir, 'kalit.sh'), ...args], input);

  it('menu → Groq: checked with the service, written to server/.env, never shown', async () => {
    const dir = project({ 'server/.env': `DATABASE_URL=${DB}\n` });
    const r = await kalit(dir, `2\n${GROQ}\n\n`);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('Groq: kalit ishlaydi ✓ (openai/gpt-oss-120b bor)');
    expect(r.out).toContain('✓ GROQ_API_KEY = gsk_…k003 → server/.env');
    expect(r.out).toContain('npm run dev');
    noSecrets(r.out);
    expect(env(dir, 'server/.env')).toEqual({ DATABASE_URL: DB, GROQ_API_KEY: GROQ });
  });

  it('a wrong key is asked again; Enter gives up without writing anything', async () => {
    const dir = project({ 'server/.env': 'PORT=4000\n' });
    fake.mode.gemini = 'auth';
    const r = await kalit(dir, `${GEMINI}\n\n`, 'gemini');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('xizmat bu kalitni tanimadi');
    expect(r.out).toContain('Gemini kaliti kiritilmadi');
    expect(r.out).not.toContain('Tayyor');
    noSecrets(r.out);
    expect(readFileSync(join(dir, 'server/.env'), 'utf8')).toBe('PORT=4000\n');
  });

  it('bot tokens: the shared bot and one bot per role, each checked with Telegram (getMe)', async () => {
    const dir = project({ '.env': `DATABASE_URL=${DB}\n` });
    const input = [TOKENS.TELEGRAM_BOT_TOKEN, 'h', TOKENS.BOT_ADMIN_TOKEN, TOKENS.BOT_TEACHER_TOKEN, TOKENS.BOT_STUDENT_TOKEN, TOKENS.BOT_PARENT_TOKEN, ''].join('\n');
    const r = await kalit(dir, input, 'bot');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('Umumiy bot (hamma rollar): @test_7000000001_bot');
    expect(r.out).toContain('Ota-ona: @test_7000000005_bot');
    noSecrets(r.out);
    expect(env(dir, 'bot/.env')).toEqual(TOKENS);
  });
});
