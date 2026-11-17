import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * npm run env:yangila (scripts/env-merge.mjs) and the .env consistency checks of npm run tekshir
 * (scripts/lib/common.mjs). The scripts are plain JavaScript in the repository root; this is the test
 * runner that needs no database. Every project and source folder here is a fresh temporary folder;
 * all values are TEST-ONLY.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'scripts/env-merge.mjs');
const RUNNABLE = existsSync(CLI);

type Conflict = { key: string; files: string[]; site: string | null; bot: string | null; unused: string[]; split: string | null };
type Merged = { text: string; added: string[]; updated: string[]; unchanged: string[]; kept: string[]; sample: string[]; commentedSample: boolean };

const temps: string[] = [];
const temp = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), `m28-env-${name}-`));
  temps.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A project folder with both programs (their package.json) and the given .env files. */
function project(files: Record<string, string>, programs = { site: true, bot: true }) {
  const dir = temp('project');
  if (programs.site) {
    mkdirSync(join(dir, 'server'), { recursive: true });
    writeFileSync(join(dir, 'server/package.json'), '{}');
  }
  if (programs.bot) {
    mkdirSync(join(dir, 'bot'), { recursive: true });
    writeFileSync(join(dir, 'bot/package.json'), '{}');
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

function source(files: Record<string, string>, nested = '') {
  const dir = temp('source');
  for (const [rel, text] of Object.entries(files)) {
    const file = join(dir, nested, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

const run = (from: string, into: string, ...flags: string[]) => {
  const r = spawnSync(process.execPath, [CLI, from, '--loyiha', into, ...flags], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const env = (dir: string, rel: string) =>
  parseEnv(
    readFileSync(join(dir, rel), 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n'),
  );
const backups = (dir: string) => (existsSync(join(dir, 'data/env-backups')) ? readdirSync(join(dir, 'data/env-backups')) : []);

const OLD_KEY = 'TEST-ONLY-anthropic-old';
const NEW_KEY = 'TEST-ONLY-anthropic-new';
const OPENAI = 'TEST-ONLY-openai-key';
const GEMINI = 'TEST-ONLY-gemini-key';
const PAYME = 'TEST-ONLY-payme-key';
const TOKEN = 'TEST-ONLY-bot-token';
const DB = 'postgres://maktab:TEST-ONLY-db-pass@localhost:5432/maktab28';
const SECRETS = [OLD_KEY, NEW_KEY, OPENAI, GEMINI, PAYME, TOKEN, 'TEST-ONLY-db-pass'];

// The person's website settings: Windows line endings, a byte-order mark (Notepad), comments,
// a commented example under its explanation, values only this file has.
const SITE_ENV = [
  '\uFEFF# 28-MAKTAB website — local settings',
  'NODE_ENV=production',
  `DATABASE_URL=${DB}`,
  'PORT=4000',
  '# Claude (asosiy)',
  `ANTHROPIC_API_KEY=${OLD_KEY}`,
  '# Gemini — Google AI Studio kaliti',
  '# GEMINI_API_KEY=',
  `PAYME_KEY=${PAYME}`,
  'DIRECTOR_LOGIN=direktor',
  '',
].join('\r\n');

describe.runIf(RUNNABLE)('npm run env:yangila', () => {
  it('writes only the new values, keeps everything else, backs up first and prints no value', () => {
    const into = project({ 'server/.env': SITE_ENV });
    const before = readFileSync(join(into, 'server/.env'));
    // An archive unpacked into a folder of its own; the website's file and a new bot file.
    const from = source(
      {
        'server/.env': [
          `ANTHROPIC_API_KEY=${NEW_KEY}`,
          `OPENAI_API_KEY=${OPENAI}`,
          `GEMINI_API_KEY=${GEMINI}`,
          'PAYME_KEY=',
          "SMS_CODE_TEXT='28-maktab: kod {code} # maxfiy'",
          `DATABASE_URL=${DB}`,
          '',
        ].join('\n'),
        'bot/.env': [`TELEGRAM_BOT_TOKEN=${TOKEN}`, `DATABASE_URL=${DB}`, 'TELEGRAM_MODE=polling', ''].join('\n'),
        // Everything here already reaches the programs from their own files: no root .env is made.
        '.env': [`TELEGRAM_BOT_TOKEN=${TOKEN}`, `DATABASE_URL=${DB}`, 'PORT=4000', ''].join('\n'),
      },
      '28-maktab-env',
    );
    const r = run(from, into);
    expect(r.code, r.out).toBe(0);
    for (const secret of SECRETS) expect(r.out).not.toContain(secret);
    expect(r.out).toMatch(/yangilandi: ANTHROPIC_API_KEY/);
    // Names in alphabetical order (as node's .env parser returns them).
    expect(r.out).toMatch(/qo‘shildi: GEMINI_API_KEY, OPENAI_API_KEY, SMS_CODE_TEXT/);
    expect(r.out).toMatch(/saqlandi: PAYME_KEY/);
    expect(r.out).toMatch(/bot\/\.env — yaratildi \(3 ta sozlama\)/);
    expect(r.out).toMatch(/\n\.env — yaratilmadi: undagi 3 ta qiymat dasturlarga boshqa fayldan allaqachon yetadi/);
    expect(r.out).toContain('Fayllar orasida zid qiymat yo‘q');

    const site = env(into, 'server/.env');
    expect(site).toMatchObject({ ANTHROPIC_API_KEY: NEW_KEY, OPENAI_API_KEY: OPENAI, GEMINI_API_KEY: GEMINI, PAYME_KEY: PAYME, SMS_CODE_TEXT: '28-maktab: kod {code} # maxfiy' });
    expect(site).toMatchObject({ NODE_ENV: 'production', DATABASE_URL: DB, PORT: '4000', DIRECTOR_LOGIN: 'direktor' });
    const raw = readFileSync(join(into, 'server/.env'), 'utf8');
    expect(raw.split('\r\n').length).toBe(raw.split('\n').length); // still Windows line endings
    expect(raw).toContain('# Claude (asosiy)\r\nANTHROPIC_API_KEY=');
    expect(raw).toContain(`# Gemini — Google AI Studio kaliti\r\nGEMINI_API_KEY=${GEMINI}\r\n`); // filled in under its explanation
    expect(env(into, 'bot/.env')).toEqual({ TELEGRAM_BOT_TOKEN: TOKEN, DATABASE_URL: DB, TELEGRAM_MODE: 'polling' });
    expect(existsSync(join(into, '.env'))).toBe(false);

    const [stamp, ...more] = backups(into);
    expect(more).toEqual([]);
    expect(readFileSync(join(into, 'data/env-backups', stamp as string, 'server/.env')).equals(before)).toBe(true);
    if (process.platform !== 'win32') {
      expect(statSync(join(into, 'server/.env')).mode & 0o777).toBe(0o600);
      expect(statSync(join(into, 'data/env-backups', stamp as string, 'server/.env')).mode & 0o777).toBe(0o600);
    }

    // The same again: nothing left to change, no new backup.
    const again = run(from, into);
    expect(again.code, again.out).toBe(0);
    expect(again.out).toMatch(/server\/\.env — o‘zgarish yo‘q/);
    expect(backups(into)).toHaveLength(1);
  });

  it('a missing root .env is made when it gives a program something new', () => {
    const into = project({ 'server/.env': `DATABASE_URL=${DB}\nANTHROPIC_API_KEY=${NEW_KEY}\n`, 'bot/.env': `DATABASE_URL=${DB}\nTELEGRAM_BOT_TOKEN=${TOKEN}\n` });
    // The bots have no AI key of their own: from the root .env they get one for PDF imports.
    const r = run(source({ '.env': `ANTHROPIC_API_KEY=${NEW_KEY}\nTZ_SCHOOL=Asia/Tashkent\n` }), into);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/\.env — yaratildi \(2 ta sozlama\)/);
    expect(env(into, '.env')).toEqual({ ANTHROPIC_API_KEY: NEW_KEY, TZ_SCHOOL: 'Asia/Tashkent' });
    expect(backups(into)).toEqual([]); // nothing existing changed
  });

  it('--faqat-korsat shows the change and writes nothing', () => {
    const into = project({ 'server/.env': SITE_ENV });
    const before = readFileSync(join(into, 'server/.env'));
    const r = run(source({ 'server/.env': `ANTHROPIC_API_KEY=${NEW_KEY}\n` }), into, '--faqat-korsat');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/yangilanadi: ANTHROPIC_API_KEY/);
    expect(r.out).toContain('hech narsa yozilmaydi');
    expect(readFileSync(join(into, 'server/.env')).equals(before)).toBe(true);
    expect(backups(into)).toEqual([]);
  });

  it('refuses a change that would give the website and the bots different databases', () => {
    const into = project({ 'server/.env': `DATABASE_URL=${DB}\n`, 'bot/.env': `DATABASE_URL=${DB}\nTELEGRAM_BOT_TOKEN=${TOKEN}\n` });
    const before = readFileSync(join(into, 'bot/.env'));
    const r = run(source({ 'bot/.env': 'DATABASE_URL=postgres://other:TEST-ONLY-db-pass@localhost:5432/boshqa\n' }), into);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/✗ DATABASE_URL: sayt server\/\.env dagisini, bot bot\/\.env dagisini ishlatadi va ular har xil/);
    expect(r.out).toContain('Hech narsa yozilmadi');
    for (const secret of SECRETS) expect(r.out).not.toContain(secret);
    expect(readFileSync(join(into, 'bot/.env')).equals(before)).toBe(true);
    expect(backups(into)).toEqual([]);
  });

  it('comments out a sample database address left in a file and never brings one in', () => {
    const into = project({ 'server/.env': '# Baza\nDATABASE_URL=postgres://USER:PASSWORD@localhost:5432/maktab28\nPORT=4000\n' });
    const r = run(source({ 'server/.env': 'DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/maktab28\nPORT=4100\nTELEGRAM_BOT_TOKEN=123456789:AA…\n' }), into);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/namunadagi qiymat olib kirilmadi: DATABASE_URL, TELEGRAM_BOT_TOKEN/);
    expect(r.out).toMatch(/namunadagi DATABASE_URL \(USER:PASSWORD\) # bilan yopildi/);
    const site = env(into, 'server/.env');
    expect(site.DATABASE_URL).toBeUndefined();
    expect(site.PORT).toBe('4100');
    expect(readFileSync(join(into, 'server/.env'), 'utf8')).toContain('# Baza\n# DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/maktab28\n');
  });

  it('a file for a program the package does not have is skipped; wrong folders are explained', () => {
    const into = project({ 'server/.env': SITE_ENV }, { site: true, bot: false });
    const r = run(source({ 'bot/.env': `TELEGRAM_BOT_TOKEN=${TOKEN}\n` }), into);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('bot/.env — bu paketda bot yo‘q, o‘tkazib yuborildi');
    expect(existsSync(join(into, 'bot/.env'))).toBe(false);

    const empty = run(temp('empty'), into);
    expect(empty.code).toBe(1);
    expect(empty.out).toMatch(/ichida \.env, server\/\.env yoki bot\/\.env topilmadi/);
    const self = run(into, into);
    expect(self.code).toBe(1);
    expect(self.out).toContain('bu loyihaning o‘z papkasi');
  });
});

describe.runIf(RUNNABLE)('the merge rules', async () => {
  const lib = (await import(pathToFileURL(join(ROOT, 'scripts/lib/env-merge.mjs')).href)) as {
    mergeEnvText: (target: string, source: string) => Merged;
    MergeError: new (...args: unknown[]) => Error;
  };

  it('quotes what needs quoting and reads every value back exactly', () => {
    const values = ['plain', 'two words', 'a#b', '  spaces  ', 'C:\\Users\\nodir\\maktab', "it's", 'say "hi"', "mix ' and `", '{code} — 28-maktab', '$HOME'];
    let target = '# head\nKEEP=1\n';
    const source = values.map((v, i) => `V${i}=${JSON.stringify(v)}`).join('\n'); // double-quoted in the source
    const expected = parseEnv(source);
    const merged = lib.mergeEnvText(target, source);
    target = merged.text;
    expect(parseEnv(target)).toEqual({ KEEP: '1', ...expected });
    expect(merged.added).toHaveLength(values.length);
  });

  it('refuses rather than damaging a value written over several lines or one it cannot quote', () => {
    expect(() => lib.mergeEnvText('CERT="first\nsecond"\nKEEP=1\n', 'CERT=new\n')).toThrow(/bir necha qatorli/);
    expect(() => lib.mergeEnvText('KEEP=1\n', 'X=a\'b`c"d\n')).toThrow(lib.MergeError);
    // Other settings of such a file are still brought in.
    expect(parseEnv(lib.mergeEnvText('CERT="first\nsecond"\nKEEP=1\n', 'KEEP=2\n').text)).toEqual({ CERT: 'first\nsecond', KEEP: '2' });
  });
});

describe.runIf(RUNNABLE)('.env consistency (npm run tekshir)', async () => {
  const common = (await import(pathToFileURL(join(ROOT, 'scripts/lib/common.mjs')).href)) as {
    envConflicts: (texts: Record<string, string | null>, root: string) => Conflict[];
    unknownEnvKeys: (known: Iterable<string>, texts: Record<string, string | null>) => Record<string, string[]>;
    conflictText: (c: Conflict) => string;
  };
  const dir = project({});
  const texts = (files: Record<string, string>) => ({ '.env': null, 'server/.env': null, 'bot/.env': null, ...files });

  it('the website and the bots on different databases is a problem; the same database spelled differently is not', () => {
    const split = common.envConflicts(texts({ 'server/.env': `DATABASE_URL=${DB}\n`, 'bot/.env': 'DATABASE_URL=postgres://maktab:x@localhost:5432/boshqa\n' }), dir);
    expect(split).toHaveLength(1);
    expect(split[0]).toMatchObject({ key: 'DATABASE_URL', site: 'server/.env', bot: 'bot/.env', unused: [] });
    expect(split[0]?.split).toMatch(/boshqa-boshqa bazaga/);
    expect(common.conflictText(split[0] as Conflict)).not.toContain('TEST-ONLY');
    const same = common.envConflicts(texts({ 'server/.env': `DATABASE_URL=${DB}\n`, 'bot/.env': `DATABASE_URL=${DB.replace('localhost', '127.0.0.1')}\n` }), dir);
    expect(same).toEqual([]);
  });

  it('a value nobody reads is named with the file it is in', () => {
    // PORT is the website's: its own file wins, the bots do not read it — the root .env value is dead.
    const [c] = common.envConflicts(texts({ '.env': 'PORT=5000\n', 'server/.env': 'PORT=4000\n' }), dir);
    expect(c).toMatchObject({ key: 'PORT', site: 'server/.env', bot: null, unused: ['.env'], split: null });
    expect(common.conflictText(c as Conflict)).toBe('PORT: .env va server/.env da har xil qiymat — sayt server/.env dagisini ishlatadi; .env dagisi ishlatilmaydi');
    // A key both read, set for the website only: the bots take the root .env one.
    const [k] = common.envConflicts(texts({ '.env': `ANTHROPIC_API_KEY=${OLD_KEY}\n`, 'server/.env': `ANTHROPIC_API_KEY=${NEW_KEY}\n` }), dir);
    expect(k).toMatchObject({ site: 'server/.env', bot: '.env', unused: [], split: null });
  });

  it('names no program reads are reported, other accepted names are not', () => {
    const found = common.unknownEnvKeys(['ANTHROPIC_API_KEY', 'PORT'], texts({ 'server/.env': 'ANTROPIC_API_KEY=x\nCLAUDE_API_KEY=y\nPORT=1\n', 'bot/.env': 'BOT_TOKEN=z\n' }));
    expect(found).toEqual({ 'server/.env': ['ANTROPIC_API_KEY'] });
  });
});
