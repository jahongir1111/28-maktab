/**
 * Bringing settings from another copy of the .env files into a project WITHOUT replacing its files
 * (npm run env:yangila — the command line is scripts/env-merge.mjs). Plain Node.js, no dependencies.
 *
 *   - every KEY=value that has a value is written into the same file of the project, in place (a
 *     commented example «# KEY=» is filled in under its explanation); everything else stays as it is;
 *   - an empty value never erases an existing one; values copied from the documentation (the sample
 *     database address USER:PASSWORD, «123456789:AA…») are not brought in;
 *   - a sample database address left in a file is commented out (it stops ./sayt.sh and npm run start);
 *   - a missing file is created only when it gives a program something it does not already get;
 *   - before anything changes, the current files are copied to data/env-backups/<time>/;
 *   - a file is written only when it reads back exactly as intended (new values, everything else untouched).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { BOT_ONLY_VARS, ENV_FILES, envConflicts, quoteEnv, readEnvTexts, SITE_ONLY_VARS, setLine, spansLines, writeAtomically } from './common.mjs';

export class MergeError extends Error {}

const filled = (value) => typeof value === 'string' && value.trim() !== '';
/** A value copied from the documentation rather than a real one. */
export const isSample = (key, value) => value.includes('…') || (key === 'DATABASE_URL' && value.includes('//USER:PASSWORD@'));

/**
 * `sourceText`'s settings brought into `targetText` (both with LF line endings). Returns the new text
 * and the names per outcome: added (missing or empty before), updated, unchanged, kept (empty in the
 * source — the value here stays), sample (not brought in); `commentedSample` when a sample database
 * address was commented out. Throws MergeError when the result would not read back exactly as intended.
 */
export function mergeEnvText(targetText, sourceText) {
  const source = parseEnv(sourceText);
  const before = parseEnv(targetText);
  let text = targetText;
  const result = { added: [], updated: [], unchanged: [], kept: [], sample: [], commentedSample: false };
  for (const [key, value] of Object.entries(source)) {
    if (!filled(value)) {
      if (filled(before[key])) result.kept.push(key);
      continue;
    }
    if (isSample(key, value)) {
      result.sample.push(key);
      continue;
    }
    if (before[key] === value) {
      result.unchanged.push(key);
      continue;
    }
    // A quoted value continued on the next lines: replacing its first line would leave the rest behind.
    if (spansLines(targetText, key)) throw new MergeError(`${key}: bu yerda bir necha qatorli qiymat — uni qo‘lda o‘zgartiring (hech narsa yozilmadi)`);
    const written = quoteEnv(value);
    if (written === null) throw new MergeError(`${key}: qiymatda ' \` va " birga bor — uni .env ga o‘zgarishsiz yozib bo‘lmaydi, qo‘lda yozing`);
    text = setLine(text, key, written);
    (filled(before[key]) ? result.updated : result.added).push(key);
  }
  const sampleLine = /^[ \t]*(?:export[ \t]+)?DATABASE_URL[ \t]*=.*\/\/USER:PASSWORD@.*$/gm;
  if (sampleLine.test(text)) {
    text = text.replace(sampleLine, (line) => `# ${line.trimStart()}`);
    result.commentedSample = true;
  }

  // Everything reads back as intended: the new values exactly, every other setting untouched.
  const after = parseEnv(text);
  const changed = new Set([...result.added, ...result.updated]);
  for (const key of changed) if (after[key] !== source[key]) throw new MergeError(`${key}: yozilgandan keyin boshqacha o‘qiladi — hech narsa yozilmadi`);
  for (const [key, value] of Object.entries(before)) {
    if (changed.has(key) || (key === 'DATABASE_URL' && result.commentedSample)) continue;
    if (after[key] !== value) throw new MergeError(`${key}: boshqa sozlamani yozish uni o‘zgartirib yuborardi (bir necha qatorli qiymat?) — hech narsa yozilmadi`);
  }
  for (const key of Object.keys(after)) if (!(key in before) && !changed.has(key)) throw new MergeError(`${key}: kutilmagan yangi qator paydo bo‘lardi — hech narsa yozilmadi`);
  return { text, ...result };
}

/** The folder with the files to bring in: `dir` itself or the one folder an archive was unpacked into. null: none. */
export function sourceRoot(dir) {
  if (!statSync(dir).isDirectory()) throw new MergeError('fayl emas, papka yozing (ichida .env, server/.env, bot/.env)');
  const has = (d) => ENV_FILES.some((rel) => existsSync(join(d, rel)) || existsSync(join(d, `${rel}.txt`)));
  if (has(dir)) return dir;
  const inside = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && has(join(dir, e.name)));
  return inside.length === 1 ? join(dir, inside[0].name) : null;
}

/** Raw file → { text (LF, no byte-order mark), crlf }. */
function readRaw(file) {
  const raw = readFileSync(file, 'utf8');
  return { text: raw.replace(/^﻿/, '').replace(/\r\n/g, '\n'), crlf: raw.includes('\r\n') };
}

/** The value a program gets from `texts` (its own file first, then the root .env). */
function effective(texts, own, key) {
  for (const rel of [own, '.env']) {
    const v = typeof texts[rel] === 'string' ? parseEnv(texts[rel])[key] : undefined;
    if (filled(v)) return v;
  }
  return undefined;
}

/**
 * The whole change, planned (nothing is written): what happens to each file of `project` when the
 * files in `from` are brought in, the texts before and after, the differences left between the files
 * (`conflicts`) and those the change would newly create between the website and the bots (`newSplits`).
 */
export function planMerge(project, from) {
  const programs = { site: existsSync(join(project, 'server', 'package.json')), bot: existsSync(join(project, 'bot', 'package.json')) };
  const before = readEnvTexts(project);
  const after = { ...before };
  const plan = [];
  // The programs' own files first: whether the root .env is still needed depends on them.
  for (const rel of ['server/.env', 'bot/.env', '.env']) {
    const file = [join(from, rel), join(from, `${rel}.txt`)].find((f) => existsSync(f));
    if (!file) continue;
    const program = rel === 'server/.env' ? 'site' : rel === 'bot/.env' ? 'bot' : null;
    if (program && !programs[program]) {
      plan.push({ rel, action: 'no-program', program });
      continue;
    }
    const source = readRaw(file).text;
    if (before[rel] !== null) {
      const merged = mergeEnvText(before[rel], source);
      after[rel] = merged.text;
      plan.push({ rel, action: merged.text === before[rel] ? 'same' : 'update', ...merged });
      continue;
    }
    // Missing in the project: a copy of the source (sample database address commented out), but only
    // when a program would get from it a value it does not already get from the other files.
    const created = mergeEnvText(source, '');
    const values = Object.entries(parseEnv(created.text)).filter(([key, value]) => filled(value) && !isSample(key, value));
    const readers = (key) =>
      program ? [rel] : [programs.site && !BOT_ONLY_VARS.includes(key) ? 'server/.env' : null, programs.bot && !SITE_ONLY_VARS.includes(key) ? 'bot/.env' : null].filter(Boolean);
    const needed = values.some(([key, value]) => readers(key).some((own) => effective(after, own, key) !== value));
    if (!needed) {
      plan.push({ rel, action: 'not-needed', count: values.length });
      continue;
    }
    after[rel] = created.text;
    plan.push({ rel, action: 'create', count: values.length, commentedSample: created.commentedSample });
  }
  const conflicts = envConflicts(after, project);
  const splitBefore = new Set(
    envConflicts(before, project)
      .filter((c) => c.split)
      .map((c) => c.key),
  );
  return { plan, before, after, conflicts, newSplits: conflicts.filter((c) => c.split && !splitBefore.has(c.key)) };
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};

/**
 * Writes a planned change: first a copy of every file that changes (data/env-backups/<time>/, readable by
 * the owner only), then each file in one step, keeping its Windows line endings. Returns the backup folder.
 */
export function applyPlan(project, planned) {
  const changing = planned.plan.filter((p) => p.action === 'update' || p.action === 'create');
  if (changing.length === 0) return null;
  let backup = null;
  for (const p of changing) {
    if (p.action !== 'update') continue;
    backup ??= join(project, 'data', 'env-backups', stamp());
    const dest = join(backup, p.rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(join(project, p.rel)), { mode: 0o600 });
  }
  for (const p of changing) {
    const file = join(project, p.rel);
    const crlf = p.action === 'update' && readRaw(file).crlf;
    const text = planned.after[p.rel];
    writeAtomically(file, crlf ? text.replace(/\n/g, '\r\n') : text);
  }
  return backup;
}
