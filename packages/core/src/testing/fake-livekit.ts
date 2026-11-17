/**
 * TEST-ONLY local stand-in for a LiveKit server's addresses, for browser end-to-end tests where a real
 * LiveKit server (WebRTC media) cannot run. It checks and records what this platform hands over — it
 * does NOT carry video:
 *   POST /twirp/livekit.RoomService/<Method>  (the website's server: ListRooms for health, DeleteRoom when
 *                                              a lesson or meeting ends) — Bearer token checked
 *   GET  /rtc… with ?access_token=…            (a browser joining a room: the token the website signed
 *                                              for this person and room) — checked, recorded, then the
 *                                              connection is refused, as an unreachable media server
 *   GET  /__test__/calls                       what was received, for other processes
 * A browser therefore shows the room page's honest «could not connect» state.
 */
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { TokenVerifier } from 'livekit-server-sdk';

export type FakeLiveKitCall = {
  kind: 'api' | 'join';
  path: string;
  /** The checked token's claims (null when the token was missing or not signed with the secret). */
  claims: null | { sub?: string; name?: string; metadata?: string; video?: Record<string, unknown> };
  body?: unknown;
  at: string;
};
export type FakeLiveKit = { url: string; wsUrl: string; calls: FakeLiveKitCall[]; close(): Promise<void> };

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export async function startFakeLiveKit(apiKey: string, apiSecret: string, port = 0): Promise<FakeLiveKit> {
  const verifier = new TokenVerifier(apiKey, apiSecret);
  const calls: FakeLiveKitCall[] = [];
  const check = async (token: string | null | undefined) => {
    if (!token) return null;
    try {
      const c = await verifier.verify(token);
      return { sub: c.sub, name: c.name, metadata: c.metadata, video: c.video as Record<string, unknown> | undefined };
    } catch {
      return null;
    }
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/__test__/calls') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ calls }));
    }
    if (req.method === 'POST' && url.pathname.startsWith('/twirp/livekit.RoomService/')) {
      const raw = await body(req);
      const claims = await check(/^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1]);
      calls.push({ kind: 'api', path: url.pathname, claims, body: raw ? JSON.parse(raw) : null, at: new Date().toISOString() });
      if (!claims) {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end('{"code":"unauthenticated","msg":"invalid token"}');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(url.pathname.endsWith('/ListRooms') ? '{"rooms":[]}' : '{}');
    }
    if (url.pathname.startsWith('/rtc')) {
      calls.push({ kind: 'join', path: url.pathname, claims: await check(url.searchParams.get('access_token')), at: new Date().toISOString() });
      res.writeHead(503, { 'content-type': 'text/plain' });
      return res.end('TEST-ONLY stand-in: no media server here');
    }
    res.writeHead(404);
    res.end();
  });
  // A browser's WebSocket join: the token is checked and recorded, then the connection is refused.
  server.on('upgrade', async (req, socket) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    calls.push({ kind: 'join', path: url.pathname, claims: await check(url.searchParams.get('access_token')), at: new Date().toISOString() });
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  const { port: p } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${p}`,
    wsUrl: `ws://127.0.0.1:${p}`,
    calls,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
