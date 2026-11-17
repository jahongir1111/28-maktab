/** Server-Sent Events reader for streamed provider answers (fetch response bodies). */

export type SseMessage = { event: string | null; data: string };

/** Yields one message per blank-line-terminated SSE block; comments (": ping") are skipped. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | null = null;
  let data: string[] = [];

  function* takeLines(): Generator<SseMessage> {
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      let line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        if (data.length) yield { event, data: data.join('\n') };
        event = null;
        data = [];
      } else if (!line.startsWith(':')) {
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? '' : line.slice(colon + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
      }
      idx = buffer.indexOf('\n');
    }
  }

  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    yield* takeLines();
  }
  buffer += decoder.decode();
  // The last line may come without a line break, and the last block without a blank line.
  if (buffer) {
    buffer += '\n';
    yield* takeLines();
  }
  if (data.length) yield { event, data: data.join('\n') };
}

/** JSON.parse that returns null instead of throwing. */
export function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
