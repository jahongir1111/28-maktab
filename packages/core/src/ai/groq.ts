/**
 * Groq (GroqCloud) provider — an OpenAI-compatible Chat Completions API with a free tier
 * (console.groq.com/keys, keys start with «gsk_»). POST {base}/chat/completions, Bearer key,
 * stream: true. Chunks: `data: {choices[0].delta.content, choices[0].finish_reason, x_groq.usage|usage}`,
 * then `data: [DONE]`. Plain fetch, no SDK.
 *
 * gpt-oss models (the free default: openai/gpt-oss-120b) think before answering: low effort, and the
 * thinking is not sent back (include_reasoning: false). A model that does not take these settings
 * rejects them once and is asked again without them.
 *
 * Free tier: a small tokens-per-minute limit (8000 for gpt-oss), counted with the answer budget.
 * A request larger than that is refused outright («Request too large … Limit 8000, Requested 9500»),
 * so the oldest turns of a long conversation are left out and it is asked again (at most twice).
 * A limit that resets within a few seconds («Please try again in 1.2s») is waited out once.
 */
import { AiProviderError, classifyFetchFailure, classifyHttp } from './errors.js';
import { parseJson, readSse } from './sse.js';
import { type AiChatMessage, type AiProvider, type AiStreamEvent, type AiStreamRequest, sleep, withTimeout } from './types.js';

export type GroqOptions = {
  baseUrl?: string;
  timeoutMs?: number;
  /** A rate limit that resets within this many seconds is waited out once (0 = never wait). */
  maxWaitSec?: number;
};

type Usage = { prompt_tokens?: number; completion_tokens?: number };
type ChatChunk = {
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: Usage | null;
  x_groq?: { usage?: Usage | null; error?: string | null } | null;
  error?: { message?: string; type?: string; code?: string | null };
};

/** Models that reason before answering (and take reasoning_effort / include_reasoning). */
export const groqReasons = (model: string) => /gpt-oss/i.test(model);

/** Extra completion tokens for the hidden thinking (low effort needs a few hundred). */
const REASONING_ROOM = 512;
/** The answer budget is never cut below this to make a request fit. */
const MIN_BUDGET = 700;
/** Characters per token when estimating what to leave out (high on purpose: rather leave out a bit more). */
const CHARS_PER_TOKEN = 4;

/** «Request too large for model … (TPM): Limit 8000, Requested 9500 …» → how many tokens too many. */
export function groqOversize(status: number, bodyText: string): { limit: number; requested: number } | null {
  if (status !== 413 && status !== 429) return null;
  const m = /request too large[\s\S]*?limit\s*(\d+)\D+requested\s*(\d+)/i.exec(bodyText);
  if (!m) return null;
  const limit = Number(m[1]);
  const requested = Number(m[2]);
  return requested > limit ? { limit, requested } : null;
}

/**
 * Makes a request `excess` tokens smaller: first the oldest turns are left out (the current question
 * always stays, and the conversation still starts with the user), then — only if that is not enough —
 * a smaller answer budget (never below MIN_BUDGET). Null when nothing more can be taken away.
 */
export function shrinkForLimit(messages: AiChatMessage[], budget: number, excess: number): { messages: AiChatMessage[]; budget: number } | null {
  const need = excess + 150;
  let start = 0;
  let dropped = 0;
  while (start < messages.length - 1 && dropped < need * CHARS_PER_TOKEN) {
    dropped += messages[start]!.content.length;
    start++;
  }
  while (start < messages.length - 1 && messages[start]!.role !== 'user') start++;
  const left = Math.max(0, need - Math.floor(dropped / CHARS_PER_TOKEN));
  const nextBudget = budget - Math.max(0, Math.min(left, budget - MIN_BUDGET));
  if (start === 0 && nextBudget === budget) return null;
  return { messages: messages.slice(start), budget: nextBudget };
}

export class GroqProvider implements AiProvider {
  readonly name = 'groq';

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly options: GroqOptions = {},
  ) {}

  private get endpoint(): string {
    return `${(this.options.baseUrl || 'https://api.groq.com/openai/v1').replace(/\/+$/, '')}/chat/completions`;
  }

  async *stream(request: AiStreamRequest): AsyncIterable<AiStreamEvent> {
    let reasoning = groqReasons(this.model);
    let messages = request.messages;
    let budget = request.maxTokens + (reasoning ? REASONING_ROOM : 0);
    let shrinks = 0;
    let waited = false;
    for (;;) {
      const { signal, timedOut } = withTimeout(request.signal, this.options.timeoutMs ?? 90_000);
      let res: Response;
      try {
        res = await fetch(this.endpoint, {
          method: 'POST',
          headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json', accept: 'text/event-stream' },
          body: JSON.stringify({
            model: this.model,
            messages: [{ role: 'system', content: request.system }, ...messages.map((m) => ({ role: m.role, content: m.content }))],
            stream: true,
            // Thinking tokens count against this limit: it includes room for them.
            max_completion_tokens: budget,
            ...(reasoning ? { reasoning_effort: 'low', include_reasoning: false } : {}),
          }),
          signal,
        });
      } catch (err) {
        if (request.signal.aborted) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (reasoning && res.status === 400 && /reasoning/i.test(text)) {
          reasoning = false;
          budget = Math.max(request.maxTokens, budget - REASONING_ROOM);
          continue;
        }
        const over = groqOversize(res.status, text);
        if (over && shrinks < 2) {
          const smaller = shrinkForLimit(messages, budget, over.requested - over.limit);
          if (smaller) {
            ({ messages, budget } = smaller);
            shrinks++;
            continue;
          }
        }
        const err = classifyHttp(res.status, text, res.headers.get('retry-after'));
        const wait = err.limit?.scope !== 'day' ? err.limit?.retryAfterSec : null;
        if (!over && !waited && wait != null && wait <= (this.options.maxWaitSec ?? 8)) {
          waited = true;
          await sleep(Math.ceil(wait * 1000) + 100, request.signal);
          continue;
        }
        throw err;
      }
      if (!res.body) throw AiProviderError.of('empty', res.status, 'javob tanasi yo‘q');

      let usage: Usage | null = null;
      let finish: string | null = null;
      let gotText = false;
      try {
        for await (const msg of readSse(res.body)) {
          if (msg.data.trim() === '[DONE]') break;
          const chunk = parseJson<ChatChunk>(msg.data);
          if (!chunk) continue;
          if (chunk.error) throw classifyHttp(chunk.error.code === 'rate_limit_exceeded' ? 429 : 500, JSON.stringify({ error: chunk.error }));
          if (chunk.x_groq?.error) throw classifyHttp(500, JSON.stringify({ error: { message: chunk.x_groq.error } }));
          const choice = chunk.choices?.[0];
          const text = choice?.delta?.content;
          if (text) {
            gotText = true;
            yield { type: 'text', text };
          }
          if (choice?.finish_reason) finish = choice.finish_reason;
          usage = chunk.x_groq?.usage ?? chunk.usage ?? usage;
        }
      } catch (err) {
        if (request.signal.aborted) throw err;
        if (err instanceof AiProviderError) throw err;
        throw classifyFetchFailure(err, timedOut());
      }
      if (!gotText) {
        if (finish === 'content_filter') throw AiProviderError.of('blocked', 200, 'content_filter');
        throw AiProviderError.of('empty', 200, finish ? `finish_reason ${finish}` : 'javob matni kelmadi');
      }
      yield {
        type: 'done',
        inputTokens: usage?.prompt_tokens ?? null,
        outputTokens: usage?.completion_tokens ?? null,
        stopReason: finish === 'length' ? 'max_tokens' : finish === 'stop' ? 'end_turn' : finish,
        provider: 'groq',
        model: this.model,
      };
      return;
    }
  }
}
