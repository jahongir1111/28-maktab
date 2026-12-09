/**
 * Google Gemini provider — POST /v1beta/models/{model}:streamGenerateContent?alt=sse, key in the
 * x-goog-api-key header (never in the URL, so it cannot end up in proxy logs). Plain fetch. Works with a
 * free Google AI Studio key: a free-tier limit — or the chosen model overloaded («high demand», 5xx) — moves
 * the question once to a spare free model.
 * Chunks: candidates[0].content.parts[].text (parts with thought=true are skipped),
 * candidates[0].finishReason, usageMetadata.{promptTokenCount,candidatesTokenCount,thoughtsTokenCount},
 * promptFeedback.blockReason.
 */
import { AiProviderError, classifyFetchFailure, classifyHttp } from './errors.js';
import { parseJson, readSse } from './sse.js';
import { type AiProvider, type AiStreamEvent, type AiStreamRequest, withTimeout } from './types.js';

export type GeminiOptions = {
  baseUrl?: string;
  timeoutMs?: number;
  /**
   * Free tier: every model has its own small limit, and some models have none (limit 0). When the model
   * hits its limit — or has no free tier — the question goes once more to this model before the next
   * provider is asked (null/empty: never).
   */
  freeFallbackModel?: string | null;
};

type GeminiChunk = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
};

const BLOCKED = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'LANGUAGE', 'IMAGE_SAFETY']);

/** Gemini 3 and later take a thinking level; older models reject it. */
export function geminiThinks(model: string): boolean {
  const m = /gemini-(\d+)/.exec(model);
  return m ? Number(m[1]) >= 3 : false;
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly options: GeminiOptions = {},
  ) {}

  private endpoint(model: string): string {
    const base = (this.options.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    return `${base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  }

  async *stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent> {
    let model = this.model;
    let thinking = geminiThinks(model);
    const spare = this.options.freeFallbackModel?.trim() || null;
    for (;;) {
      const { signal, timedOut } = withTimeout(request.signal, this.options.timeoutMs ?? 90_000);
      let res: Response;
      try {
        res = await fetch(this.endpoint(model), {
          method: 'POST',
          headers: { 'x-goog-api-key': this.apiKey, 'content-type': 'application/json', accept: 'text/event-stream' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: request.system }] },
            contents: request.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
            generationConfig: {
              // Thinking tokens count against this limit: leave room so the answer itself fits.
              maxOutputTokens: request.maxTokens + (thinking ? 2048 : 0),
              ...(thinking ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
            },
          }),
          signal,
        });
      } catch (err) {
        if (request.signal.aborted) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        // A model without thinking rejects the setting: ask again without it (once per model).
        if (thinking && res.status === 400 && /thinking/i.test(text)) {
          thinking = false;
          continue;
        }
        const err = classifyHttp(res.status, text, res.headers.get('retry-after'));
        // A free-tier limit (or a model without a free tier) — or the chosen model is overloaded right now (5xx,
        // Google's «This model is currently experiencing high demand»): the spare model has a limit and capacity
        // of its own. Once per question: when the spare fails too, that error is told.
        if (spare && model !== spare && (err.limit?.freeTier || err.noFreeTier || err.kind === 'server')) {
          model = spare;
          thinking = geminiThinks(model);
          continue;
        }
        throw err;
      }
      if (!res.body) throw AiProviderError.of('empty', res.status, 'javob tanasi yo‘q');

      let input: number | null = null;
      let output: number | null = null;
      let finish: string | null = null;
      let gotText = false;
      try {
        for await (const msg of readSse(res.body)) {
          const chunk = parseJson<GeminiChunk>(msg.data);
          if (!chunk) continue;
          if (chunk.error) throw classifyHttp(chunk.error.code ?? 500, JSON.stringify({ error: chunk.error }));
          if (chunk.promptFeedback?.blockReason && !gotText) throw AiProviderError.of('blocked', 200, chunk.promptFeedback.blockReason);
          const candidate = chunk.candidates?.[0];
          for (const part of candidate?.content?.parts ?? []) {
            if (part.thought || !part.text) continue;
            gotText = true;
            yield { type: 'text', text: part.text };
          }
          if (candidate?.finishReason) finish = candidate.finishReason;
          if (chunk.usageMetadata) {
            input = chunk.usageMetadata.promptTokenCount ?? input;
            output = (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0) || output;
          }
        }
      } catch (err) {
        if (request.signal.aborted) throw err;
        if (err instanceof AiProviderError) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!gotText) {
        if (finish && BLOCKED.has(finish)) throw AiProviderError.of('blocked', 200, finish);
        throw AiProviderError.of('empty', 200, finish ? `finishReason ${finish}` : 'javob matni kelmadi');
      }
      yield {
        type: 'done',
        inputTokens: input,
        outputTokens: output,
        stopReason: finish === 'MAX_TOKENS' ? 'max_tokens' : finish === 'STOP' ? 'end_turn' : (finish?.toLowerCase() ?? null),
        provider: 'gemini',
        model,
      };
      return;
    }
  }
}
