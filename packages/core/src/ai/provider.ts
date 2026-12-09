/**
 * The AI assistant's entry point for the API server: the providers that have a key (Claude, ChatGPT,
 * Gemini, Groq) in the order the admin panel chose, with automatic fallback when one fails before it
 * starts answering. Keys stay on the server — browsers, the app and the bot only see answers.
 * Tests swap in a clearly labelled test provider through `setAiProviderForTests`.
 */
import { aiConfiguredProviders, aiKey, env } from '../config.js';
import { AI_KEY_PAGE, type AiProviderName } from '../lib/env-files.js';
import { AnthropicProvider } from './anthropic.js';
import { AiProviderError, worthFallback } from './errors.js';
import { GeminiProvider } from './gemini.js';
import { GroqProvider } from './groq.js';
import { OpenAiProvider } from './openai.js';
import type { AiProvider, AiStreamEvent, AiStreamRequest } from './types.js';

export { AiProviderError, type AiErrorCode, type AiFailureKind } from './errors.js';
export type { AiChatMessage, AiProvider, AiStreamEvent, AiStreamRequest } from './types.js';

/** Who asked and from where — for the usage log (never the text). */
export type AiRequestMeta = NonNullable<AiStreamRequest['meta']>;

/** One attempt with one provider, reported to the monitor (services/ai-monitor.ts). */
export type AiAttempt = {
  provider: AiProviderName;
  model: string;
  meta: AiRequestMeta;
  ok: boolean;
  error?: AiProviderError;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs: number;
  fallback: boolean;
};

export type AiChainEntry = { name: AiProviderName; model: string };

/** The monitor tells the router the chain (admin panel order) and records every attempt. */
type RouterHooks = {
  chain: () => Promise<AiChainEntry[]>;
  record: (attempt: AiAttempt) => Promise<void>;
};

let hooks: RouterHooks | null = null;
/** Installed by services/ai-monitor.ts (database-backed order and logging). */
export function setAiRouterHooks(h: RouterHooks | null): void {
  hooks = h;
}

let testOverride: AiProvider | null | undefined;

/** Tests only: install a fake provider (or `null` to simulate "not configured"). */
export function setAiProviderForTests(provider: AiProvider | null | undefined): void {
  testOverride = provider;
}

export function aiEnabled(): boolean {
  if (testOverride !== undefined) return testOverride !== null;
  return env.AI_ENABLED !== 'off' && aiConfiguredProviders().length > 0;
}

/** The model a provider uses unless the admin panel sets another one. */
export function defaultModel(name: AiProviderName): string {
  return { anthropic: env.ANTHROPIC_MODEL, openai: env.OPENAI_MODEL, gemini: env.GEMINI_MODEL, groq: env.GROQ_MODEL }[name];
}

const built = new Map<string, AiProvider>();

/** A provider client for one model (cached), or null when its key is not set. */
export function providerFor(name: AiProviderName, model = defaultModel(name)): AiProvider | null {
  const key = aiKey(name);
  if (!key) return null;
  const id = `${name}:${model}`;
  let p = built.get(id);
  if (!p) {
    const timeoutMs = env.AI_TIMEOUT_MS;
    const spare = env.GEMINI_FALLBACK_MODEL && env.GEMINI_FALLBACK_MODEL !== 'off' ? env.GEMINI_FALLBACK_MODEL : null;
    p =
      name === 'anthropic'
        ? new AnthropicProvider(key, model, { baseUrl: env.ANTHROPIC_BASE_URL, timeoutMs })
        : name === 'openai'
          ? new OpenAiProvider(key, model, { baseUrl: env.OPENAI_BASE_URL, reasoningEffort: env.OPENAI_REASONING_EFFORT, timeoutMs })
          : name === 'gemini'
            ? new GeminiProvider(key, model, { baseUrl: env.GEMINI_BASE_URL, timeoutMs, freeFallbackModel: spare })
            : new GroqProvider(key, model, { baseUrl: env.GROQ_BASE_URL, timeoutMs });
    built.set(id, p);
  }
  return p;
}

/** Without the monitor (scripts): every configured provider with its default model. */
const defaultChain = async (): Promise<AiChainEntry[]> => aiConfiguredProviders().map((name) => ({ name, model: defaultModel(name) }));

/**
 * Tries the chain in order. A provider that fails before sending any text hands over to the next
 * one; once text has reached the user the answer cannot switch providers, so the error is final.
 */
class FallbackRouter implements AiProvider {
  constructor(
    readonly name = 'router',
    /** Only these providers of the chain (null: all of them). */
    private readonly only: ((name: AiProviderName) => boolean) | null = null,
  ) {}

  async *stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent> {
    const chain = (await (hooks?.chain ?? defaultChain)()).filter((e) => !this.only || this.only(e.name));
    if (chain.length === 0) throw new AiProviderError('misconfigured', 'AI yordamchi hali yoqilmagan.', undefined, 'auth', 'kalit yoki yoqilgan provayder yo‘q');
    const meta: AiRequestMeta = request.meta ?? { channel: 'web' };
    let last: AiProviderError | null = null;
    for (const [i, entry] of chain.entries()) {
      const provider = providerFor(entry.name, entry.model);
      if (!provider) continue;
      const started = Date.now();
      let sent = false;
      try {
        for await (const ev of provider.stream(request)) {
          if (ev.type === 'text') {
            sent = true;
            yield ev;
          } else {
            // The model that really answered (Gemini may have moved the question to its spare free model).
            const model = ev.model ?? entry.model;
            await hooks
              ?.record({ provider: entry.name, model, meta, ok: true, inputTokens: ev.inputTokens, outputTokens: ev.outputTokens, latencyMs: Date.now() - started, fallback: i > 0 })
              .catch(() => undefined);
            yield { ...ev, provider: entry.name, model };
          }
        }
        return;
      } catch (err) {
        if (request.signal.aborted) throw err;
        const e = err instanceof AiProviderError ? err : AiProviderError.of('unknown', undefined, err instanceof Error ? err.message : String(err));
        await hooks?.record({ provider: entry.name, model: entry.model, meta, ok: false, error: e, latencyMs: Date.now() - started, fallback: i > 0 }).catch(() => undefined);
        last = e;
        if (sent || !worthFallback(e)) throw e;
      }
    }
    throw last ?? new AiProviderError('misconfigured', 'AI yordamchi hali yoqilmagan.', undefined, 'auth');
  }
}

const router = new FallbackRouter();
/** A provider with a free tier (Gemini, Groq): never bills a key. */
const isFree = (name: AiProviderName) => AI_KEY_PAGE[name].free !== null;
const freeRouter = new FallbackRouter('free-router', isFree);

/**
 * The same chain, but only its free providers — for the platform owner's assistant, which must never spend
 * money on its own (a paid Claude or ChatGPT key in the chain is skipped). Null when no free one is set up.
 */
export async function getFreeAiProvider(): Promise<AiProvider | null> {
  if (testOverride !== undefined) return testOverride;
  if (!aiEnabled()) return null;
  return (await aiChain()).some((e) => isFree(e.name)) ? freeRouter : null;
}

/** The provider order the admin panel set (or the default one), for other AI work such as import reading. */
export const aiChain = (): Promise<AiChainEntry[]> => (hooks?.chain ?? defaultChain)();
/** Reports one attempt to the monitor (token use, errors, fallbacks). */
export async function recordAiAttempt(attempt: AiAttempt): Promise<void> {
  await hooks?.record(attempt).catch(() => undefined);
}

export async function getAiProvider(): Promise<AiProvider | null> {
  if (testOverride !== undefined) return testOverride;
  if (!aiEnabled()) return null;
  return router;
}
