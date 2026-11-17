import Anthropic from '@anthropic-ai/sdk';
import { AiProviderError } from './errors.js';
import type { AiProvider, AiStreamEvent, AiStreamRequest } from './types.js';

export type AnthropicOptions = { baseUrl?: string; timeoutMs?: number; maxRetries?: number };

/**
 * Claude API provider (Messages API, streaming).
 * - Only `text_delta` events are forwarded; thinking blocks are never shown to users.
 * - `effort: 'low'` keeps classroom answers fast; sampling parameters are left at their
 *   defaults (current models reject non-default temperature/top_p/top_k). A model that does not
 *   take `effort` is asked once more without it.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    options: AnthropicOptions = {},
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: options.maxRetries ?? 2, timeout: options.timeoutMs ?? 90_000, ...(options.baseUrl ? { baseURL: options.baseUrl } : {}) });
  }

  async *stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent> {
    let effort = true;
    for (let attempt = 0; ; attempt++) {
      let gotText = false;
      try {
        const stream = this.client.messages.stream(
          {
            model: this.model,
            max_tokens: request.maxTokens,
            system: request.system,
            messages: request.messages,
            ...(effort ? { output_config: { effort: 'low' as const } } : {}),
          },
          { signal: request.signal },
        );
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            gotText = true;
            yield { type: 'text', text: event.delta.text };
          }
        }
        const final = await stream.finalMessage();
        if (!gotText && final.stop_reason === 'refusal') throw AiProviderError.of('blocked', 200, 'refusal');
        if (!gotText) throw AiProviderError.of('empty', 200, `stop_reason ${final.stop_reason ?? '?'}`);
        yield {
          type: 'done',
          inputTokens: final.usage.input_tokens ?? null,
          outputTokens: final.usage.output_tokens ?? null,
          stopReason: final.stop_reason ?? null,
          provider: 'anthropic',
          model: this.model,
        };
        return;
      } catch (err) {
        if (request.signal.aborted) throw err;
        if (attempt === 0 && effort && !gotText && err instanceof Anthropic.BadRequestError && /effort|output_config/i.test(err.message)) {
          effort = false;
          continue;
        }
        throw translate(err);
      }
    }
  }
}

/** "401 authentication_error: invalid x-api-key" — the API's own words, without the JSON wrapping. */
function detailOf(err: unknown): string {
  if (err instanceof Anthropic.APIError) {
    const inner = (err.error as { error?: { type?: unknown; message?: unknown } } | undefined)?.error;
    if (typeof inner?.message === 'string' && inner.message) {
      return `${err.status ? `${err.status} ` : ''}${typeof inner.type === 'string' && inner.type ? `${inner.type}: ` : ''}${inner.message}`;
    }
  }
  return err instanceof Error ? err.message : String(err);
}

/** Claude API errors → our causes (see errors.ts). */
export function translate(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) return err;
  const detail = detailOf(err);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return AiProviderError.of('auth', err.status, detail);
  if (err instanceof Anthropic.NotFoundError) return AiProviderError.of('model', err.status, detail);
  if (err instanceof Anthropic.RateLimitError) return AiProviderError.of('rate_limit', err.status, detail);
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit balance|billing/i.test(err.message)) return AiProviderError.of('quota', err.status, detail);
    if (/model/i.test(err.message) && /not.?found|invalid|does not exist/i.test(err.message)) return AiProviderError.of('model', err.status, detail);
    return AiProviderError.of('bad_request', err.status, detail);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return AiProviderError.of('timeout', undefined, detail);
  if (err instanceof Anthropic.APIConnectionError) return AiProviderError.of('network', undefined, detail);
  if (err instanceof Anthropic.APIError) {
    // Includes 5xx answers and mid-stream `overloaded_error` events.
    return AiProviderError.of('server', err.status, detail);
  }
  return AiProviderError.of('unknown', undefined, detail);
}
