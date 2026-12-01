import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';

/**
 * The .env examples and the settings the programs really read must not drift apart: every setting
 * is documented, every documented name exists, and the examples never carry a secret or a sample
 * database address that would be used as a real one. Also keeps scripts/lib/common.mjs (which program
 * reads which setting — npm run tekshir, npm run env:yangila) in step with the programs.
 * In the separate website / bot packages only the parts they contain are checked.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const has = (path: string) => existsSync(join(ROOT, path));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** Top-level keys of `const <name> = z.object({ … })` (the config files are Biome-formatted, 2 spaces). */
function schemaKeys(file: string, name: string): string[] {
  const src = read(file);
  const start = src.indexOf(`const ${name} = z.object({`);
  const end = src.indexOf('\n});', start);
  if (start < 0 || end < 0) throw new Error(`${name} not found in ${file}`);
  return [...src.slice(start, end).matchAll(/^ {2}([A-Z][A-Z0-9_]*)\s*:/gm)].map((m) => m[1] as string);
}

/** Names an example documents — written («KEY=…») or as a commented example («# KEY=…»). */
const documented = (file: string) => (has(file) ? new Set([...read(file).matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1] as string)) : new Set<string>());

const SITE = has('server/src/config.ts');
const BOTS = has('bot/src/config.ts');
const CORE = schemaKeys('packages/core/src/config.ts', 'CoreEnv');
const SERVER = SITE ? schemaKeys('server/src/config.ts', 'ServerEnv') : [];
const BOT = BOTS ? schemaKeys('bot/src/config.ts', 'BotEnv') : [];
const EXAMPLES = ['.env.example', 'server/.env.example', 'bot/.env.example', 'deploy/production.env.example'].filter(has);

describe('.env examples', () => {
  it('document every setting the website, the API and the bots read', () => {
    expect(CORE.length).toBeGreaterThan(40); // the schema was found and read
    const root = documented('.env.example');
    if (SITE) {
      expect(SERVER).toContain('PORT');
      const site = documented('server/.env.example');
      expect([...CORE, ...SERVER].filter((k) => !root.has(k) && !site.has(k))).toEqual([]);
    }
    if (BOTS) {
      expect(BOT).toContain('TELEGRAM_BOT_TOKEN');
      const bot = documented('bot/.env.example');
      expect(BOT.filter((k) => !root.has(k) && !bot.has(k))).toEqual([]);
    }
  });

  it.runIf(SITE && BOTS)('name only real settings (no typos, nothing left over)', () => {
    // DOMAIN, LIVE_DOMAIN and POSTGRES_PASSWORD are read by docker-compose.yml itself, COMPOSE_PROFILES by docker compose.
    const known = new Set([...CORE, ...SERVER, ...BOT, 'DOMAIN', 'LIVE_DOMAIN', 'POSTGRES_PASSWORD', 'COMPOSE_PROFILES']);
    for (const file of EXAMPLES)
      expect(
        [...documented(file)].filter((k) => !known.has(k)),
        file,
      ).toEqual([]);
  });

  it('carry no secret and no sample database address that would be used', () => {
    const SECRET_SHAPES = [/^\d{5,15}:[A-Za-z0-9_-]{30,}$/, /^sk-[A-Za-z0-9_-]{20,}$/, /^AIza[0-9A-Za-z_-]{30,}$/, /^AQ\.[A-Za-z0-9_-]{20,}$/];
    for (const file of EXAMPLES) {
      const values = parseEnv(read(file));
      for (const [key, raw] of Object.entries(values)) {
        const value = raw ?? '';
        expect(
          SECRET_SHAPES.some((re) => re.test(value)),
          `${file}: ${key} looks like a real secret`,
        ).toBe(false);
        // Keys, tokens, passwords and secrets are written by the person, never shipped filled in.
        if (/(_KEY|_TOKEN|PASSWORD|SECRET)$/.test(key)) expect(value, `${file}: ${key}`).toBe('');
      }
      // The database address is a commented example: `npm run dev` needs none, the launchers write the real one.
      if (file !== 'deploy/production.env.example') expect(values.DATABASE_URL, `${file}: DATABASE_URL`).toBeUndefined();
    }
  });
});

describe.runIf(SITE && BOTS)('scripts/lib/common.mjs knows which program reads which setting', async () => {
  // A computed specifier: the helper is plain JavaScript without type declarations.
  const common = (await import(pathToFileURL(join(ROOT, 'scripts/lib/common.mjs')).href)) as {
    SITE_ONLY_VARS: string[];
    BOT_ONLY_VARS: string[];
    ENV_ALIASES: string[];
    MUST_MATCH_VARS: Record<string, string>;
    documentedEnvKeys: () => Set<string>;
  };
  const schema = new Set([...CORE, ...SERVER, ...BOT]);

  it('every website-only and bot-only setting is listed; none of the settings both read is', () => {
    expect(SERVER.filter((k) => !common.SITE_ONLY_VARS.includes(k))).toEqual([]);
    expect(BOT.filter((k) => !common.BOT_ONLY_VARS.includes(k))).toEqual([]);
    expect([...common.SITE_ONLY_VARS, ...common.BOT_ONLY_VARS].filter((k) => CORE.includes(k))).toEqual([]);
    // Anything else in the lists is another accepted name, not a setting of its own.
    expect([...common.SITE_ONLY_VARS, ...common.BOT_ONLY_VARS].filter((k) => !schema.has(k) && !common.ENV_ALIASES.includes(k))).toEqual([]);
  });

  it('the settings the website and the bots must share are settings both read', () => {
    expect(Object.keys(common.MUST_MATCH_VARS).filter((k) => !CORE.includes(k))).toEqual([]);
  });

  it('the names npm run tekshir accepts are exactly the documented ones', () => {
    const fromExamples = new Set([...documented('.env.example'), ...documented('server/.env.example'), ...documented('bot/.env.example')]);
    expect([...common.documentedEnvKeys()].sort()).toEqual([...fromExamples].sort());
    expect([...schema].filter((k) => !common.documentedEnvKeys().has(k))).toEqual([]);
  });
});
