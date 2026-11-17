/**
 * Reading tables from PDF files and photos (e.g. a printed timetable) with AI: Claude first, then
 * ChatGPT or Gemini when Claude cannot answer (the providers' order is the one set in the admin
 * panel, keys stay on the server). The model only transcribes what it sees into the import
 * columns; every row then goes through the same validation and the administrator's confirmation as
 * an Excel/CSV import — AI-read data is never saved without that confirmation.
 */
import { aiConfiguredProviders, aiKey, env } from '../config.js';
import { AiProviderError, adminMessage, worthFallback } from './errors.js';
import type { ExtractInput, ExtractResult } from './extract-format.js';
import { aiChain, recordAiAttempt } from './provider.js';
import { AI_PROVIDER_SHORT, type AiProviderName, AI_DOCUMENT_READERS } from '../lib/env-files.js';

export { type ExtractColumn, type ExtractInput, type ExtractResult, extractionPrompt, extractionSchema, rowsFromJson } from './extract-format.js';

export type TableExtractor = (input: ExtractInput) => Promise<ExtractResult>;

let override: TableExtractor | null | undefined;

/** Tests only: install a fake extractor (or `null` to simulate "not configured"). */
export function setTableExtractorForTests(fn: TableExtractor | null | undefined): void {
  override = fn;
}

/** Providers that can read a PDF or a photo (Groq's free models read text only). */
export const DOCUMENT_READERS = AI_DOCUMENT_READERS;

export function extractionAvailable(): boolean {
  if (override !== undefined) return override !== null;
  return env.AI_ENABLED !== 'off' && aiConfiguredProviders().some((p) => DOCUMENT_READERS.includes(p));
}

/** One provider's reader with its key, model and address. */
export type ExtractEntry = { name: AiProviderName; model: string; apiKey: string; baseUrl?: string };

async function readWith(entry: ExtractEntry, input: ExtractInput): Promise<ExtractResult> {
  if (entry.name === 'anthropic') {
    const { anthropicExtract } = await import('./anthropic-extract.js');
    return anthropicExtract(entry.apiKey, entry.model, input, entry.baseUrl);
  }
  const { openaiExtract, geminiExtract } = await import('./extract-providers.js');
  const spare = env.GEMINI_FALLBACK_MODEL && env.GEMINI_FALLBACK_MODEL !== 'off' ? env.GEMINI_FALLBACK_MODEL : null;
  const call = { apiKey: entry.apiKey, model: entry.model, baseUrl: entry.baseUrl, timeoutMs: 10 * 60_000, spareModel: entry.name === 'gemini' ? spare : null };
  return entry.name === 'openai' ? openaiExtract(call, input) : geminiExtract(call, input);
}

/**
 * Tries the readers in order: a provider that fails (no answer, overloaded, wrong key, timeout…)
 * hands the file to the next one. When all fail, the error says what happened with each.
 */
export async function extractWithFallback(entries: ExtractEntry[], input: ExtractInput): Promise<ExtractResult> {
  if (entries.length === 0) throw new AiProviderError('misconfigured', 'PDF va rasmni o‘qish uchun AI sozlanmagan (serverda Claude, ChatGPT yoki Gemini kaliti yo‘q).');
  const failed: { provider: AiProviderName; message: string }[] = [];
  let last: AiProviderError | null = null;
  for (const [i, entry] of entries.entries()) {
    const started = Date.now();
    const meta = { channel: 'import' as const, userId: input.userId ?? null };
    try {
      const res = await readWith(entry, input);
      await recordAiAttempt({
        provider: entry.name,
        // The model that really read it (Gemini's spare free model, when the chosen one's limit was used up).
        model: res.model || entry.model,
        meta,
        ok: true,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        latencyMs: Date.now() - started,
        fallback: i > 0,
      });
      return { ...res, provider: entry.name, failed };
    } catch (err) {
      if (input.signal?.aborted) throw err;
      const e = err instanceof AiProviderError ? err : AiProviderError.of('unknown', undefined, err instanceof Error ? err.message : String(err));
      await recordAiAttempt({ provider: entry.name, model: entry.model, meta, ok: false, error: e, latencyMs: Date.now() - started, fallback: i > 0 });
      failed.push({ provider: entry.name, message: adminMessage(e) });
      last = e;
      if (!worthFallback(e)) break;
    }
  }
  if (failed.length > 1) {
    throw new AiProviderError(
      last?.code ?? 'unavailable',
      `Hujjatni hech bir AI o‘qiy olmadi: ${failed.map((f) => `${AI_PROVIDER_SHORT[f.provider]} — ${f.message}`).join('; ')}`,
      last?.status,
      last?.kind,
    );
  }
  throw last ?? new AiProviderError('misconfigured', 'AI sozlanmagan.');
}

/** Readers in the admin panel's provider order: Claude with its document model, the others with theirs. */
export async function extractionChain(): Promise<ExtractEntry[]> {
  const order = await aiChain();
  const seen = new Set<AiProviderName>();
  const out: ExtractEntry[] = [];
  for (const { name, model } of order) {
    const apiKey = aiKey(name);
    if (!apiKey || seen.has(name) || !DOCUMENT_READERS.includes(name)) continue;
    seen.add(name);
    const m = name === 'anthropic' ? env.AI_EXTRACT_MODEL : name === 'openai' ? (env.OPENAI_EXTRACT_MODEL ?? model) : (env.GEMINI_EXTRACT_MODEL ?? model);
    const baseUrl = { anthropic: env.ANTHROPIC_BASE_URL, openai: env.OPENAI_BASE_URL, gemini: env.GEMINI_BASE_URL, groq: env.GROQ_BASE_URL }[name];
    out.push({ name, model: m, apiKey, baseUrl });
  }
  return out;
}

export async function extractTable(input: ExtractInput): Promise<ExtractResult> {
  if (override !== undefined) {
    if (!override) throw new AiProviderError('misconfigured', 'AI sozlanmagan.');
    return override(input);
  }
  if (!extractionAvailable()) throw new AiProviderError('misconfigured', 'PDF va rasmni o‘qish uchun AI sozlanmagan (serverda Claude, ChatGPT yoki Gemini kaliti yo‘q; Groq hujjat o‘qimaydi).');
  return extractWithFallback(await extractionChain(), input);
}
