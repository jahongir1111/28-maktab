/**
 * Reading a table from a PDF or a photo with Claude (imports). Separate from the chat provider so
 * that anthropic.ts stays free of settings (the `npm run tekshir` check imports it on its own).
 */
import Anthropic from '@anthropic-ai/sdk';
import { translate } from './anthropic.js';
import { AiProviderError } from './errors.js';
import { extractionPrompt, extractionSchema, rowsFromJson, type ExtractInput, type ExtractResult } from './extract-format.js';

/**
 * Table extraction from a PDF or a photo with structured output (JSON schema), streamed so long
 * documents never hit the non-streaming time limit. Returns the parsed rows; nothing is guessed:
 * a refusal or a cut-off answer is reported as an error instead of partial data.
 */
export async function anthropicExtract(apiKey: string, model: string, input: ExtractInput, baseUrl?: string): Promise<ExtractResult> {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 10 * 60_000, ...(baseUrl ? { baseURL: baseUrl } : {}) });
  const { system, instruction } = extractionPrompt(input);
  const data = input.file.data.toString('base64');
  const source =
    input.file.mime === 'application/pdf'
      ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } as const)
      : ({ type: 'image', source: { type: 'base64', media_type: input.file.mime, data } } as const);
  try {
    const stream = client.messages.stream(
      {
        model,
        max_tokens: 32_000,
        system,
        messages: [{ role: 'user', content: [source, { type: 'text', text: instruction }] }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: extractionSchema(input.columns) as unknown as Record<string, unknown> } },
      },
      { signal: input.signal },
    );
    const final = await stream.finalMessage();
    if (final.stop_reason === 'max_tokens') throw new AiProviderError('bad_request', 'Hujjat juda katta. Uni qismlarga bo‘lib yoki Excel ko‘rinishida yuboring.');
    if (final.stop_reason === 'refusal') throw new AiProviderError('bad_request', 'Hujjatni o‘qib bo‘lmadi.');
    const text = final.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const { rows, notes } = rowsFromJson(JSON.parse(text), input.columns);
    return { rows, notes, model, inputTokens: final.usage.input_tokens ?? null, outputTokens: final.usage.output_tokens ?? null };
  } catch (err) {
    if (err instanceof AiProviderError) throw err;
    if (err instanceof SyntaxError) throw new AiProviderError('failed', 'AI javobini o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
    throw translate(err);
  }
}
