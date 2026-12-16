import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { createUser } from '@m28/core/services/users.js';
import type { Role } from '@m28/core/db/schema.js';
import { PASSWORD } from '@m28/core/testing/db.js';
import { buildApp } from '../app.js';

export { markVerified, PASSWORD, resetData } from '@m28/core/testing/db.js';
export { TEST_JPEG, TEST_PDF } from '@m28/core/testing/fixtures.js';

export async function makeApp() {
  return buildApp({ logger: false });
}

/** A tiny cookie-jar client around fastify.inject (the session cookie and the «known browser» cookie). */
export class Client {
  private jar = new Map<string, string>();
  constructor(private app: FastifyInstance) {}

  /** The Cookie header this client sends (empty when it has none). */
  get cookie(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  /** Replaces every cookie with `header` («a=1; b=2»), or forgets them all with ''. */
  set cookie(header: string) {
    this.jar.clear();
    for (const part of header.split(';')) {
      const i = part.indexOf('=');
      if (i > 0) this.jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    }
  }

  async req(method: string, url: string, body?: unknown, opts: { csrf?: boolean } = {}): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {};
    if (this.jar.size) headers.cookie = this.cookie;
    if (opts.csrf !== false && method !== 'GET') headers['x-m28-csrf'] = '1';
    const res = await this.app.inject({ method: method as 'GET', url, payload: body as object | undefined, headers });
    const set = res.headers['set-cookie'];
    const list = Array.isArray(set) ? set : set ? [set] : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const i = pair?.indexOf('=') ?? -1;
      if (!pair || i <= 0) continue;
      const name = pair.slice(0, i).trim();
      if (/=;|Expires=Thu, 01 Jan 1970/.test(c)) this.jar.delete(name);
      else this.jar.set(name, pair.slice(i + 1));
    }
    return res;
  }
  /** multipart/form-data upload with the session cookie and CSRF header. */
  async upload(url: string, fields: Record<string, string>, files: { field?: string; name: string; type?: string; data: Buffer }[]): Promise<LightMyRequestResponse> {
    const boundary = `----m28test${Math.random().toString(16).slice(2)}`;
    const chunks: Buffer[] = [];
    for (const [k, v] of Object.entries(fields)) chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    for (const f of files) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.field ?? 'file'}"; filename="${f.name}"\r\nContent-Type: ${f.type ?? 'application/octet-stream'}\r\n\r\n`));
      chunks.push(f.data, Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    const headers: Record<string, string> = { 'content-type': `multipart/form-data; boundary=${boundary}`, 'x-m28-csrf': '1' };
    if (this.cookie) headers.cookie = this.cookie;
    return this.app.inject({ method: 'POST', url, payload: Buffer.concat(chunks), headers });
  }
  get = (url: string) => this.req('GET', url);
  post = (url: string, body?: unknown) => this.req('POST', url, body ?? {});
  patch = (url: string, body?: unknown) => this.req('PATCH', url, body ?? {});
  put = (url: string, body?: unknown) => this.req('PUT', url, body ?? {});
  del = (url: string) => this.req('DELETE', url);
}

/** Creates a TEST-ONLY user with a known password (mustChangePassword=false) and returns a logged-in client. */
export async function userClient(app: FastifyInstance, role: Role, login: string, extra: { classId?: string; fullName?: string } = {}) {
  const { user } = await createUser(null, { role, login, fullName: extra.fullName ?? `Test ${role} ${login}`, password: PASSWORD, classId: extra.classId });
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login, password: PASSWORD });
  if (res.statusCode !== 200) throw new Error(`login failed for ${login}: ${res.body}`);
  return { client: c, user };
}

export const json = <T = any>(res: LightMyRequestResponse) => res.json() as T;

/**
 * The platform owner (SUPER_ADMIN), signed in — created on first use (applyPlatformOwner keeps one owner; the same
 * login and password are «unchanged» afterwards). TEST-ONLY password. Premium, payments, tariffs and AI providers
 * are the owner's since 2026-12-15.
 */
export const OWNER_PASSWORD = 'TestOnly-Owner-2026';
export async function ownerClient(app: FastifyInstance, login = 'platforma') {
  const applied = await applyPlatformOwner({ login, password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created' && applied.status !== 'unchanged') throw new Error(`owner: ${applied.status}`);
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login, password: OWNER_PASSWORD });
  if (res.statusCode !== 200) throw new Error(`owner login failed: ${res.body}`);
  const me = json(await c.get('/api/auth/me')).user as { id: string };
  return { client: c, user: me };
}
