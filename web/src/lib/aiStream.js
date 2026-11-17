import { ApiError } from './api';

/**
 * POSTs to a streaming assistant endpoint and dispatches Server-Sent Events.
 * Validation errors (quota, disabled, busy) arrive as normal JSON and are thrown as ApiError.
 * Abort the signal to stop generation — the server keeps what was written so far.
 */
export async function streamAssistant(url, body, handlers, signal) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', 'x-m28-csrf': '1' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ApiError(0, 'network', 'Server bilan aloqa yo‘q. Internetni tekshiring.');
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? `Xatolik (${res.status})`);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    for (let cut = buffer.indexOf('\n\n'); cut >= 0; cut = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      dispatch(block, handlers);
    }
  }
  if (buffer.trim()) dispatch(buffer, handlers);
}

function dispatch(block, h) {
  let event = 'message';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue; // heartbeat comment
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trim();
  }
  if (!data) return;
  let payload;
  try {
    payload = JSON.parse(data);
  } catch {
    return;
  }
  if (event === 'start') h.onStart?.(payload);
  else if (event === 'delta') h.onDelta?.(payload.text);
  else if (event === 'done') h.onDone?.(payload);
  else if (event === 'error') h.onError?.(payload);
}
