/**
 * TEST-ONLY local stand-in for the AI APIs, speaking their real wire formats (as documented):
 *   Anthropic  POST /anthropic/v1/messages                          x-api-key       SSE message_* / content_block_*
 *   OpenAI     POST /openai/v1/responses                            Authorization   SSE response.output_text.delta …
 *   Gemini     POST /gemini/v1beta/models/{m}:streamGenerateContent  x-goog-api-key  SSE data: GenerateContentResponse (CRLF)
 *   Groq       POST /groq/openai/v1/chat/completions                Authorization   SSE data: chat.completion.chunk … [DONE]
 *   and GET …/models of each (the free model lists ./kalit.sh uses to check a key).
 * Each provider's behaviour is switchable (ok, wrong key, no money, rate limit, unknown model, …) so
 * the code that classifies real provider answers can be exercised without the internet. Free tiers:
 * `freeLimit` makes one Gemini model answer with Google's free-tier limit (per minute, per day, or
 * «limit: 0» — no free tier); Groq's free limits are the 'rate' and 'free-day' modes.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeAiMode =
  | 'ok'
  | 'auth'
  | 'quota'
  | 'rate'
  | 'rate-once'
  | 'free-day'
  | 'model'
  | 'server'
  | 'midstream'
  /** OpenAI: «200 OK», then the account's «no credits» as a stream event (what the real API does). */
  | 'stream-quota'
  | 'blocked'
  | 'hang'
  | 'no-effort'
  | 'no-reasoning'
  | 'no-thinking'
  | 'location';
export type FakeAiName = 'anthropic' | 'openai' | 'gemini' | 'groq';
/** Google's free-tier answers: per-minute limit, per-day limit, or a model without a free tier (limit 0). */
export type FakeFreeLimit = 'minute' | 'day' | 'zero';
export type FakeAiRequest = { provider: FakeAiName; path: string; url: string; headers: IncomingMessage['headers']; body: Record<string, unknown> };

export type FakeAi = {
  url: string;
  mode: Record<FakeAiName, FakeAiMode>;
  /** Text each provider streams back (split into a few deltas). */
  reply: Record<FakeAiName, string>;
  /** How long each provider "thinks" before answering, in ms (a slow answer, as from a real model). */
  delayMs: Record<FakeAiName, number>;
  /** Gemini models (by id) that answer with a free-tier limit instead of text. */
  freeLimit: Record<string, FakeFreeLimit>;
  /** Gemini models (by id) that are overloaded right now: 503 «This model is currently experiencing high demand». */
  busy: Record<string, boolean>;
  /**
   * Groq's free-tier tokens-per-minute limit (null: none). A request whose estimate (characters / 3 plus
   * max_completion_tokens, as Groq counts the answer budget too) is larger gets Groq's 413 «Request too large».
   */
  groqTpm: number | null;
  requests: FakeAiRequest[];
  close(): Promise<void>;
};

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const pieces = (text: string) => {
  const third = Math.max(1, Math.ceil(text.length / 3));
  return [text.slice(0, third), text.slice(third, third * 2), text.slice(third * 2)].filter(Boolean);
};

export async function startFakeAi(port = 0): Promise<FakeAi> {
  const state: FakeAi = {
    url: '',
    mode: { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' },
    reply: { anthropic: 'Ishlayapman (Claude)', openai: 'Ishlayapman (ChatGPT)', gemini: 'Ishlayapman (Gemini)', groq: 'Ishlayapman (Groq)' },
    delayMs: { anthropic: 0, openai: 0, gemini: 0, groq: 0 },
    freeLimit: {},
    busy: {},
    groqTpm: null,
    requests: [],
    close: async () => undefined,
  };

  const anthropic = (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) => {
    const mode = state.mode.anthropic;
    const err = (status: number, type: string, message: string) => json(res, status, { type: 'error', error: { type, message } });
    if (mode === 'auth' || !String(req.headers['x-api-key'] ?? '').startsWith('sk-ant-')) return err(401, 'authentication_error', 'invalid x-api-key');
    if (mode === 'quota') return err(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.');
    if (mode === 'rate') return err(429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit');
    if (mode === 'model') return err(404, 'not_found_error', `model: ${String(body.model)}`);
    if (mode === 'server') return err(529, 'overloaded_error', 'Overloaded');
    if (mode === 'no-effort' && body.output_config) return err(400, 'invalid_request_error', 'output_config.effort: Extra inputs are not permitted');
    if (mode === 'hang') return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send('message_start', {
      type: 'message_start',
      message: { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } },
    });
    send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    const parts = pieces(state.reply.anthropic);
    if (mode === 'midstream') {
      send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: parts[0] } });
      send('error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
      return res.end();
    }
    for (const text of parts) send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
    send('content_block_stop', { type: 'content_block_stop', index: 0 });
    send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
    send('message_stop', { type: 'message_stop' });
    res.end();
  };

  const openai = (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) => {
    const mode = state.mode.openai;
    const err = (status: number, code: string, message: string, param: string | null = null, type = 'invalid_request_error') => json(res, status, { error: { message, type, param, code } });
    if (mode === 'auth' || !String(req.headers.authorization ?? '').startsWith('Bearer sk-'))
      return err(401, 'invalid_api_key', 'Incorrect API key provided: sk-…bad. You can find your API key at https://platform.openai.com/account/api-keys.');
    if (mode === 'quota') return err(429, 'insufficient_quota', 'You exceeded your current quota, please check your plan and billing details.', null, 'insufficient_quota');
    if (mode === 'rate') return err(429, 'rate_limit_exceeded', 'Rate limit reached for requests', null, 'requests');
    if (mode === 'model') return err(404, 'model_not_found', `The model \`${String(body.model)}\` does not exist or you do not have access to it.`);
    if (mode === 'server') return err(500, 'server_error', 'The server had an error while processing your request.', null, 'server_error');
    if (mode === 'no-reasoning' && body.reasoning) return err(400, 'unsupported_parameter', "Unsupported parameter: 'reasoning.effort' is not supported with this model.", 'reasoning.effort');
    if (mode === 'hang') return;
    if (body.stream !== true) {
      // Non-streaming answer (import reading of PDFs/photos).
      if (mode === 'blocked') return json(res, 200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'I can’t help with that.' }] }] });
      return json(res, 200, {
        id: 'resp_test',
        status: 'completed',
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: state.reply.openai }] }],
        usage: { input_tokens: 120, output_tokens: 40, total_tokens: 160 },
      });
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    let seq = 0;
    const send = (data: Record<string, unknown>) => res.write(`event: ${String(data.type)}\ndata: ${JSON.stringify({ ...data, sequence_number: seq++ })}\n\n`);
    send({ type: 'response.created', response: { id: 'resp_test', status: 'in_progress', usage: null } });
    const parts = pieces(state.reply.openai);
    if (mode === 'stream-quota') {
      const error = {
        message: 'You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.',
        type: 'insufficient_quota',
        param: null,
        code: 'credit_balance_exhausted',
      };
      send({ type: 'response.in_progress', response: { id: 'resp_test', status: 'in_progress', usage: null } });
      send({ type: 'error', error });
      send({ type: 'response.failed', response: { id: 'resp_test', status: 'failed', error } });
      return res.end();
    }
    if (mode === 'midstream') {
      send({ type: 'response.output_text.delta', item_id: 'msg_test', output_index: 0, content_index: 0, delta: parts[0] });
      send({ type: 'response.failed', response: { id: 'resp_test', status: 'failed', error: { code: 'server_error', message: 'The model failed to generate a response.' } } });
      return res.end();
    }
    for (const delta of parts) send({ type: 'response.output_text.delta', item_id: 'msg_test', output_index: 0, content_index: 0, delta });
    send({ type: 'response.output_text.done', item_id: 'msg_test', output_index: 0, content_index: 0, text: state.reply.openai });
    send({ type: 'response.completed', response: { id: 'resp_test', status: 'completed', usage: { input_tokens: 20, output_tokens: 7, total_tokens: 27 } } });
    res.end();
  };

  /** Google keys: the classic «AIza…» and AI Studio's newer «auth keys» «AQ.…» (both work with x-goog-api-key). */
  const googleKey = (req: IncomingMessage) => /^(AIza|AQ\.)/.test(String(req.headers['x-goog-api-key'] ?? ''));

  /** Gemini without streaming (import reading): the same failures, one JSON answer. */
  const geminiOnce = (req: IncomingMessage, res: ServerResponse, model: string) => {
    const mode = state.mode.gemini;
    const err = (code: number, status: string, message: string) => json(res, code, { error: { code, message, status } });
    if (mode === 'auth' || !googleKey(req)) return err(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.');
    const limited = state.freeLimit[model];
    if (limited) return freeTierLimit(res, model, limited);
    if (mode === 'quota' || mode === 'rate') return err(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota, please check your plan and billing details.');
    if (mode === 'server') return err(503, 'UNAVAILABLE', 'The model is overloaded. Please try again later.');
    if (mode === 'hang') return;
    if (mode === 'blocked') return json(res, 200, { promptFeedback: { blockReason: 'SAFETY' } });
    return json(res, 200, {
      candidates: [{ content: { role: 'model', parts: [{ text: state.reply.gemini }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 130, candidatesTokenCount: 45 },
    });
  };

  /** Google's real free-tier answer (429 RESOURCE_EXHAUSTED with QuotaFailure, Help and RetryInfo). */
  const freeTierLimit = (res: ServerResponse, model: string, kind: FakeFreeLimit) => {
    const [metric, quotaId, value, delay] =
      kind === 'day'
        ? ['generate_content_free_tier_requests', 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', '250', '19523s']
        : kind === 'zero'
          ? ['generate_content_free_tier_input_token_count', 'GenerateContentInputTokensPerModelPerMinute-FreeTier', '0', '9s']
          : ['generate_content_free_tier_requests', 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '10', '41s'];
    json(res, 429, {
      error: {
        code: 429,
        message: `You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/usage?tab=rate-limit. \n* Quota exceeded for metric: generativelanguage.googleapis.com/${metric}, limit: ${value}, model: ${model}\nPlease retry in ${delay.replace('s', '.236589474s')}.`,
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaMetric: `generativelanguage.googleapis.com/${metric}`, quotaId, quotaDimensions: { location: 'global', model }, quotaValue: value }],
          },
          { '@type': 'type.googleapis.com/google.rpc.Help', links: [{ description: 'Learn more about Gemini API quotas', url: 'https://ai.google.dev/gemini-api/docs/rate-limits' }] },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay },
        ],
      },
    });
  };

  const gemini = (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>, model: string) => {
    const mode = state.mode.gemini;
    const err = (code: number, status: string, message: string, reason?: string) =>
      json(res, code, { error: { code, message, status, ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' }] } : {}) } });
    if (mode === 'auth' || !googleKey(req)) return err(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID');
    if (mode === 'location') return err(400, 'FAILED_PRECONDITION', 'User location is not supported for the API use.');
    if (state.busy[model]) return err(503, 'UNAVAILABLE', 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.');
    const limited = state.freeLimit[model];
    if (limited) return freeTierLimit(res, model, limited);
    if (mode === 'quota') return err(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota, please check your plan and billing details.');
    if (mode === 'rate') return err(429, 'RESOURCE_EXHAUSTED', 'Resource has been exhausted (e.g. check quota).');
    if (mode === 'model') return err(404, 'NOT_FOUND', 'models/unknown is not found for API version v1beta, or is not supported for generateContent.');
    if (mode === 'server') return err(503, 'UNAVAILABLE', 'The model is overloaded. Please try again later.');
    const config = (body.generationConfig ?? {}) as Record<string, unknown>;
    if (mode === 'no-thinking' && config.thinkingConfig) return err(400, 'INVALID_ARGUMENT', 'Thinking level is not supported for this model.');
    if (mode === 'hang') return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    // Real Gemini streams end lines with CRLF.
    const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\r\n\r\n`);
    if (mode === 'blocked') {
      send({ promptFeedback: { blockReason: 'SAFETY' } });
      return res.end();
    }
    send({ candidates: [{ content: { role: 'model', parts: [{ text: 'Avval o‘ylab ko‘raman…', thought: true }] } }] });
    const parts = pieces(state.reply.gemini);
    if (mode === 'midstream') {
      send({ candidates: [{ content: { role: 'model', parts: [{ text: parts[0] }] } }] });
      send({ error: { code: 500, message: 'Internal error encountered.', status: 'INTERNAL' } });
      return res.end();
    }
    parts.forEach((text, i) => {
      const last = i === parts.length - 1;
      send({
        candidates: [{ content: { role: 'model', parts: [{ text }] }, ...(last ? { finishReason: 'STOP' } : {}) }],
        ...(last ? { usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 4, thoughtsTokenCount: 10, totalTokenCount: 29 } } : {}),
      });
    });
    res.end();
  };

  /** Groq: OpenAI-compatible Chat Completions (errors {"error":{message,type,code}}, 429 with retry-after). */
  const groq = (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) => {
    const mode = state.mode.groq;
    const model = String(body.model ?? '');
    const err = (status: number, message: string, type: string, code: string | null, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify({ error: { message, type, ...(code ? { code } : {}) } }));
    };
    if (mode === 'auth' || !String(req.headers.authorization ?? '').startsWith('Bearer gsk_')) return err(401, 'Invalid API Key', 'invalid_request_error', 'invalid_api_key');
    if (mode === 'rate')
      return err(
        429,
        `Rate limit reached for model \`${model}\` in organization \`org_test\` service tier \`on_demand\` on requests per minute (RPM): Limit 30, Used 30, Requested 1. Please try again in 2s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing`,
        'requests',
        'rate_limit_exceeded',
        { 'retry-after': '2' },
      );
    if (mode === 'free-day')
      return err(
        429,
        `Rate limit reached for model \`${model}\` in organization \`org_test\` service tier \`on_demand\` on tokens per day (TPD): Limit 200000, Used 199850, Requested 1200. Please try again in 7m12.5s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing`,
        'tokens',
        'rate_limit_exceeded',
        { 'retry-after': '433' },
      );
    if (mode === 'rate-once') {
      // Limited for a moment, then fine (the next request gets an answer).
      state.mode.groq = 'ok';
      return err(
        429,
        `Rate limit reached for model \`${model}\` in organization \`org_test\` service tier \`on_demand\` on tokens per minute (TPM): Limit 8000, Used 7900, Requested 1100. Please try again in 300ms. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing`,
        'tokens',
        'rate_limit_exceeded',
        { 'retry-after': '1' },
      );
    }
    if (state.groqTpm !== null) {
      const chars = ((body.messages ?? []) as { content?: string }[]).reduce((n, m) => n + String(m.content ?? '').length, 0);
      const requested = Math.ceil(chars / 3) + Number(body.max_completion_tokens ?? 0);
      if (requested > state.groqTpm)
        return err(
          413,
          `Request too large for model \`${model}\` in organization \`org_test\` service tier \`on_demand\` on tokens per minute (TPM): Limit ${state.groqTpm}, Requested ${requested}, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing`,
          'tokens',
          'rate_limit_exceeded',
        );
    }
    if (mode === 'model') return err(404, `The model \`${model}\` does not exist or you do not have access to it.`, 'invalid_request_error', 'model_not_found');
    if (mode === 'server') return err(503, 'Service Unavailable', 'internal_server_error', null);
    if (mode === 'no-reasoning' && (body.reasoning_effort !== undefined || body.include_reasoning !== undefined))
      return err(400, '`reasoning_effort` is not supported with this model', 'invalid_request_error', null);
    if (mode === 'hang') return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const base = { id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 1_793_800_000, model, system_fingerprint: 'fp_test' };
    const send = (choice: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, logprobs: null, ...choice }], ...extra })}\n\n`);
    send({ delta: { role: 'assistant', content: '' }, finish_reason: null }, { x_groq: { id: 'req_test' } });
    if (mode === 'blocked') {
      send({ delta: {}, finish_reason: 'content_filter' });
      res.write('data: [DONE]\n\n');
      return res.end();
    }
    const parts = pieces(state.reply.groq);
    if (mode === 'midstream') {
      send({ delta: { content: parts[0] }, finish_reason: null });
      res.write(`data: ${JSON.stringify({ ...base, choices: [], x_groq: { id: 'req_test', error: 'Internal server error' } })}\n\n`);
      return res.end();
    }
    for (const text of parts) send({ delta: { content: text }, finish_reason: null });
    send(
      { delta: {}, finish_reason: 'stop' },
      { x_groq: { id: 'req_test', usage: { queue_time: 0.01, prompt_tokens: 18, prompt_time: 0.002, completion_tokens: 6, completion_time: 0.01, total_tokens: 24, total_time: 0.012 } } },
    );
    res.write('data: [DONE]\n\n');
    res.end();
  };

  const MODEL_IDS: Record<FakeAiName, string[]> = {
    anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    openai: ['gpt-5.6-luna', 'gpt-5.5'],
    gemini: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'],
    groq: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'],
  };
  const models = (req: IncomingMessage, res: ServerResponse, provider: FakeAiName) => {
    const mode = state.mode[provider];
    const bearer = String(req.headers.authorization ?? '');
    const authed =
      provider === 'anthropic'
        ? String(req.headers['x-api-key'] ?? '').startsWith('sk-ant-')
        : provider === 'gemini'
          ? googleKey(req)
          : provider === 'groq'
            ? bearer.startsWith('Bearer gsk_')
            : bearer.startsWith('Bearer sk-');
    if (provider === 'gemini' && mode === 'location') return json(res, 400, { error: { code: 400, message: 'User location is not supported for the API use.', status: 'FAILED_PRECONDITION' } });
    if (mode === 'auth' || !authed) {
      if (provider === 'gemini')
        return json(res, 400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
      return json(res, 401, { error: { message: 'Invalid API Key', type: 'invalid_request_error', code: 'invalid_api_key' } });
    }
    if (mode === 'server') return json(res, 503, { error: { message: 'Service Unavailable' } });
    if (provider === 'gemini') return json(res, 200, { models: MODEL_IDS.gemini.map((id) => ({ name: `models/${id}`, displayName: id })) });
    return json(res, 200, { object: 'list', data: MODEL_IDS[provider].map((id) => ({ id, object: 'model' })) });
  };

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
      } catch {
        return json(res, 400, { error: { message: 'bad json' } });
      }
      const url = req.url ?? '';
      const path = url.split('?')[0]!;
      const provider: FakeAiName | null = path.startsWith('/anthropic/')
        ? 'anthropic'
        : path.startsWith('/openai/')
          ? 'openai'
          : path.startsWith('/gemini/')
            ? 'gemini'
            : path.startsWith('/groq/')
              ? 'groq'
              : null;
      if (provider && state.delayMs[provider] > 0) await new Promise((r) => setTimeout(r, state.delayMs[provider]));
      if (req.method === 'POST' && path === '/anthropic/v1/messages') {
        state.requests.push({ provider: 'anthropic', path, url, headers: req.headers, body });
        return anthropic(req, res, body);
      }
      if (req.method === 'POST' && path === '/openai/v1/responses') {
        state.requests.push({ provider: 'openai', path, url, headers: req.headers, body });
        return openai(req, res, body);
      }
      const once = /^\/gemini\/v1beta\/models\/([^/:]+):generateContent$/.exec(path);
      if (req.method === 'POST' && once) {
        state.requests.push({ provider: 'gemini', path, url, headers: req.headers, body: { ...body, model: decodeURIComponent(once[1]!) } });
        return geminiOnce(req, res, decodeURIComponent(once[1]!));
      }
      const g = /^\/gemini\/v1beta\/models\/([^/:]+):streamGenerateContent$/.exec(path);
      if (req.method === 'POST' && g) {
        state.requests.push({ provider: 'gemini', path, url, headers: req.headers, body: { ...body, model: decodeURIComponent(g[1]!) } });
        return gemini(req, res, body, decodeURIComponent(g[1]!));
      }
      // Model lists (GET, free): what ./kalit.sh asks to check a key without spending anything.
      if (req.method === 'GET' && provider && /\/models$/.test(path)) {
        state.requests.push({ provider, path, url, headers: req.headers, body: {} });
        return models(req, res, provider);
      }
      if (req.method === 'POST' && path === '/groq/openai/v1/chat/completions') {
        state.requests.push({ provider: 'groq', path, url, headers: req.headers, body });
        return groq(req, res, body);
      }
      json(res, 404, { error: { message: `no route ${req.method} ${path}` } });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const { port: actual } = server.address() as AddressInfo;
  state.url = `http://127.0.0.1:${actual}`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return state;
}
