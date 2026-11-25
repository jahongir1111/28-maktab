/**
 * AI keys entered in the admin panel (docs/AI.md «Kalitlar»). The key is sealed with the server's own key
 * (lib/secret-box.ts: AES-256-GCM, SECRETS_KEY or the key file — outside the database) before it is stored;
 * the database, a backup or a ZIP alone does not give it. It is decrypted only into this process's memory
 * (config.ts `setPanelAiKey`) and is never returned to any page, log, audit record or report — only its last
 * four characters. A key in the server's .env keeps working when the panel has none.
 */
import { eq } from 'drizzle-orm';
import { aiKeySource, setPanelAiKey } from '../config.js';
import { db } from '../db/index.js';
import { aiKeys } from '../db/schema.js';
import { AI_PROVIDER_LABEL, AI_PROVIDERS, type AiProviderName } from '../lib/env-files.js';
import { badRequest } from '../lib/errors.js';
import { open, seal, secretHint } from '../lib/secret-box.js';
import { audit } from './audit.js';

const purpose = (provider: AiProviderName) => `ai-key:${provider}`;

/** The shape each provider's keys have — a pasted wrong thing (a name, a sentence, a password) is refused. */
const SHAPE: Record<AiProviderName, RegExp> = {
  anthropic: /^sk-ant-[A-Za-z0-9_-]{20,250}$/,
  openai: /^sk-[A-Za-z0-9_-]{20,250}$/,
  gemini: /^(AIza[A-Za-z0-9_-]{30,60}|AQ\.[A-Za-z0-9_.-]{20,250})$/,
  groq: /^gsk_[A-Za-z0-9]{20,250}$/,
};
const EXAMPLE: Record<AiProviderName, string> = { anthropic: 'sk-ant-…', openai: 'sk-…', gemini: 'AIza… yoki AQ.…', groq: 'gsk_…' };

export function checkKeyShape(provider: AiProviderName, key: string): string {
  const k = key.trim();
  if (!SHAPE[provider].test(k)) throw badRequest(`Bu ${AI_PROVIDER_LABEL[provider]} kalitiga o‘xshamaydi (${EXAMPLE[provider]} ko‘rinishida bo‘ladi). Kalitni to‘liq nusxalang.`, 'bad_key_shape');
  return k;
}

let loadedAt = 0;
let warned = false;

/** Reads the panel's keys into memory (each process: the website and the bots). A key that cannot be opened is skipped. */
export async function loadAiKeys(): Promise<void> {
  // ai_keys is the platform's table (no school): readable from any context.
  const rows = await db.select().from(aiKeys);
  const seen = new Set<string>();
  for (const r of rows) {
    if (!(AI_PROVIDERS as readonly string[]).includes(r.provider)) continue;
    const plain = open(r.sealed, purpose(r.provider as AiProviderName));
    if (plain) {
      setPanelAiKey(r.provider as AiProviderName, plain);
      seen.add(r.provider);
    } else if (!warned) {
      // A different SECRETS_KEY (e.g. a restored backup on a new server): the key must be entered again.
      warned = true;
      console.warn(`[ai] panelda kiritilgan ${r.provider} kaliti ochilmadi (SECRETS_KEY boshqa) — uni paneldan qayta kiriting`);
    }
  }
  for (const p of AI_PROVIDERS) if (!seen.has(p)) setPanelAiKey(p, null);
  loadedAt = Date.now();
}

/** Keeps every process up to date with the panel (a key changed in the website reaches the bots within a minute). */
export function startAiKeySync(intervalMs = 60_000): () => void {
  const run = () => loadAiKeys().catch((e) => console.warn('[ai] kalitlar o‘qilmadi:', e instanceof Error ? e.message.slice(0, 120) : 'xato'));
  void run();
  const t = setInterval(run, intervalMs);
  t.unref?.();
  return () => clearInterval(t);
}
export const aiKeysLoadedAt = () => loadedAt;

/** Saves (sealed) and starts using the key at once. Returns only its hint. */
export async function savePanelKey(adminId: string, provider: AiProviderName, key: string): Promise<{ hint: string }> {
  const k = checkKeyShape(provider, key);
  const sealed = seal(k, purpose(provider));
  const hint = secretHint(k);
  await db.transaction(async (tx) => {
    await tx
      .insert(aiKeys)
      .values({ provider, sealed, hint, updatedBy: adminId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: aiKeys.provider, set: { sealed, hint, updatedBy: adminId, updatedAt: new Date() } });
    await audit(tx, adminId, 'ai.key_set', 'ai_keys', provider, { provider, hint });
  });
  setPanelAiKey(provider, k);
  return { hint };
}

/** Removes the panel's key: the .env key (if any) is used again. */
export async function deletePanelKey(adminId: string, provider: AiProviderName): Promise<void> {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(aiKeys).where(eq(aiKeys.provider, provider)).returning({ provider: aiKeys.provider });
    if (gone.length) await audit(tx, adminId, 'ai.key_removed', 'ai_keys', provider, { provider });
  });
  setPanelAiKey(provider, null);
}

/** For the panel: where each key comes from and its hint — never a key. */
export async function panelKeyInfo(): Promise<Record<AiProviderName, { source: 'panel' | 'env' | null; hint: string | null; updatedAt: Date | null }>> {
  const rows = await db.select({ provider: aiKeys.provider, hint: aiKeys.hint, updatedAt: aiKeys.updatedAt }).from(aiKeys);
  const out = {} as Record<AiProviderName, { source: 'panel' | 'env' | null; hint: string | null; updatedAt: Date | null }>;
  for (const p of AI_PROVIDERS) {
    const row = rows.find((r) => r.provider === p);
    out[p] = { source: aiKeySource(p), hint: row?.hint ?? null, updatedAt: row?.updatedAt ?? null };
  }
  return out;
}
