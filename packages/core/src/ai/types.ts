/** What every AI provider implements (pure types, no settings). */
import type { AiProviderName } from '../lib/env-files.js';

export type AiChatMessage = { role: 'user' | 'assistant'; content: string };

export type AiStreamEvent =
  | { type: 'text'; text: string }
  | {
      type: 'done';
      inputTokens: number | null;
      outputTokens: number | null;
      stopReason: string | null;
      /** Which provider and model actually answered (filled by every provider). */
      provider?: AiProviderName | string;
      model?: string;
    };

export type AiStreamRequest = {
  system: string;
  messages: AiChatMessage[];
  maxTokens: number;
  signal: AbortSignal;
  /** Who asked and from where — only for the usage log (providers ignore it). */
  meta?: { userId?: string | null; channel: 'web' | 'mobile' | 'bot' | 'check' | 'import' };
};

export interface AiProvider {
  readonly name: string;
  /** Model id the provider sends (absent for test doubles). */
  readonly model?: string;
  stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent>;
}

/** Combines the caller's signal with a time limit; tells which one fired. */
export function withTimeout(signal: AbortSignal, ms: number): { signal: AbortSignal; timedOut: () => boolean } {
  const timer = AbortSignal.timeout(ms);
  return { signal: AbortSignal.any([signal, timer]), timedOut: () => timer.aborted && !signal.aborted };
}

/** Waits `ms`, or rejects as soon as `signal` aborts (a provider waiting out a short rate limit). */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const done = () => {
      signal.removeEventListener('abort', stop);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', stop, { once: true });
  });
}
