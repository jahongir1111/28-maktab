/**
 * npm run tekshir:pdf -- <hujjat.pdf | rasm.jpg> [--tur oquvchilar|oqituvchilar|ota-onalar|jadval|mavzular]
 *
 * The REAL-API check of PDF/photo imports, on your own computer: reads one document with EACH AI service
 * that has a key and reads documents (Claude, ChatGPT, Gemini; Groq reads none) — one by one, with exactly the prompt, JSON schema and
 * models the import uses — and prints what each one read. So you see whether every service in the
 * fallback chain really works before relying on it. Nothing is saved anywhere (no database needed);
 * keys come from the same .env files as `npm run tekshir` and are never printed. Each reading costs
 * that service's tokens (one page — usually a few cents).
 */
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { anthropicExtract } from '../packages/core/src/ai/anthropic-extract.js';
import { AiProviderError, adminMessage } from '../packages/core/src/ai/errors.js';
import type { ExtractInput, ExtractResult } from '../packages/core/src/ai/extract-format.js';
import { geminiExtract, openaiExtract } from '../packages/core/src/ai/extract-providers.js';
import { TEMPLATE_COLUMNS } from '../packages/core/src/import/specs.js';
import { AI_DEFAULT_MODEL, AI_DOCUMENT_READERS, AI_KEY_VAR, AI_PROVIDER_LABEL, AI_PROVIDERS, type AiProviderName, applyEnvAliases, redactSecrets } from '../packages/core/src/lib/env-files.js';
import { collectSecrets, programEnv } from './lib/common.mjs';

const COLOR = !process.env.NO_COLOR && Boolean(process.stdout.isTTY || process.env.MSYSTEM || process.env.FORCE_COLOR);
const paint = (code: number, text: string) => (COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const out = (line = '') => console.log(line);

const KINDS = { oquvchilar: 'students', oqituvchilar: 'teachers', 'ota-onalar': 'parents', jadval: 'timetable', mavzular: 'topics' } as const;
type KindWord = keyof typeof KINDS;
const MAX_BYTES = 10 * 1024 * 1024;

function usage(problem?: string): never {
  if (problem) out(`${paint(31, '✗')} ${problem}\n`);
  out('Foydalanish: npm run tekshir:pdf -- <hujjat.pdf | rasm.jpg> [--tur oquvchilar|oqituvchilar|ota-onalar|jadval|mavzular]');
  out('Masalan:     npm run tekshir:pdf -- ~/Desktop/7-A-royxat.pdf');
  process.exit(problem ? 2 : 0);
}

/** The type from the file's first bytes, not its name. */
function mimeOf(data: Buffer): ExtractInput['file']['mime'] | null {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** The settings the website would use: its .env files, then this shell's variables (they win, as on the server). */
function settings(): Record<string, string> {
  const secrets = collectSecrets() as { aiEnv: Record<string, string> };
  const env: Record<string, string> = { ...(programEnv('server') as { values: Record<string, string> }).values, ...secrets.aiEnv };
  for (const [k, v] of Object.entries(process.env)) if (v && /(_API_KEY|_MODEL|_BASE_URL)$/.test(k) && !/TOKEN/.test(k)) env[k] = v;
  applyEnvAliases(env);
  return env;
}

function modelFor(name: AiProviderName, env: Record<string, string>): string {
  if (name === 'anthropic') return env.AI_EXTRACT_MODEL || 'claude-sonnet-5-5';
  if (name === 'openai') return env.OPENAI_EXTRACT_MODEL || env.OPENAI_MODEL || AI_DEFAULT_MODEL.openai;
  return env.GEMINI_EXTRACT_MODEL || env.GEMINI_MODEL || AI_DEFAULT_MODEL.gemini;
}

async function readWith(name: AiProviderName, env: Record<string, string>, input: ExtractInput): Promise<ExtractResult> {
  const apiKey = env[AI_KEY_VAR[name]]!;
  const model = modelFor(name, env);
  const baseUrl = { anthropic: env.ANTHROPIC_BASE_URL, openai: env.OPENAI_BASE_URL, gemini: env.GEMINI_BASE_URL, groq: env.GROQ_BASE_URL }[name] || undefined;
  if (name === 'anthropic') return anthropicExtract(apiKey, model, input, baseUrl);
  const call = { apiKey, model, baseUrl, timeoutMs: 5 * 60_000 };
  return name === 'openai' ? openaiExtract(call, input) : geminiExtract(call, input);
}

function table(rows: Record<string, string>[], columns: { key: string; title: string }[]) {
  const used = columns.filter((c) => rows.some((r) => r[c.key]));
  const shown = rows.slice(0, 8);
  for (const [i, r] of shown.entries()) out(`      ${String(i + 1).padStart(2)}. ${used.map((c) => `${c.title}: ${r[c.key] || '—'}`).join(' · ')}`);
  if (rows.length > shown.length) out(`      … yana ${rows.length - shown.length} qator`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) usage();
  const kindAt = args.indexOf('--tur');
  const kindWord = (kindAt >= 0 ? args[kindAt + 1] : 'oquvchilar') as KindWord;
  if (!(kindWord in KINDS)) usage(`--tur: ${Object.keys(KINDS).join(', ')} dan biri bo‘lsin`);
  const path = args.find((a, i) => !a.startsWith('--') && (kindAt < 0 || i !== kindAt + 1));
  if (!path) usage('Hujjat ko‘rsatilmagan');
  const file = resolve(path);
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    usage(`Fayl topilmadi: ${file}`);
  }
  if (size > MAX_BYTES) usage(`Fayl ${Math.round(size / 1024 / 1024)} MB — import 10 MB gacha qabul qiladi`);
  const data = readFileSync(file);
  const mime = mimeOf(data);
  if (!mime) usage('Bu PDF yoki rasm (JPG, PNG, WEBP) emas — fayl mazmunidan tekshirildi');

  const kind = KINDS[kindWord];
  const columns = TEMPLATE_COLUMNS[kind].map((c) => ({ key: c.key, title: c.title, hint: c.hint }));
  const env = settings();
  out(paint(1, '\n28-Global maktab — PDF/rasm importini haqiqiy AI bilan tekshirish'));
  out(`   Fayl: ${file} (${mime}, ${(size / 1024).toFixed(0)} KB) · tur: ${kindWord}`);
  out('   Har bir kalitli xizmat hujjatni alohida o‘qiydi; bazaga hech narsa yozilmaydi.\n');

  let tried = 0;
  let failed = 0;
  for (const name of AI_PROVIDERS) {
    const label = AI_PROVIDER_LABEL[name];
    if (!AI_DOCUMENT_READERS.includes(name)) {
      if (env[AI_KEY_VAR[name]]) out(`   — ${label}: hujjat o‘qimaydi (faqat savollarga javob beradi) — importda ishlatilmaydi`);
      continue;
    }
    if (!env[AI_KEY_VAR[name]]) {
      out(`   — ${label}: kalit yo‘q (${AI_KEY_VAR[name]}) — zaxirada ishlatilmaydi`);
      continue;
    }
    tried++;
    const started = Date.now();
    try {
      const res = await readWith(name, env, { kind, columns, file: { mime, data }, signal: AbortSignal.timeout(5 * 60_000) });
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const tokens = res.inputTokens !== null ? ` · ${res.inputTokens} + ${res.outputTokens ?? 0} token` : '';
      out(`   ${paint(32, '✓')} ${label} — ${res.model}: ${res.rows.length} qator, ${secs} s${tokens}`);
      table(res.rows, columns);
      if (res.notes) out(`      AI izohi: ${res.notes}`);
      if (res.rows.length === 0) out('      ! Qator topilmadi — hujjatda jadval bormi, turi to‘g‘rimi (--tur)?');
    } catch (err) {
      failed++;
      const e = err instanceof AiProviderError ? err : null;
      const why = e ? (e.kind === 'unknown' || e.kind === 'empty' ? e.message : adminMessage(e)) : err instanceof Error ? err.message : String(err);
      out(`   ${paint(31, '✗')} ${label} — ${modelFor(name, env)}: ${why}`);
      if (e?.detail)
        out(
          `      Provayder javobi: ${redactSecrets(
            e.detail,
            AI_PROVIDERS.map((p) => env[AI_KEY_VAR[p]]),
          )}`,
        );
    }
  }
  out('');
  if (tried === 0) {
    out(`${paint(31, '✗')} Hujjat o‘qiydigan AI kaliti topilmadi — Gemini (bepul: aistudio.google.com/apikey), Claude yoki ChatGPT kalitini kiriting: ./kalit.sh`);
    process.exit(1);
  }
  out(
    failed === 0
      ? `${paint(32, '✓')} Kalitli ${tried} ta xizmatning hammasi hujjatni o‘qidi. Natijani asl hujjat bilan solishtiring — saytda ham AI o‘qigan qatorlar faqat shu tasdiq bilan saqlanadi.`
      : `${paint(31, '✗')} ${failed} ta xizmat o‘qiy olmadi (sababi yuqorida). Sayt ishlaydigan keyingisiga o‘tadi; hammasi ishlamasa — import aniq xato beradi.`,
  );
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(paint(31, '✗'), err instanceof Error ? err.message : err);
  process.exit(1);
});
