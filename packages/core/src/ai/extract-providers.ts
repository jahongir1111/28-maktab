/**
 * Reading a table from a PDF or a photo with ChatGPT (OpenAI Responses API) or Gemini
 * (generateContent) — the fallbacks of the import reader when Claude cannot answer. Plain fetch,
 * structured JSON output with the same schema and the same rules as Claude: only what is visibly
 * in the document; a cut-off or refused answer is an error, never partial data.
 */
import { AiProviderError, classifyFetchFailure, classifyHttp } from './errors.js';
import { extractionPrompt, extractionSchema, rowsFromJson, type ExtractInput, type ExtractResult } from './extract-format.js';
import { withTimeout } from './types.js';

export type ExtractCall = {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs: number;
  /** Gemini on a free key: the model that reads the document when `model` has used up its free limit (or has none). */
  spareModel?: string | null;
};

const dataUrl = (input: ExtractInput) => `data:${input.file.mime};base64,${input.file.data.toString('base64')}`;

async function post(url: string, headers: Record<string, string>, body: unknown, call: ExtractCall, signal?: AbortSignal): Promise<unknown> {
  const t = withTimeout(signal ?? new AbortController().signal, call.timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: t.signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw classifyFetchFailure(err, t.timedOut());
  }
  const text = await res.text();
  if (!res.ok) throw classifyHttp(res.status, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new AiProviderError('failed', 'AI javobini o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  }
}

function parseRows(text: string, input: ExtractInput) {
  try {
    return rowsFromJson(JSON.parse(text), input.columns);
  } catch {
    throw new AiProviderError('failed', 'AI javobini o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  }
}

type ResponsesAnswer = {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number } | null;
};

/** OpenAI Responses API: the file as input_file (PDF) or input_image, JSON schema output. */
export async function openaiExtract(call: ExtractCall, input: ExtractInput): Promise<ExtractResult> {
  const { system, instruction } = extractionPrompt(input);
  const file = input.file.mime === 'application/pdf' ? { type: 'input_file', filename: 'hujjat.pdf', file_data: dataUrl(input) } : { type: 'input_image', image_url: dataUrl(input) };
  const answer = (await post(
    `${(call.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/responses`,
    { authorization: `Bearer ${call.apiKey}` },
    {
      model: call.model,
      store: false,
      input: [
        { role: 'system', content: system },
        { role: 'user', content: [file, { type: 'input_text', text: instruction }] },
      ],
      text: { format: { type: 'json_schema', name: 'import_rows', strict: true, schema: extractionSchema(input.columns) } },
    },
    call,
    input.signal,
  )) as ResponsesAnswer;
  if (answer.status === 'incomplete') {
    if (answer.incomplete_details?.reason === 'max_output_tokens') throw new AiProviderError('bad_request', 'Hujjat juda katta. Uni qismlarga bo‘lib yoki Excel ko‘rinishida yuboring.');
    throw new AiProviderError('failed', 'Hujjatni o‘qish tugallanmadi. Qayta urinib ko‘ring.');
  }
  if (answer.status === 'failed') throw new AiProviderError('failed', 'Hujjatni o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  const parts = (answer.output ?? []).flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === 'refusal')) throw new AiProviderError('bad_request', 'Hujjatni o‘qib bo‘lmadi.');
  const text = parts.flatMap((p) => (p.type === 'output_text' && p.text ? [p.text] : [])).join('');
  const { rows, notes } = parseRows(text, input);
  return { rows, notes, model: call.model, inputTokens: answer.usage?.input_tokens ?? null, outputTokens: answer.usage?.output_tokens ?? null };
}

type GeminiAnswer = {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  promptFeedback?: { blockReason?: string } | null;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } | null;
};

/** Gemini's schema dialect (an OpenAPI subset): the same shape as the JSON schema, no additionalProperties. */
function geminiSchema(columns: ExtractInput['columns']) {
  return {
    type: 'OBJECT',
    properties: {
      rows: {
        type: 'ARRAY',
        items: { type: 'OBJECT', properties: Object.fromEntries(columns.map((c) => [c.key, { type: 'STRING' }])), required: columns.map((c) => c.key) },
      },
      notes: { type: 'STRING' },
    },
    required: ['rows', 'notes'],
  };
}

/**
 * Gemini generateContent: the file inline, JSON output constrained by a schema. A free-tier limit (or a
 * model without a free tier) hands the document once to the spare free model, as for answers.
 */
export async function geminiExtract(call: ExtractCall, input: ExtractInput): Promise<ExtractResult> {
  try {
    return await geminiExtractOnce(call, input);
  } catch (err) {
    const spare = call.spareModel?.trim();
    if (!spare || spare === call.model || input.signal?.aborted || !(err instanceof AiProviderError) || !(err.limit?.freeTier || err.noFreeTier)) throw err;
    return geminiExtractOnce({ ...call, model: spare }, input);
  }
}

async function geminiExtractOnce(call: ExtractCall, input: ExtractInput): Promise<ExtractResult> {
  const { system, instruction } = extractionPrompt(input);
  const base = (call.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const answer = (await post(
    `${base}/v1beta/models/${encodeURIComponent(call.model)}:generateContent`,
    { 'x-goog-api-key': call.apiKey },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: input.file.mime, data: input.file.data.toString('base64') } }, { text: instruction }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: geminiSchema(input.columns), temperature: 0 },
    },
    call,
    input.signal,
  )) as GeminiAnswer;
  if (answer.promptFeedback?.blockReason) throw new AiProviderError('bad_request', 'Hujjatni o‘qib bo‘lmadi.');
  const c = answer.candidates?.[0];
  if (!c) throw new AiProviderError('failed', 'Hujjatni o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  if (c.finishReason === 'MAX_TOKENS') throw new AiProviderError('bad_request', 'Hujjat juda katta. Uni qismlarga bo‘lib yoki Excel ko‘rinishida yuboring.');
  if (c.finishReason && c.finishReason !== 'STOP') throw new AiProviderError('bad_request', 'Hujjatni o‘qib bo‘lmadi.');
  const text = (c.content?.parts ?? []).map((p) => p.text ?? '').join('');
  const { rows, notes } = parseRows(text, input);
  return { rows, notes, model: call.model, inputTokens: answer.usageMetadata?.promptTokenCount ?? null, outputTokens: answer.usageMetadata?.candidatesTokenCount ?? null };
}
