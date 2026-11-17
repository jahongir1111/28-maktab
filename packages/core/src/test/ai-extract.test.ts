import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { extractWithFallback, type ExtractEntry, type ExtractInput } from '../ai/extract.js';
import { AiProviderError } from '../ai/errors.js';
import { type FakeAi, startFakeAi } from '../testing/fake-ai.js';

/**
 * Reading PDFs and photos for imports: Claude first, then ChatGPT, then Gemini — against a local
 * stand-in that speaks each API's exact format (TEST-ONLY keys; no real service is called).
 */
let fake: FakeAi;
beforeAll(async () => {
  fake = await startFakeAi();
});
afterAll(() => fake.close());

const ROWS = { rows: [{ fullName: '  Abdullayev Anvar ', className: '7-A' }, { fullName: 'Botirova Barno' }], notes: '2-qator sinfi o‘qilmadi' };
beforeEach(() => {
  fake.mode = { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' };
  fake.freeLimit = {};
  fake.requests = [];
  fake.reply = { anthropic: JSON.stringify(ROWS), openai: JSON.stringify(ROWS), gemini: JSON.stringify(ROWS), groq: JSON.stringify(ROWS) };
});

const PDF = Buffer.from('%PDF-1.4 test-only document');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const input = (file: ExtractInput['file'] = { mime: 'application/pdf', data: PDF }): ExtractInput => ({
  kind: 'students',
  columns: [
    { key: 'fullName', title: 'F.I.Sh.', hint: '' },
    { key: 'className', title: 'Sinf', hint: '' },
  ],
  file,
  signal: AbortSignal.timeout(20_000),
});
const chain = (): ExtractEntry[] => [
  { name: 'anthropic', model: 'claude-test-only', apiKey: 'sk-ant-test-only', baseUrl: `${fake.url}/anthropic` },
  { name: 'openai', model: 'gpt-test-only', apiKey: 'sk-test-only', baseUrl: `${fake.url}/openai/v1` },
  { name: 'gemini', model: 'gemini-test-only', apiKey: 'AIza-test-only', baseUrl: `${fake.url}/gemini` },
];

describe('import reading of PDFs and photos', () => {
  it('Claude reads the PDF as a document; rows get exactly the import columns', async () => {
    const res = await extractWithFallback(chain(), input());
    expect(res).toMatchObject({ provider: 'anthropic', model: 'claude-test-only', failed: [], notes: '2-qator sinfi o‘qilmadi' });
    expect(res.rows).toEqual([
      { fullName: 'Abdullayev Anvar', className: '7-A' },
      { fullName: 'Botirova Barno', className: '' },
    ]);
    const sent = fake.requests[0]!.body as { messages: { content: { type: string; source?: { media_type: string } }[] }[] };
    expect(sent.messages[0]!.content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
  });

  it('when Claude fails, ChatGPT reads it (file as input_file, strict JSON schema); the failure is reported', async () => {
    fake.mode.anthropic = 'auth';
    const res = await extractWithFallback(chain(), input());
    expect(res.provider).toBe('openai');
    expect(res.failed).toEqual([{ provider: 'anthropic', message: expect.any(String) }]);
    expect(res.rows[0]).toEqual({ fullName: 'Abdullayev Anvar', className: '7-A' });
    const sent = fake.requests.find((r) => r.provider === 'openai')!.body as {
      store: boolean;
      input: { content: unknown }[];
      text: { format: { type: string; strict: boolean } };
    };
    expect(sent.store).toBe(false);
    expect(sent.text.format).toMatchObject({ type: 'json_schema', strict: true });
    expect(JSON.stringify(sent.input[1]!.content)).toContain('"type":"input_file"');
    expect(JSON.stringify(sent.input[1]!.content)).toContain('data:application/pdf;base64,');
  });

  it('when Claude and ChatGPT fail, Gemini reads a photo (inline image, schema output)', async () => {
    fake.mode.anthropic = 'quota';
    fake.mode.openai = 'server';
    const res = await extractWithFallback(chain(), input({ mime: 'image/png', data: PNG }));
    expect(res.provider).toBe('gemini');
    expect((res.failed ?? []).map((f) => f.provider)).toEqual(['anthropic', 'openai']);
    const sent = fake.requests.find((r) => r.provider === 'gemini')!.body as {
      contents: { parts: { inlineData?: { mimeType: string } }[] }[];
      generationConfig: { responseMimeType: string };
    };
    expect(sent.contents[0]!.parts[0]!.inlineData?.mimeType).toBe('image/png');
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
  });

  it('a photo goes to Claude as an image block and, when Claude fails, to ChatGPT as input_image', async () => {
    const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const claude = await extractWithFallback(chain(), input({ mime: 'image/jpeg', data: JPG }));
    expect(claude.provider).toBe('anthropic');
    const toClaude = fake.requests.find((r) => r.provider === 'anthropic')!.body as { messages: { content: { type: string; source?: { media_type: string } }[] }[] };
    expect(toClaude.messages[0]!.content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg' } });
    fake.requests = [];
    fake.mode.anthropic = 'server';
    const gpt = await extractWithFallback(chain(), input({ mime: 'image/png', data: PNG }));
    expect([gpt.provider, gpt.failed?.map((f) => f.provider)]).toEqual(['openai', ['anthropic']]);
    const toGpt = JSON.stringify((fake.requests.find((r) => r.provider === 'openai')!.body as { input: { content: unknown }[] }).input[1]!.content);
    expect(toGpt).toContain('"type":"input_image"');
    expect(toGpt).toContain('data:image/png;base64,');
  });

  it('the failure reasons are written for the administrator, not the generic «tell the school» line', async () => {
    fake.mode = { anthropic: 'auth', openai: 'ok', gemini: 'ok', groq: 'ok' };
    const res = await extractWithFallback(chain(), input());
    expect(res.failed?.[0]?.message).toMatch(/^API kaliti noto‘g‘ri yoki bekor qilingan/);
    expect(res.failed?.[0]?.message).not.toContain('ma’muriyatiga xabar bering');
  });

  it('when every provider fails, the error names each one — nothing is guessed', async () => {
    fake.mode = { anthropic: 'auth', openai: 'quota', gemini: 'server', groq: 'ok' };
    const err = await extractWithFallback(chain(), input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as Error).message).toMatch(/^Hujjatni hech bir AI o‘qiy olmadi: Claude — .+; ChatGPT — .+; Gemini — .+$/);
  });

  it('no provider configured: a clear message; a refused document is not passed on as data', async () => {
    await expect(extractWithFallback([], input())).rejects.toThrow('PDF va rasmni o‘qish uchun AI sozlanmagan');
    fake.mode = { anthropic: 'auth', openai: 'blocked', gemini: 'blocked', groq: 'ok' };
    await expect(extractWithFallback(chain(), input())).rejects.toThrow('Hujjatni hech bir AI o‘qiy olmadi');
  });

  it('a free Gemini key: when the chosen model’s free limit is used up, the spare free model reads the document', async () => {
    fake.freeLimit = { 'gemini-3.8-flash': 'minute' };
    const free: ExtractEntry[] = [{ name: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AIza-test-only', baseUrl: `${fake.url}/gemini` }];
    const res = await extractWithFallback(free, input());
    expect(res.rows.map((r) => r.fullName)).toEqual(['Abdullayev Anvar', 'Botirova Barno']);
    expect(res.model).toBe('gemini-3.5-flash-lite');
    expect(fake.requests.map((r) => r.body.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    // Both used up for today: one clear free-tier message for the administrator, no third request.
    fake.requests = [];
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    const err = await extractWithFallback(free, input()).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'rate_limit', limit: { freeTier: true, scope: 'day' } });
    expect(fake.requests).toHaveLength(2);
    fake.freeLimit = {};
  });

  it('a broken answer (not JSON) is an error, not empty or partial rows', async () => {
    fake.mode.anthropic = 'auth';
    fake.reply.openai = 'Mana jadval: Abdullayev Anvar, 7-A';
    fake.mode.gemini = 'auth';
    const err = await extractWithFallback(chain(), input()).catch((e: unknown) => e);
    expect((err as Error).message).toContain('ChatGPT — AI javobini o‘qib bo‘lmadi');
  });
});
