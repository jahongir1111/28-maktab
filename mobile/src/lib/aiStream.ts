import { fetch as expoFetch } from 'expo/fetch';
import { ApiError, authHeaders } from './api';
import { apiUrl } from './config';
import type { AiConversation, AiMessage } from './types';

export type StreamHandlers = {
  onStart?: (d: { conversation: Pick<AiConversation, 'id' | 'title'>; userMessage: AiMessage | null }) => void;
  onDelta?: (text: string) => void;
  onDone?: (d: { message: AiMessage }) => void;
  onError?: (d: { code: string; message: string; messageId: string | null }) => void;
};

/**
 * Streams an assistant reply (Server-Sent Events). `expo/fetch` gives a readable body on
 * iOS/Android; on the web it is the browser fetch. Abort the signal to stop generation.
 */
export async function streamAssistant(path: string, body: unknown, h: StreamHandlers, signal: AbortSignal): Promise<void> {
  let res: Awaited<ReturnType<typeof expoFetch>>;
  try {
    res = await expoFetch(`${apiUrl()}${path}`, {
      method: 'POST',
      headers: { ...authHeaders('POST'), 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ApiError(0, 'network', 'Server bilan aloqa yo‘q. Internetni tekshiring.');
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? `Xatolik (${res.status})`);
  }
  const reader = res.body.getReader();
  const decode = utf8Decoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decode(value);
    for (let cut = buffer.indexOf('\n\n'); cut >= 0; cut = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      dispatch(block, h);
    }
  }
  if (buffer.trim()) dispatch(buffer, h);
}

function dispatch(block: string, h: StreamHandlers) {
  let event = 'message';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trim();
  }
  if (!data) return;
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return;
  }
  if (event === 'start') h.onStart?.(payload as Parameters<NonNullable<StreamHandlers['onStart']>>[0]);
  else if (event === 'delta') h.onDelta?.((payload as { text: string }).text);
  else if (event === 'done') h.onDone?.(payload as { message: AiMessage });
  else if (event === 'error') h.onError?.(payload as { code: string; message: string; messageId: string | null });
}

/** Incremental UTF-8 decoder (uses TextDecoder when the JS engine provides it). */
export function utf8Decoder(): (chunk: Uint8Array) => string {
  if (typeof TextDecoder !== 'undefined') {
    const d = new TextDecoder('utf-8');
    return (chunk) => d.decode(chunk, { stream: true });
  }
  let pending: number[] = [];
  return (chunk) => {
    const bytes = pending.concat(Array.from(chunk));
    pending = [];
    let out = '';
    let i = 0;
    while (i < bytes.length) {
      const b = bytes[i]!;
      const need = b < 0x80 ? 1 : b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
      if (i + need > bytes.length) {
        pending = bytes.slice(i); // wait for the rest of this character
        break;
      }
      let cp = need === 1 ? b : b & (0xff >> (need + 1));
      for (let k = 1; k < need; k++) cp = (cp << 6) | (bytes[i + k]! & 0x3f);
      out += String.fromCodePoint(cp);
      i += need;
    }
    return out;
  };
}
