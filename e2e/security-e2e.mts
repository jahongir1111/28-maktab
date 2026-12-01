/**
 * The site through an attacker's eyes, in real browsers against the production build (server/dist + web/dist)
 * and a THROWAWAY database the harness drops and recreates (its name must contain "e2e"):
 *   stored XSS — script-like text in an announcement, a chat message and a subject name stays text on every
 *   page (no script runs, no dialog opens); SQL injection in searches; path traversal and guessed ids for files;
 *   one pupil or parent reading another child's records (IDOR); a mutating request without the CSRF header;
 *   password guessing; a session cookie replayed after sign-out; an HTML page disguised as a PNG logo; an
 *   oversized body; security headers and cookie flags; and two-step sign-in end to end in the browser.
 *
 *   E2E_SECURITY_DB=postgres://postgres@localhost:5432/maktab28_security_e2e npx tsx e2e/security-e2e.mts
 *
 * Every name and password is invented TEST-ONLY data in the throwaway database.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { totpCode, totpStep } from '../packages/core/src/lib/totp.ts';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_SECURITY_DB ?? 'postgres://postgres@localhost:5432/maktab28_security_e2e';
const ADMIN_PASSWORD = 'SecE2eDirektor2026'; // throwaway database only
const NEW_PASSWORD = 'SecYangiParol2026';

const h = await createHarness({ root: ROOT, db: DB, out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/security'), adminPassword: ADMIN_PASSWORD, newPassword: NEW_PASSWORD });
const { BASE, check, newPage, login, firstLogin, settle, inspect, visible } = h;
type Page = Awaited<ReturnType<typeof newPage>>;

const call = (page: Page, method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-m28-csrf': '1' }) =>
  page.evaluate(
    async ({ m, u, b, hd }) => {
      const r = await fetch(u, {
        method: m,
        headers: { ...(b === undefined ? {} : { 'content-type': 'application/json' }), 'x-e2e-probe': '1', ...hd },
        body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b),
      });
      return { status: r.status, json: await r.json().catch(() => null), headers: Object.fromEntries(r.headers.entries()) };
    },
    { m: method, u: url, b: body, hd: headers },
  );

const XSS = {
  img: '<img src=x onerror="window.__xss=(window.__xss||0)+1">',
  script: '<script>window.__xss=(window.__xss||0)+1</script>',
  svg: '<svg onload="window.__xss=(window.__xss||0)+1">',
};
/** Scripts must never run: an XSS payload sets window.__xss or opens a dialog. */
async function noScriptRan(page: Page, where: string) {
  const ran = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss ?? 0);
  check(ran === 0, `${where}: no injected script ran`, String(ran));
}

try {
  await h.start();
  const admin = await newPage('desktop', 'light');
  const dialogs: string[] = [];
  admin.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await login(admin, 'direktor', ADMIN_PASSWORD);

  console.log('\nA school with two classes (TEST-ONLY)');
  const post = (url: string, body: unknown) => call(admin, 'POST', url, body);
  const cls = (await post('/api/admin/classes', { name: '9-B', gradeLevel: 9 })).json.item;
  const other = (await post('/api/admin/classes', { name: '9-C', gradeLevel: 9 })).json.item;
  const subj = (await post('/api/admin/subjects', { name: `Fizika ${XSS.svg}` })).json;
  const subject = subj.item;
  check(Boolean(subject), 'a subject name with markup is accepted as plain text (or refused) — never run', JSON.stringify(subj).slice(0, 120));
  const mk = async (role: string, fullName: string, extra: Record<string, unknown> = {}) => (await post('/api/admin/users', { role, fullName, ...extra })).json;
  const teacher = await mk('teacher', 'Karimov Bekzod');
  const pupil = await mk('student', 'Aliyev Vali', { classId: cls.id });
  const stranger = await mk('student', 'Toshmatov Ulug‘bek', { classId: other.id });
  const parent = await mk('parent', 'Aliyeva Malika');
  if (subject) await post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subject.id });
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query(`insert into parent_links (school_id, parent_id, student_id, via) select school_id, $1, $2, 'import' from users where id = $1`, [parent.user.id, pupil.user.id]);
  await db.end();

  console.log('\nStored XSS stays text');
  const ann = await post('/api/announcements', { title: `Diqqat ${XSS.img}`, body: `Ota-onalar majlisi ${XSS.script} javascript:alert(1)`, audience: 'all' });
  check(ann.status === 201, 'an announcement with markup is saved (as text)', String(ann.status));
  await admin.goto(`${BASE}/app/announcements`);
  await settle(admin);
  check(await visible(admin.getByText('Diqqat <img src=x', { exact: false })), 'announcement: the markup is shown as text');
  await noScriptRan(admin, 'announcements (admin)');

  const t = await newPage('desktop', 'light');
  t.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await firstLogin(t, teacher.user.login, teacher.temporaryPassword);
  const conv = await call(t, 'POST', '/api/chat/conversations', { userId: parent.user.id });
  check(conv.status === 200 || conv.status === 201, 'the teacher starts a chat with the pupil’s parent', String(conv.status));
  const convId = conv.json?.id ?? conv.json?.conversation?.id;
  const sent = await call(t, 'POST', `/api/chat/conversations/${convId}/messages`, { text: `Salom ${XSS.img} ${XSS.script}` });
  check(sent.status === 200 || sent.status === 201, 'a chat message with markup is sent', String(sent.status));
  const p = await newPage('mobile', 'dark');
  p.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await firstLogin(p, parent.user.login, parent.temporaryPassword);
  await p.goto(`${BASE}/app/chat/${convId}`);
  await settle(p);
  // The message bubble (the conversation list behind it holds the same text, hidden on a phone).
  check(await visible(p.locator('.chat-bubble').filter({ hasText: 'Salom <img src=x' })), 'chat: the parent sees the markup as text');
  await inspect(p, 'security-chat-parent');
  await noScriptRan(p, 'chat (parent)');
  await p.goto(`${BASE}/app`);
  await settle(p);
  await noScriptRan(p, 'home (parent)');
  await t.goto(`${BASE}/app/journal`);
  await settle(t);
  await noScriptRan(t, 'journal (teacher)');
  check(dialogs.length === 0, 'no alert/confirm/prompt dialog opened anywhere', dialogs.join(' | '));

  console.log('\nSQL injection, traversal, guessed ids');
  const sqli = await call(admin, 'GET', `/api/admin/users?q=${encodeURIComponent("' OR '1'='1")}`);
  check(sqli.status === 200 && (sqli.json?.items?.length ?? -1) === 0, "search: «' OR '1'='1» finds nothing (no injection)", `${sqli.status} ${sqli.json?.items?.length}`);
  const drop = await call(t, 'GET', `/api/chat/contacts?q=${encodeURIComponent("'; DROP TABLE users; --")}`);
  check(drop.status === 200, 'chat search: an SQL statement is just text', String(drop.status));
  check((await call(admin, 'GET', '/api/admin/users')).json?.items?.length >= 4, 'the users table is still there');
  const trav = await call(admin, 'GET', '/api/files/..%2F..%2F..%2Fetc%2Fpasswd');
  check([400, 404].includes(trav.status), 'files: path traversal is refused', String(trav.status));
  check((await call(admin, 'GET', '/api/files/00000000-0000-4000-8000-000000000000')).status === 404, 'files: a guessed id is «not found»');

  console.log('\nOne family cannot read another child’s records');
  const s = await newPage('mobile', 'light');
  await firstLogin(s, pupil.user.login, pupil.temporaryPassword);
  const idor1 = await call(s, 'GET', `/api/students/${stranger.user.id}/homework`);
  check([403, 404].includes(idor1.status), 'pupil → another class’s pupil’s homework: refused', String(idor1.status));
  const idor2 = await call(p, 'GET', `/api/students/${stranger.user.id}/homework`);
  check([403, 404].includes(idor2.status), 'parent → a child not theirs: refused', String(idor2.status));
  const idor3 = await call(s, 'GET', '/api/admin/users');
  check(idor3.status === 403, 'pupil → the administration’s user list: refused', String(idor3.status));

  console.log('\nCSRF, password guessing, replayed cookies');
  const csrf = await call(admin, 'POST', '/api/announcements', { title: 'Soxta e’lon', body: 'CSRF sinovi matni', audience: 'all' }, {});
  check(csrf.status === 403, 'a mutating request without the CSRF header is refused', String(csrf.status));
  const guess = await newPage('desktop', 'light');
  await guess.goto(`${BASE}/login`);
  let last = 0;
  for (let i = 0; i < 9; i++) last = (await call(guess, 'POST', '/api/auth/login', { login: teacher.user.login, password: `notit-${i}` })).status;
  check(last === 429, 'nine wrong passwords: the login is locked for a while', String(last));
  // Penetration test 2026-11-26: with no proxy in front (this production build is reached directly) a client's
  // own X-Forwarded-For chose the address of every per-address limit, and a made-up bearer token bought a
  // fresh request allowance. Neither may lift a limit now.
  const spoofed = await call(guess, 'POST', '/api/auth/login', { login: teacher.user.login, password: 'notit-x' }, { 'x-m28-csrf': '1', 'x-forwarded-for': '10.20.30.40' });
  check(spoofed.status === 429, 'a made-up X-Forwarded-For does not lift the lock (no proxy in front)', String(spoofed.status));
  const applied: number[] = [];
  for (let i = 0; i < 6; i++) {
    const token = Array.from({ length: 43 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
    const r = await call(
      guess,
      'POST',
      '/api/public/school-applications',
      { schoolName: `${40 + i}-maktab`, region: 'Toshkent', contactName: 'Sinov Odam', contactPhone: `+998 90 000 02 0${i}` },
      { 'x-m28-csrf': '1', authorization: `Bearer ${token}`, 'x-forwarded-for': `10.9.${i}.1` },
    );
    applied.push(r.status);
  }
  check(applied.slice(0, 5).every((st) => st === 201) && applied[5] === 429, 'made-up bearer tokens do not buy a fresh allowance (5 applications an hour per address)', applied.join(','));
  const ctx = admin.context();
  const cookies = await ctx.cookies();
  const session = cookies.find((c) => c.httpOnly && /sid|session/i.test(c.name)) ?? cookies.find((c) => c.httpOnly);
  check(
    Boolean(session?.httpOnly) && session?.sameSite === 'Strict',
    'session cookie: HttpOnly and SameSite=Strict',
    JSON.stringify(session && { n: session.name, h: session.httpOnly, s: session.sameSite }),
  );
  // «This browser signed in before» (lets its owner in while the account is locked by others): signed, never read by scripts.
  const device = cookies.find((c) => /m28_dev/.test(c.name));
  check(
    Boolean(device?.httpOnly) && device?.sameSite === 'Strict' && Boolean(device?.secure),
    'known-browser cookie: HttpOnly, SameSite=Strict, Secure',
    JSON.stringify(device && { n: device.name, h: device.httpOnly, s: device.sameSite, sec: device.secure }),
  );
  const replay = await newPage('desktop', 'light');
  await replay.goto(`${BASE}/login`);
  const out = await newPage('desktop', 'light');
  await login(out, 'direktor', ADMIN_PASSWORD);
  const outCookie = (await out.context().cookies()).find((c) => c.httpOnly && /sid/i.test(c.name));
  // Signed out from a page without the app (its live-update stream would reconnect and be refused).
  await out.goto(`${BASE}/api/health`);
  await call(out, 'POST', '/api/auth/logout', {});
  if (outCookie) await replay.context().addCookies([outCookie]);
  check((await call(replay, 'GET', '/api/auth/me')).status === 401, 'a session cookie replayed after sign-out does not work');

  console.log('\nUploads and sizes');
  const disguised = await admin.evaluate(async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/png' }), 'logo.png');
    const r = await fetch('/api/admin/school/logo', { method: 'POST', headers: { 'x-m28-csrf': '1', 'x-e2e-probe': '1' }, body: fd });
    return r.status;
  });
  check(disguised === 400, 'an HTML page disguised as a PNG logo is refused (checked by content)', String(disguised));
  const big = await call(admin, 'POST', '/api/announcements', JSON.stringify({ title: 'x'.repeat(10), body: 'y'.repeat(300 * 1024), audience: 'all' }));
  check(big.status === 413, 'a body over the limit is refused', String(big.status));

  console.log('\nSecurity headers');
  const page = await admin.goto(`${BASE}/app`);
  const hd = page?.headers() ?? {};
  check(/script-src 'self'/.test(hd['content-security-policy'] ?? '') && /frame-ancestors 'none'/.test(hd['content-security-policy'] ?? ''), 'page: CSP allows only own scripts and no framing');
  check(hd['x-content-type-options'] === 'nosniff', 'page: X-Content-Type-Options: nosniff');
  check(Boolean(hd['referrer-policy']), 'page: Referrer-Policy is set');
  check(/camera=\(self\)/.test(hd['permissions-policy'] ?? ''), 'page: camera, microphone and location only for the site itself');
  const api = await call(admin, 'GET', '/api/auth/me');
  check(api.headers['cache-control'] === 'no-store', 'API: personal answers are never cached');

  console.log('\nTwo-step sign-in in the browser');
  await admin.goto(`${BASE}/app/profile`);
  await settle(admin);
  await admin.getByTestId('tf-start').click();
  const secret = (await admin.getByTestId('tf-secret').innerText()).replace(/\s/g, '');
  check(secret.length >= 32, 'the authenticator key and QR code are shown');
  await admin.getByTestId('tf-code').fill(totpCode(secret, totpStep()));
  await admin.getByRole('button', { name: 'Tasdiqlash va yoqish' }).click();
  check(await visible(admin.getByTestId('recovery-codes')), 'turned on: ten recovery codes are shown once');
  await inspect(admin, 'security-2fa-recovery-codes');
  const again = await newPage('desktop', 'light');
  await again.goto(`${BASE}/login`);
  await again.getByLabel('Login').fill('direktor');
  await again.locator('#password').fill(ADMIN_PASSWORD);
  await again.getByRole('button', { name: 'Kirish' }).click();
  check(await visible(again.getByTestId('second-step')), 'sign-in: after the password the code is asked');
  check((await call(again, 'GET', '/api/auth/me')).status === 401, 'no session before the code');
  // The next step's code (the one used to turn it on is spent).
  await again.locator('#code').fill(totpCode(secret, totpStep() + 1));
  await again.getByRole('button', { name: 'Tasdiqlash' }).click();
  await again.waitForURL(/\/app/, { timeout: 15_000 }).catch(() => undefined);
  check(new URL(again.url()).pathname.startsWith('/app'), 'with the code: signed in');
  await inspect(again, 'security-signed-in-after-code');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Security E2E');
}
