import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A key or token written into a .env.example is published with the code (ZIP, GitHub) and read by no
 * program. `npm run dev` and `npm run tekshir` (both print collectSecrets().notes) say so — by name,
 * never by value. Runs scripts/lib/common.mjs from a throwaway copy of the project layout.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
// TEST-ONLY values in the shape of real ones — they must never appear in what is printed.
const KEY = 'TEST-ONLY-anthropic-key-0000000000000000';
const TOKEN = '7000000001:AAF-TEST-ONLY-example0000000000000000';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function notesFor(files: Record<string, string>): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'm28-example-secrets-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
  // A copy per test: the module computes the project root from its own location.
  copyFileSync(join(ROOT, 'scripts/lib/common.mjs'), join(dir, 'scripts/lib/common.mjs'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  const common = (await import(pathToFileURL(join(dir, 'scripts/lib/common.mjs')).href)) as { collectSecrets: () => { notes: string[] } };
  return common.collectSecrets().notes;
}

describe('filled-in .env.example files', () => {
  it('are reported by file and setting name, never by value', async () => {
    const notes = await notesFor({
      '.env.example': 'PORT=4000\nTEMP_PASSWORD_DAYS=7\nAI_MAX_OUTPUT_TOKENS=1024\n',
      'server/.env.example': `ANTHROPIC_API_KEY=${KEY}\nOPENAI_API_KEY=\nESKIZ_PASSWORD=TEST-ONLY-eskiz\n`,
      'bot/.env.example': `TELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_MODE=polling\n`,
    });
    const server = notes.find((n) => n.startsWith('server/.env.example:'));
    const bot = notes.find((n) => n.startsWith('bot/.env.example:'));
    expect(server).toContain('ANTHROPIC_API_KEY, ESKIZ_PASSWORD yozilgan');
    expect(server).not.toContain('OPENAI_API_KEY'); // empty — as an example should be
    expect(bot).toContain('TELEGRAM_BOT_TOKEN yozilgan');
    // Numbers that merely end in a similar word are not secrets.
    expect(notes.some((n) => n.startsWith('.env.example:'))).toBe(false);
    const all = notes.join('\n');
    expect(all).not.toContain(KEY);
    expect(all).not.toContain(TOKEN);
    expect(all).not.toContain('TEST-ONLY-eskiz');
  });

  it('say nothing when the examples are empty, as shipped', async () => {
    const notes = await notesFor({
      '.env.example': 'PORT=4000\n',
      'server/.env.example': 'ANTHROPIC_API_KEY=\nGROQ_API_KEY=\n',
      'bot/.env.example': 'TELEGRAM_BOT_TOKEN=\n',
    });
    expect(notes.filter((n) => n.includes('.env.example'))).toEqual([]);
  });
});
