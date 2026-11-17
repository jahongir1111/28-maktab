/**
 * OpenAI (ChatGPT) provider — Responses API with streaming (POST /v1/responses, stream: true).
 * Events used: response.output_text.delta {delta} · response.completed {response.usage} ·
 * response.incomplete {response.incomplete_details.reason} · response.failed {response.error} · error.
 * `store: false`: answers are not kept on OpenAI's side. Plain fetch, no SDK.
 */
import { AiProviderError, classifyFetchFailure, classifyHttp } from './errors.js';
import { parseJson, readSse } from './sse.js';
import { type AiProvider, type AiStreamEvent, type AiStreamRequest, withTimeout } from './types.js';

export type OpenAiOptions = {
  baseUrl?: string;
  /** "none" | "low" | "medium" | …; empty = the model's default. */
  reasoningEffort?: string;
  timeoutMs?: number;
};

type ResponsesEvent = {
  type?: string;
  delta?: string;
  code?: string;
  message?: string;
  response?: {
    usage?: { input_tokens?: number; output_tokens?: number } | null;
    incomplete_details?: { reason?: string } | null;
    error?: { code?: string; message?: string } | null;
  };
};

export class OpenAiProvider implements AiProvider {
  readonly name = 'openai';

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly options: OpenAiOptions = {},
  ) {}

  private get endpoint(): string {
    return `${(this.options.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/responses`;
  }

  async *stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent> {
    let effort = this.options.reasoningEffort?.trim() || '';
    // A model without reasoning rejects the parameter: ask once more without it.
    for (let attempt = 0; ; attempt++) {
      const { signal, timedOut } = withTimeout(request.signal, this.options.timeoutMs ?? 90_000);
      let res: Response;
      try {
        res = await fetch(this.endpoint, {
          method: 'POST',
          headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json', accept: 'text/event-stream' },
          body: JSON.stringify({
            model: this.model,
            instructions: request.system,
            input: request.messages.map((m) => ({ role: m.role, content: m.content })),
            stream: true,
            store: false,
            // Reasoning tokens count against this limit: leave room so the answer itself fits.
            max_output_tokens: request.maxTokens + (effort && effort !== 'none' ? 2048 : 0),
            ...(effort ? { reasoning: { effort } } : {}),
          }),
          signal,
        });
      } catch (err) {
        if (request.signal.aborted) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (attempt === 0 && effort && res.status === 400 && /reasoning/i.test(text)) {
          effort = '';
          continue;
        }
        throw classifyHttp(res.status, text);
      }
      if (!res.body) throw AiProviderError.of('empty', res.status, 'javob tanasi yo‘q');

      let usage: { input_tokens?: number; output_tokens?: number } | null | undefined = null;
      let stopReason: string | null = null;
      let gotText = false;
      try {
        for await (const msg of readSse(res.body)) {
          if (msg.data === '[DONE]') break;
          const ev = parseJson<ResponsesEvent>(msg.data);
          if (!ev) continue;
          const type = ev.type ?? msg.event ?? '';
          if (type === 'response.output_text.delta' && ev.delta) {
            gotText = true;
            yield { type: 'text', text: ev.delta };
          } else if (type === 'response.completed') {
            usage = ev.response?.usage;
            stopReason = 'end_turn';
          } else if (type === 'response.incomplete') {
            usage = ev.response?.usage;
            const reason = ev.response?.incomplete_details?.reason ?? 'incomplete';
            if (reason === 'content_filter' && !gotText) throw AiProviderError.of('blocked', 200, 'content_filter');
            stopReason = reason === 'max_output_tokens' ? 'max_tokens' : reason;
          } else if (type === 'response.failed') {
            const e = ev.response?.error;
            throw classifyHttp(500, JSON.stringify({ error: { code: e?.code, message: e?.message } }));
          } else if (type === 'error') {
            throw classifyHttp(ev.code === 'rate_limit_exceeded' ? 429 : 500, JSON.stringify({ error: { code: ev.code, message: ev.message } }));
          }
        }
      } catch (err) {
        if (request.signal.aborted) throw err;
        if (err instanceof AiProviderError) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!gotText && stopReason === null) throw AiProviderError.of('empty', 200, 'javob matni kelmadi');
      yield {
        type: 'done',
        inputTokens: usage?.input_tokens ?? null,
        outputTokens: usage?.output_tokens ?? null,
        stopReason,
        provider: 'openai',
        model: this.model,
      };
      return;
    }
  }
}
