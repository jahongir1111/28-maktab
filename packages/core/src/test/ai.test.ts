import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../ai/anthropic.js';
import { AiProviderError, adminMessage, classifyHttp, hintFor, parseDuration, streamErrorStatus, worthFallback } from '../ai/errors.js';
import { GeminiProvider } from '../ai/gemini.js';
import { GroqProvider, groqOversize, shrinkForLimit } from '../ai/groq.js';
import { OpenAiProvider } from '../ai/openai.js';
import { readSse } from '../ai/sse.js';
import type { AiProvider, AiStreamEvent } from '../ai/types.js';
import { applyEnvAliases, maskBotToken, maskSecret, providerOfKey, redactSecrets } from '../lib/env-files.js';
import { type FakeAi, startFakeAi } from '../testing/fake-ai.js';

let fake: FakeAi;
beforeAll(async () => {
  fake = await startFakeAi();
});
afterAll(() => fake.close());
beforeEach(() => {
  fake.mode = { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' };
  fake.freeLimit = {};
  fake.busy = {};
  fake.groqTpm = null;
  fake.requests = [];
});

const ask = { system: 'Sen test yordamchisisan.', messages: [{ role: 'user' as const, content: 'Salom!' }], maxTokens: 64 };

async function run(p: AiProvider, signal = AbortSignal.timeout(10_000)) {
  let text = '';
  let done: Extract<AiStreamEvent, { type: 'done' }> | null = null;
  for await (const ev of p.stream({ ...ask, signal })) {
    if (ev.type === 'text') text += ev.text;
    else done = ev;
  }
  return { text, done };
}

async function failure(p: AiProvider, signal?: AbortSignal): Promise<AiProviderError> {
  try {
    await run(p, signal);
  } catch (err) {
    if (err instanceof AiProviderError) return err;
    throw err;
  }
  throw new Error('expected a failure');
}

const claude = (opts: { model?: string; timeoutMs?: number } = {}) =>
  new AnthropicProvider('sk-ant-test-key-123456', opts.model ?? 'claude-haiku-5-5', { baseUrl: `${fake.url}/anthropic`, maxRetries: 0, timeoutMs: opts.timeoutMs });
const gpt = (opts: { effort?: string; timeoutMs?: number } = {}) =>
  new OpenAiProvider('sk-test-key-123456', 'gpt-5.6-luna', { baseUrl: `${fake.url}/openai/v1`, reasoningEffort: opts.effort ?? 'low', timeoutMs: opts.timeoutMs });
const gem = (opts: { model?: string; timeoutMs?: number; spare?: string | null } = {}) =>
  new GeminiProvider('AIza-test-key-123456', opts.model ?? 'gemini-3.8-flash', { baseUrl: `${fake.url}/gemini`, timeoutMs: opts.timeoutMs, freeFallbackModel: opts.spare ?? null });
const grq = (opts: { model?: string; timeoutMs?: number; maxWaitSec?: number } = {}) =>
  new GroqProvider('gsk_test-key-123456', opts.model ?? 'openai/gpt-oss-120b', { baseUrl: `${fake.url}/groq/openai/v1`, timeoutMs: opts.timeoutMs, maxWaitSec: opts.maxWaitSec });

async function collect(p: AiProvider, messages: { role: 'user' | 'assistant'; content: string }[], maxTokens: number) {
  let text = '';
  for await (const ev of p.stream({ system: ask.system, messages, maxTokens, signal: AbortSignal.timeout(10_000) })) if (ev.type === 'text') text += ev.text;
  return text;
}

describe('SSE reader', () => {
  it('handles CRLF, multi-line data, comments and a last block without a blank line', async () => {
    const body = new Response(': ping\r\nevent: a\r\ndata: 1\r\ndata: 2\r\n\r\ndata: {"x":3}\n\ndata: tail').body!;
    const got: { event: string | null; data: string }[] = [];
    for await (const m of readSse(body)) got.push(m);
    expect(got).toEqual([
      { event: 'a', data: '1\n2' },
      { event: null, data: '{"x":3}' },
      { event: null, data: 'tail' },
    ]);
  });
});

describe('Claude (Anthropic Messages API)', () => {
  it('streams the answer with tokens, provider and model', async () => {
    const r = await run(claude());
    expect(r.text).toBe('Ishlayapman (Claude)');
    expect(r.done).toMatchObject({ inputTokens: 12, outputTokens: 5, stopReason: 'end_turn', provider: 'anthropic', model: 'claude-haiku-5-5' });
    const req = fake.requests[0]!;
    expect(req.headers['x-api-key']).toBe('sk-ant-test-key-123456');
    expect(req.body).toMatchObject({ model: 'claude-haiku-5-5', system: ask.system, stream: true, output_config: { effort: 'low' } });
  });

  it('classifies a wrong key, no credit, rate limit, unknown model and overload', async () => {
    const cases: [typeof fake.mode.anthropic, string, string][] = [
      ['auth', 'auth', 'misconfigured'],
      ['quota', 'quota', 'misconfigured'],
      ['rate', 'rate_limit', 'rate_limited'],
      ['model', 'model', 'misconfigured'],
      ['server', 'server', 'unavailable'],
    ];
    for (const [mode, kind, code] of cases) {
      fake.mode.anthropic = mode;
      const e = await failure(claude());
      expect([mode, e.kind, e.code]).toEqual([mode, kind, code]);
      // Users never see the provider's raw words; administrators get them in `detail`.
      expect(e.message).not.toMatch(/api|key|credit/i);
    }
    fake.mode.anthropic = 'auth';
    expect((await failure(claude())).detail).toBe('401 authentication_error: invalid x-api-key');
    fake.mode.anthropic = 'quota';
    expect((await failure(claude())).detail).toMatch(/^400 invalid_request_error: Your credit balance is too low/);
  });

  it('asks again without `effort` when a model does not take it', async () => {
    fake.mode.anthropic = 'no-effort';
    const r = await run(claude({ model: 'claude-old-model' }));
    expect(r.text).toBe('Ishlayapman (Claude)');
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]!.body.output_config).toBeUndefined();
  });

  it('an error after the first words is reported, not hidden', async () => {
    fake.mode.anthropic = 'midstream';
    const chunks: string[] = [];
    await expect(
      (async () => {
        for await (const ev of claude().stream({ ...ask, signal: AbortSignal.timeout(10_000) })) if (ev.type === 'text') chunks.push(ev.text);
      })(),
    ).rejects.toMatchObject({ kind: 'server' });
    // The first piece reached the user before the failure (so no other provider may take over).
    expect(chunks.join('').length).toBeGreaterThan(0);
    expect('Ishlayapman (Claude)'.startsWith(chunks.join(''))).toBe(true);
  });
});

describe('ChatGPT (OpenAI Responses API)', () => {
  it('streams the answer; sends instructions, input, store:false, reasoning effort', async () => {
    const r = await run(gpt());
    expect(r.text).toBe('Ishlayapman (ChatGPT)');
    expect(r.done).toMatchObject({ inputTokens: 20, outputTokens: 7, provider: 'openai', model: 'gpt-5.6-luna' });
    const req = fake.requests[0]!;
    expect(req.headers.authorization).toBe('Bearer sk-test-key-123456');
    expect(req.body).toMatchObject({ model: 'gpt-5.6-luna', instructions: ask.system, stream: true, store: false, reasoning: { effort: 'low' }, input: [{ role: 'user', content: 'Salom!' }] });
    // Reasoning tokens count against the limit: headroom is added so the answer itself fits.
    expect(req.body.max_output_tokens).toBe(64 + 2048);
  });

  it('classifies wrong key, no money (insufficient_quota), rate limit, unknown model, server error', async () => {
    const cases: [typeof fake.mode.openai, string][] = [
      ['auth', 'auth'],
      ['quota', 'quota'],
      ['rate', 'rate_limit'],
      ['model', 'model'],
      ['server', 'server'],
    ];
    for (const [mode, kind] of cases) {
      fake.mode.openai = mode;
      expect([mode, (await failure(gpt())).kind]).toEqual([mode, kind]);
    }
  });

  it('a model without reasoning: asked once more without the parameter', async () => {
    fake.mode.openai = 'no-reasoning';
    expect((await run(gpt())).text).toBe('Ishlayapman (ChatGPT)');
    expect(fake.requests[1]!.body.reasoning).toBeUndefined();
  });

  it('failure in the middle of the stream is an error', async () => {
    fake.mode.openai = 'midstream';
    expect((await failure(gpt())).kind).toBe('server');
  });

  it('an error inside a stream keeps its meaning (streamErrorStatus)', () => {
    expect([
      streamErrorStatus({ type: 'insufficient_quota', code: 'credit_balance_exhausted' }),
      streamErrorStatus({ code: 'rate_limit_exceeded', type: 'tokens' }),
      streamErrorStatus({ code: 'invalid_api_key' }),
      streamErrorStatus({ code: 'model_not_found' }),
      streamErrorStatus({ code: 'invalid_prompt' }),
      streamErrorStatus({ code: 'server_error' }),
      streamErrorStatus(null),
    ]).toEqual([429, 429, 401, 404, 400, 500, 500]);
  });

  it('«no credits» sent inside the stream (after 200 OK) is no money — not «a server fault (5xx)»', async () => {
    fake.mode.openai = 'stream-quota';
    const e = await failure(gpt());
    expect(e).toMatchObject({ kind: 'quota', status: 429, code: 'misconfigured' });
    expect(e.detail).toMatch(/^429 credit_balance_exhausted: You have no credits remaining/);
    expect(adminMessage(e)).toMatch(/^Hisobda mablag‘ yoki oylik limit tugagan/);
    expect(worthFallback(e)).toBe(true);
  });

  it('timeout and unreachable server are told apart', async () => {
    fake.mode.openai = 'hang';
    expect((await failure(gpt({ timeoutMs: 300 }))).kind).toBe('timeout');
    const nowhere = new OpenAiProvider('sk-x-1234567890', 'gpt-5.6-luna', { baseUrl: 'http://127.0.0.1:1/v1', timeoutMs: 5000 });
    expect((await failure(nowhere)).kind).toBe('network');
  });
});

describe('Gemini (streamGenerateContent, SSE)', () => {
  it('streams the answer, skips thoughts, sums tokens; key in a header, never in the URL', async () => {
    const r = await run(gem());
    expect(r.text).toBe('Ishlayapman (Gemini)');
    expect(r.done).toMatchObject({ inputTokens: 15, outputTokens: 14, stopReason: 'end_turn', provider: 'gemini', model: 'gemini-3.8-flash' });
    const req = fake.requests[0]!;
    expect(req.url).toBe('/gemini/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse');
    expect(req.url).not.toContain('AIza');
    expect(req.headers['x-goog-api-key']).toBe('AIza-test-key-123456');
    expect(req.body).toMatchObject({
      systemInstruction: { parts: [{ text: ask.system }] },
      contents: [{ role: 'user', parts: [{ text: 'Salom!' }] }],
      generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } },
    });
  });

  it('classifies invalid key (400 API_KEY_INVALID), quota, rate limit, unknown model, overload, safety block', async () => {
    const cases: [typeof fake.mode.gemini, string][] = [
      ['auth', 'auth'],
      ['quota', 'quota'],
      ['rate', 'rate_limit'],
      ['model', 'model'],
      ['server', 'server'],
      ['blocked', 'blocked'],
    ];
    for (const [mode, kind] of cases) {
      fake.mode.gemini = mode;
      expect([mode, (await failure(gem())).kind]).toEqual([mode, kind]);
    }
  });

  it('older models without thinking levels: asked once more without it', async () => {
    fake.mode.gemini = 'no-thinking';
    expect((await run(gem({ model: 'gemini-3.8-flash' }))).text).toBe('Ishlayapman (Gemini)');
    expect((fake.requests[1]!.body.generationConfig as Record<string, unknown>).thinkingConfig).toBeUndefined();
    // Gemini 2 models never get one.
    fake.requests = [];
    fake.mode.gemini = 'ok';
    await run(gem({ model: 'gemini-2.5-flash' }));
    expect((fake.requests[0]!.body.generationConfig as Record<string, unknown>).thinkingConfig).toBeUndefined();
  });
});

describe('Gemini free tier (Google AI Studio key)', () => {
  it('a per-minute free limit is a short wait — not «no money» — and says when it resets', async () => {
    fake.freeLimit['gemini-3.8-flash'] = 'minute';
    const e = await failure(gem());
    expect(e).toMatchObject({ kind: 'rate_limit', code: 'rate_limited', limit: { freeTier: true, scope: 'minute', retryAfterSec: 41 } });
    expect(e.message).toBe('AI xizmati hozir band. Taxminan 41 soniyadan so‘ng qayta urinib ko‘ring.');
    expect(e.detail).toMatch(/^\[free tier, per minute\] 429: You exceeded your current quota/);
    expect(adminMessage(e)).toMatch(/^Bepul tarif limiti \(daqiqalik\) tugadi — 41 soniyadan so‘ng tiklanadi\. Ko‘proq kerak bo‘lsa: yana bir bepul xizmat/);
    // The monitor only keeps kind + detail: the hint is rebuilt from them.
    expect(hintFor(e.kind, e.detail)).toMatch(/^Bepul tarif limiti \(daqiqalik\) tugadi\. Ko‘proq kerak bo‘lsa/);
    expect(worthFallback(e)).toBe(true);
  });

  it('a daily free limit says «tomorrow»', async () => {
    fake.freeLimit['gemini-3.8-flash'] = 'day';
    const e = await failure(gem());
    expect(e).toMatchObject({ kind: 'rate_limit', limit: { freeTier: true, scope: 'day', retryAfterSec: 19523 } });
    expect(e.message).toBe('AI xizmatining bugungi limiti tugadi — ertaga yana ishlaydi. Shoshilinch bo‘lsa, maktab ma’muriyatiga ayting.');
    expect(adminMessage(e)).toMatch(/^Bepul tarif limiti \(kunlik\) tugadi — 6 soatdan so‘ng tiklanadi/);
  });

  it('«limit: 0» means the model has no free tier: a model problem that names the free models', async () => {
    fake.freeLimit['gemini-3.1-pro-preview'] = 'zero';
    const e = await failure(gem({ model: 'gemini-3.1-pro-preview' }));
    expect(e).toMatchObject({ kind: 'model', noFreeTier: true });
    expect(e.detail).toMatch(/^bu model bepul tarifda yo‘q \(bepul model: gemini-3\.8-flash yoki gemini-3\.5-flash-lite\) — 429: /);
    const hint = 'Bu model bepul tarifda yo‘q — bepul modelni tanlang (masalan gemini-3.8-flash yoki gemini-3.5-flash-lite) yoki pullik tarifni yoqing';
    expect(adminMessage(e)).toBe(hint);
    expect(hintFor(e.kind, e.detail)).toBe(hint);
  });

  it('a service that refuses the server’s country says so — not «wrong key» — and hands over to the next one', async () => {
    fake.mode.gemini = 'location';
    const e = await failure(gem({ spare: 'gemini-3.5-flash-lite' }));
    expect(e).toMatchObject({ kind: 'auth', code: 'misconfigured' });
    expect(e.detail).toMatch(/^xizmat bu mamlakatdan ishlamaydi — 400: User location is not supported/);
    const hint = 'Bu xizmat server turgan mamlakatdan (yoki tarmoqdan) ishlamaydi — boshqa xizmat kalitini qo‘shing (masalan Groq yoki Gemini)';
    expect([adminMessage(e), hintFor(e.kind, e.detail), worthFallback(e)]).toEqual([hint, hint, true]);
    expect(fake.requests).toHaveLength(1);
    // OpenAI's wording of the same.
    expect(classifyHttp(403, JSON.stringify({ error: { code: 'unsupported_country_region_territory', message: 'Country, region, or territory not supported' } })).detail).toMatch(
      /^xizmat bu mamlakatdan/,
    );
  });

  it('the spare free model answers when the chosen one has used up its free limit', async () => {
    fake.freeLimit['gemini-3.8-flash'] = 'minute';
    const r = await run(gem({ spare: 'gemini-3.5-flash-lite' }));
    expect(r.text).toBe('Ishlayapman (Gemini)');
    // The answer says which model really wrote it (the usage log and the check show it).
    expect(r.done).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite' });
    expect(fake.requests.map((q) => q.body.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  });

  it('… also when the chosen model has no free tier at all', async () => {
    fake.freeLimit['gemini-3.1-pro-preview'] = 'zero';
    const r = await run(gem({ model: 'gemini-3.1-pro-preview', spare: 'gemini-3.5-flash-lite' }));
    expect(r.done?.model).toBe('gemini-3.5-flash-lite');
  });

  it('the chosen model overloaded right now («high demand», 503): the spare model answers — once', async () => {
    fake.busy['gemini-3.8-flash'] = true;
    const r = await run(gem({ spare: 'gemini-3.5-flash-lite' }));
    expect(r.text).toBe('Ishlayapman (Gemini)');
    expect(r.done).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite' });
    expect(fake.requests.map((q) => q.body.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    // The spare overloaded too: one honest error after two requests (no loop).
    fake.requests = [];
    fake.busy['gemini-3.5-flash-lite'] = true;
    const e = await failure(gem({ spare: 'gemini-3.5-flash-lite' }));
    expect(e).toMatchObject({ kind: 'server', status: 503 });
    expect(e.detail).toMatch(/^503: This model is currently experiencing high demand/);
    expect(fake.requests).toHaveLength(2);
    // Without a spare model the overload is told at once (the next provider answers instead).
    fake.requests = [];
    expect((await failure(gem())).kind).toBe('server');
    expect(fake.requests).toHaveLength(1);
  });

  it('both used up: one honest error after two requests (no loop)', async () => {
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    const e = await failure(gem({ spare: 'gemini-3.5-flash-lite' }));
    expect(e).toMatchObject({ kind: 'rate_limit', limit: { scope: 'day' } });
    expect(fake.requests).toHaveLength(2);
  });

  it('a paid account without credit, a paid-tier limit or a wrong key never moves to the spare model', async () => {
    for (const [mode, kind] of [
      ['quota', 'quota'],
      ['rate', 'rate_limit'],
      ['auth', 'auth'],
    ] as const) {
      fake.requests = [];
      fake.mode.gemini = mode;
      expect([mode, (await failure(gem({ spare: 'gemini-3.5-flash-lite' }))).kind, fake.requests.length]).toEqual([mode, kind, 1]);
    }
  });
});

describe('Groq (OpenAI-compatible Chat Completions, free key)', () => {
  it('streams the answer with tokens; Bearer key; system first; gpt-oss thinks at low effort and keeps it to itself', async () => {
    const r = await run(grq());
    expect(r.text).toBe('Ishlayapman (Groq)');
    expect(r.done).toMatchObject({ inputTokens: 18, outputTokens: 6, stopReason: 'end_turn', provider: 'groq', model: 'openai/gpt-oss-120b' });
    const req = fake.requests[0]!;
    expect(req.url).toBe('/groq/openai/v1/chat/completions');
    expect(req.headers.authorization).toBe('Bearer gsk_test-key-123456');
    expect(req.body).toEqual({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: ask.system },
        { role: 'user', content: 'Salom!' },
      ],
      stream: true,
      max_completion_tokens: 64 + 512,
      reasoning_effort: 'low',
      include_reasoning: false,
    });
  });

  it('models that do not think get neither the settings nor the extra budget', async () => {
    await run(grq({ model: 'llama-3.3-70b-versatile' }));
    const body = fake.requests[0]!.body;
    expect([body.reasoning_effort, body.include_reasoning, body.max_completion_tokens]).toEqual([undefined, undefined, 64]);
  });

  it('a model that rejects the thinking settings is asked once more without them', async () => {
    fake.mode.groq = 'no-reasoning';
    expect((await run(grq())).text).toBe('Ishlayapman (Groq)');
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]!.body).toMatchObject({ max_completion_tokens: 64 });
    expect(fake.requests[1]!.body.reasoning_effort).toBeUndefined();
  });

  it('classifies a wrong key, an unknown model, an overload and a content filter', async () => {
    const cases: [typeof fake.mode.groq, string, string][] = [
      ['auth', 'auth', 'misconfigured'],
      ['model', 'model', 'misconfigured'],
      ['server', 'server', 'unavailable'],
      ['blocked', 'blocked', 'bad_request'],
    ];
    for (const [mode, kind, code] of cases) {
      fake.mode.groq = mode;
      const e = await failure(grq());
      expect([mode, e.kind, e.code]).toEqual([mode, kind, code]);
    }
    expect(worthFallback(await failure(grq()))).toBe(false); // blocked: another provider must not be asked
  });

  it('free limits: per minute says when to retry, per day says tomorrow; both are free-tier hints for the admin', async () => {
    fake.mode.groq = 'rate';
    const minute = await failure(grq({ maxWaitSec: 0 }));
    expect(minute).toMatchObject({ kind: 'rate_limit', code: 'rate_limited', limit: { freeTier: true, scope: 'minute', retryAfterSec: 2 } });
    expect(minute.message).toBe('AI xizmati hozir band. Taxminan 2 soniyadan so‘ng qayta urinib ko‘ring.');
    fake.mode.groq = 'free-day';
    fake.requests = [];
    const day = await failure(grq());
    expect(day).toMatchObject({ kind: 'rate_limit', limit: { freeTier: true, scope: 'day', retryAfterSec: 432.5 } });
    expect(day.message).toContain('bugungi limiti tugadi');
    expect(day.detail).toMatch(/^\[free tier, per day\] 429 rate_limit_exceeded: Rate limit reached/);
    expect(hintFor(day.kind, day.detail)).toMatch(/^Bepul tarif limiti \(kunlik\) tugadi/);
    // A daily limit is never waited out.
    expect(fake.requests).toHaveLength(1);
    // Log lines written before the tags existed still give the right hint.
    expect(hintFor('rate_limit', '429 rate_limit_exceeded: Rate limit reached … on tokens per day (TPD) … Upgrade to Dev Tier today')).toMatch(/^Bepul tarif limiti \(kunlik\)/);
  });

  it('a limit that resets within a second is waited out once, then answered', async () => {
    fake.mode.groq = 'rate-once';
    const started = Date.now();
    expect((await run(grq())).text).toBe('Ishlayapman (Groq)');
    expect(fake.requests).toHaveLength(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
  });

  it('stops waiting at once when the user stops the answer', async () => {
    fake.mode.groq = 'rate'; // «try again in 2s»
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 150);
    const started = Date.now();
    await expect(run(grq(), stop.signal)).rejects.toBeTruthy();
    expect(Date.now() - started).toBeLessThan(1500);
    expect(fake.requests).toHaveLength(1);
  });

  it('a long conversation over the free tokens-per-minute limit: the oldest turns are left out and it is asked again', async () => {
    fake.groqTpm = 8000;
    const old = (label: string) => `${label}: ${'eski suhbat matni, '.repeat(130)}`; // ≈ 2,500 characters
    const messages = [
      { role: 'user' as const, content: old('1-savol') },
      { role: 'assistant' as const, content: old('1-javob') },
      { role: 'user' as const, content: old('2-savol') },
      { role: 'assistant' as const, content: old('2-javob') },
      { role: 'user' as const, content: old('3-savol') },
      { role: 'assistant' as const, content: old('3-javob') },
      { role: 'user' as const, content: old('4-savol') },
      { role: 'assistant' as const, content: old('4-javob') },
      { role: 'user' as const, content: 'Oxirgi savol: kasrlarni qanday qo‘shamiz?' },
    ];
    expect(await collect(grq(), messages, 1500)).toBe('Ishlayapman (Groq)');
    expect(fake.requests).toHaveLength(2);
    const sent = fake.requests[1]!.body.messages as { role: string; content: string }[];
    expect(sent[0]).toEqual({ role: 'system', content: ask.system });
    // Only the oldest exchange was left out; the conversation still starts with the user; the question is last.
    expect(sent.slice(1).map((m) => m.content.split(':')[0])).toEqual(['2-savol', '2-javob', '3-savol', '3-javob', '4-savol', '4-javob', 'Oxirgi savol']);
    expect(fake.requests[1]!.body.max_completion_tokens).toBe(1500 + 512);
  });

  it('a question too big on its own gets a smaller answer budget; if that is not enough, an honest «shorten it» error', async () => {
    const big = [{ role: 'user' as const, content: 'Matn: '.padEnd(6600, 'a') }];
    fake.groqTpm = 3000;
    expect(await collect(grq(), big, 1500)).toBe('Ishlayapman (Groq)');
    expect(fake.requests.map((q) => q.body.max_completion_tokens)).toEqual([2012, 700]);
    fake.groqTpm = 1000;
    fake.requests = [];
    const e = await failure({ name: 'groq', stream: (r) => grq().stream({ ...r, messages: big, maxTokens: 1500 }) });
    expect(e).toMatchObject({ kind: 'bad_request', code: 'bad_request', status: 413 });
    expect(e.message).toBe('Bu so‘rovni qayta ishlab bo‘lmadi. Savolni qisqartirib qayta yuboring.');
    expect(fake.requests).toHaveLength(2);
  });

  it('an error after the first words is reported, not hidden', async () => {
    fake.mode.groq = 'midstream';
    const chunks: string[] = [];
    await expect(
      (async () => {
        for await (const ev of grq().stream({ ...ask, signal: AbortSignal.timeout(10_000) })) if (ev.type === 'text') chunks.push(ev.text);
      })(),
    ).rejects.toMatchObject({ kind: 'server' });
    expect(chunks.join('').length).toBeGreaterThan(0);
  });

  it('reads Groq’s «Request too large» answer and shrinks requests safely', () => {
    const body = JSON.stringify({
      error: {
        message: 'Request too large for model `openai/gpt-oss-120b` … on tokens per minute (TPM): Limit 8000, Requested 9500, please reduce your message size and try again.',
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    });
    expect(groqOversize(413, body)).toEqual({ limit: 8000, requested: 9500 });
    expect(groqOversize(429, 'Rate limit reached … Limit 30, Used 30, Requested 1')).toBeNull();
    expect(groqOversize(400, body)).toBeNull();
    // A lone question cannot lose turns, and the budget never goes below its floor.
    const one = [{ role: 'user' as const, content: 'savol' }];
    expect(shrinkForLimit(one, 700, 500)).toBeNull();
    expect(shrinkForLimit(one, 2012, 100)).toEqual({ messages: one, budget: 1762 });
    // The conversation never starts with an assistant turn.
    const turns = [
      { role: 'user' as const, content: 'a'.repeat(400) },
      { role: 'assistant' as const, content: 'b'.repeat(400) },
      { role: 'user' as const, content: 'savol' },
    ];
    expect(shrinkForLimit(turns, 2012, 1)!.messages).toEqual([turns[2]]);
  });
});

describe('waiting times in provider answers', () => {
  it('reads «41s», «41.2s», «7m12.5s», «1h2m», «120ms»', () => {
    expect(['41s', '41.2s', '7m12.5s', '1h2m', '120ms', '5m', '19523s'].map(parseDuration)).toEqual([41, 41.2, 432.5, 3720, 0.12, 300, 19523]);
    expect(['', 'soon', '5 minutes', 'ms'].map(parseDuration)).toEqual([null, null, null, null]);
  });
});

describe('settings names and masking', () => {
  it('accepts the names from guides: AI_API_KEY (+AI_PROVIDER or key prefix), CLAUDE/GOOGLE keys, AI_MODEL, BOT_TOKEN', () => {
    const a: NodeJS.ProcessEnv = { AI_API_KEY: 'sk-proj-abc', AI_PROVIDER: 'chatgpt', AI_MODEL: 'gpt-5.5', BOT_TOKEN: '123:abc' };
    applyEnvAliases(a);
    expect(a).toMatchObject({ OPENAI_API_KEY: 'sk-proj-abc', OPENAI_MODEL: 'gpt-5.5', TELEGRAM_BOT_TOKEN: '123:abc' });
    const b: NodeJS.ProcessEnv = { AI_API_KEY: 'AIzaSyXYZ', CLAUDE_API_KEY: 'sk-ant-1', AI_MODEL: 'claude-sonnet-5-5' };
    applyEnvAliases(b);
    expect(b).toMatchObject({ GEMINI_API_KEY: 'AIzaSyXYZ', ANTHROPIC_API_KEY: 'sk-ant-1', ANTHROPIC_MODEL: 'claude-sonnet-5-5' });
    // Our own name always wins.
    const d: NodeJS.ProcessEnv = { ADMIN_BOOTSTRAP_PASSWORD: 'TestOnly2026x', ADMIN_BOOTSTRAP_LOGIN: 'bosh' };
    applyEnvAliases(d);
    expect(d).toMatchObject({ DIRECTOR_PASSWORD: 'TestOnly2026x', DIRECTOR_LOGIN: 'bosh' });
    const c: NodeJS.ProcessEnv = { GOOGLE_API_KEY: 'AIza-other', GEMINI_API_KEY: 'AIza-mine' };
    applyEnvAliases(c);
    expect(c.GEMINI_API_KEY).toBe('AIza-mine');
    expect(providerOfKey('sk-ant-x')).toBe('anthropic');
    expect(providerOfKey('sk-proj-x')).toBe('openai');
    // Google AI Studio now issues «auth keys» starting with AQ. instead of AIza.
    expect(providerOfKey('AQ.TestOnlyAuthKey')).toBe('gemini');
    const e: NodeJS.ProcessEnv = { AI_API_KEY: 'AQ.TestOnlyAuthKey' };
    applyEnvAliases(e);
    expect(e.GEMINI_API_KEY).toBe('AQ.TestOnlyAuthKey');
  });

  it('accepts the Secret names of hosting guides (Replit): user bot token, APP_BASE_URL, WEBHOOK_SECRET — never the platform owner bot', () => {
    const r: NodeJS.ProcessEnv = {
      TELEGRAM_USER_BOT_TOKEN: '7000000009:TEST-ONLY-user-bot',
      APP_BASE_URL: 'https://maktab.example.test/',
      WEBHOOK_SECRET: 'test-only-webhook-secret',
      TELEGRAM_ADMIN_BOT_TOKEN: '7000000008:TEST-ONLY-owner-bot',
    };
    const notes = applyEnvAliases(r);
    // No trailing slash: PUBLIC_ORIGIN is compared with the browser's Origin header.
    expect(r).toMatchObject({ TELEGRAM_BOT_TOKEN: '7000000009:TEST-ONLY-user-bot', PUBLIC_ORIGIN: 'https://maktab.example.test', TELEGRAM_WEBHOOK_SECRET: 'test-only-webhook-secret' });
    // The platform owner's bot is a different bot: it never becomes the school administration's role bot.
    expect(r.BOT_ADMIN_TOKEN).toBeUndefined();
    expect(notes).toEqual(['TELEGRAM_USER_BOT_TOKEN → TELEGRAM_BOT_TOKEN', 'APP_BASE_URL → PUBLIC_ORIGIN', 'WEBHOOK_SECRET → TELEGRAM_WEBHOOK_SECRET']);
    expect(notes.join(' ')).not.toContain('TEST-ONLY');
    // Our own names win.
    const o: NodeJS.ProcessEnv = { APP_BASE_URL: 'https://other.example.test', PUBLIC_ORIGIN: 'https://mine.example.test' };
    applyEnvAliases(o);
    expect(o.PUBLIC_ORIGIN).toBe('https://mine.example.test');
  });

  it('masks keys and tokens so they can be recognised but not used', () => {
    expect(maskSecret('sk-ant-api03-VERYSECRETVALUE-wxyz')).toBe('sk-ant-…wxyz');
    expect(maskSecret('AIzaSyVERYSECRET1234')).toBe('AIza…1234');
    expect(maskSecret('AQ.TestOnlyVERYSECRET5678')).toBe('AQ.…5678');
    expect(maskBotToken('123456789:AAFverysecretpart_abcd')).toBe('123456789:…abcd');
  });

  it('HTTP errors without a JSON body are still classified', () => {
    expect(classifyHttp(502, '<html>Bad gateway</html>').kind).toBe('server');
    expect(classifyHttp(401, '').kind).toBe('auth');
  });

  it('secrets inside error texts are masked before anyone can log or show them', () => {
    const token = '7000000009:AAF-test-only-0123456789abcdefghijk';
    const key = 'sk-proj-TESTONLYabcdefghijklmnop1234';
    const text = `request to https://api.telegram.org/bot${token}/getMe failed; proxy said: Bearer ${key}; google AIzaTESTONLYabcdefghijklmn5678; new AQ.TESTONLYabcdefghijklmn9012`;
    const clean = redactSecrets(text);
    for (const secret of [token, key, 'AIzaTESTONLYabcdefghijklmn5678', 'AQ.TESTONLYabcdefghijklmn9012']) expect(clean).not.toContain(secret);
    expect(clean).toContain('AQ.…9012');
    expect(clean).toContain('bot7000000009:…hijk/getMe');
    expect(clean).toContain('Bearer sk-…1234');
    expect(clean).toContain('AIza…5678');
    // Known values are masked whatever their shape; ordinary words are left alone.
    expect(redactSecrets('key=custom-secret-value-0001 in a task-list', ['custom-secret-value-0001'])).toBe('key=cus…0001 in a task-list');
    // Provider error details go through the same filter.
    expect(classifyHttp(401, JSON.stringify({ error: { message: `Incorrect API key provided: ${key}` } })).detail).not.toContain(key);
  });
});
