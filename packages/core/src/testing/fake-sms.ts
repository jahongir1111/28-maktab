/**
 * TEST-ONLY local stand-in for the Eskiz.uz SMS API (notify.eskiz.uz/api), speaking its wire format:
 *   POST /api/auth/login        email, password (form)            → { data: { token } }
 *   POST /api/message/sms/send  Bearer; mobile_phone, message, from → { id, status: "waiting" }
 *   GET  /api/user/get-limit    Bearer                              → { data: { balance } }
 * Messages are kept in `messages` (also GET /__test__/messages for other processes), so a test reads
 * the code the way a person reads their SMS.
 * Failures are switchable (wrong password, unmoderated text, no balance, outage, expired token).
 */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeSmsMode = 'ok' | 'auth' | 'template' | 'balance' | 'server' | 'expire-token';
export type FakeSms = {
  /** Base URL to use as ESKIZ_BASE_URL. */
  url: string;
  mode: FakeSmsMode;
  email: string;
  password: string;
  balance: number;
  messages: { phone: string; text: string; from: string; at: Date }[];
  logins: number;
  /** The last 6-digit code sent to a phone, as the person would read it. */
  lastCode(phone: string): string | null;
  close(): Promise<void>;
};

async function form(req: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

export async function startFakeSms(port = 0, credentials = { email: 'test-only@example.com', password: 'test-only-eskiz-password' }): Promise<FakeSms> {
  const tokens = new Set<string>();
  const state: FakeSms = {
    url: '',
    mode: 'ok',
    email: credentials.email,
    password: credentials.password,
    balance: 50_000,
    messages: [],
    logins: 0,
    lastCode(phone: string) {
      const m = [...this.messages].reverse().find((x) => x.phone === phone);
      return m ? (/\b(\d{6})\b/.exec(m.text)?.[1] ?? null) : null;
    },
    close: async () => undefined,
  };
  const send = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const server = createServer(async (req, res) => {
    const path = (req.url ?? '').split('?')[0];
    // Test helper for other processes (browser end-to-end tests): the messages "received" so far.
    if (req.method === 'GET' && path === '/__test__/messages') return send(res, 200, { messages: state.messages });
    const bearer = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    if (req.method === 'POST' && path === '/api/auth/login') {
      const f = await form(req);
      if (state.mode === 'auth' || f.email !== state.email || f.password !== state.password) return send(res, 401, { message: 'Invalid email or password', status: 'error' });
      const token = `test-only-token-${randomUUID()}`;
      tokens.add(token);
      state.logins++;
      return send(res, 200, { message: 'token_generated', data: { token }, token_type: 'bearer' });
    }
    if (!bearer || !tokens.has(bearer)) return send(res, 401, { message: 'Unauthorized', status: 'error' });
    if (state.mode === 'expire-token') {
      // The token expired: the client must sign in again (only once).
      tokens.delete(bearer);
      state.mode = 'ok';
      return send(res, 401, { message: 'Token expired', status: 'error' });
    }
    if (req.method === 'GET' && path === '/api/user/get-limit') return send(res, 200, { status: 'success', data: { balance: state.balance } });
    if (req.method === 'POST' && path === '/api/message/sms/send') {
      const f = await form(req);
      if (state.mode === 'template') return send(res, 400, { message: 'This text has not passed moderation (template is not approved)', status: 'error' });
      if (state.mode === 'balance') return send(res, 400, { message: 'Insufficient balance', status: 'error' });
      if (state.mode === 'server') return send(res, 503, { message: 'Service unavailable', status: 'error' });
      if (!/^998\d{9}$/.test(f.mobile_phone ?? '')) return send(res, 422, { message: 'mobile_phone is invalid', status: 'error' });
      state.messages.push({ phone: f.mobile_phone!, text: f.message ?? '', from: f.from ?? '', at: new Date() });
      return send(res, 200, { id: randomUUID(), message: 'Waiting for SMS provider', status: 'waiting' });
    }
    send(res, 404, { message: `no route ${req.method} ${path}` });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return state;
}
