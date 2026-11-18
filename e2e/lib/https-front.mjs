/**
 * HTTPS in front of the test server, the way the school's server has it (Caddy, docs/VPS.md). Safari's
 * engine applies the production security rules strictly on plain http — `upgrade-insecure-requests`
 * sends the page's scripts to https, `Secure` cookies are not kept — where Chromium lets «localhost»
 * pass. So WebKit runs (and E2E_HTTPS=1) open the site through this front: a certificate for
 * «localhost» is made for the run (openssl) — or E2E_TLS_CERT / E2E_TLS_KEY name one signed by a test
 * certificate authority the system trusts (CI) — the browser contexts accept it, and requests go on to
 * the http server with `X-Forwarded-Proto: https` (the server trusts its proxy in production).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function startHttpsFront(targetPort, frontPort) {
  const dir = mkdtempSync(join(tmpdir(), 'm28-https-front-'));
  let key = process.env.E2E_TLS_KEY;
  let cert = process.env.E2E_TLS_CERT;
  if (!key || !cert) {
    key = join(dir, 'key.pem');
    cert = join(dir, 'cert.pem');
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', key, '-out', cert],
      { stdio: 'ignore' },
    );
  }
  const forwarded = (req) => ({ ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-for': req.socket.remoteAddress ?? '127.0.0.1' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const upstream = request({ host: '127.0.0.1', port: targetPort, method: req.method, path: req.url, headers: forwarded(req) }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    // The browser went away (a closed page, the live-updates stream): so does the request behind it.
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  // WebSockets pass through as they are.
  server.on('upgrade', (req, socket, head) => {
    const upstream = connect(targetPort, '127.0.0.1', () => {
      const lines = Object.entries(forwarded(req)).map(([k, v]) => `${k}: ${v}`);
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(frontPort, '127.0.0.1', resolve);
  });
  return {
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
