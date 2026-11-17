import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { pool } from '@m28/core/db/index.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { every } from '@m28/core/services/reminders.js';
import { schoolToday } from '@m28/core/lib/time.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * Live updates over a real connection (Server-Sent Events) and error monitoring.
 * TEST-ONLY accounts; the server listens on a random local port.
 */
let app: FastifyInstance;
let base = '';
beforeAll(async () => {
  app = await makeApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

type Stream = { events: { event: string; data: any }[]; status: number; close: () => void; ended: Promise<void> };

/** Opens /api/events with a session cookie and collects the events. */
async function openStream(cookie: string): Promise<Stream> {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events`, { headers: { cookie, accept: 'text/event-stream' }, signal: ctrl.signal });
  const events: Stream['events'] = [];
  const stream: Stream = { events, status: res.status, close: () => ctrl.abort(), ended: Promise.resolve() };
  if (!res.body) return stream;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  stream.ended = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += dec.decode(value, { stream: true });
        for (let cut = buf.indexOf('\n\n'); cut >= 0; cut = buf.indexOf('\n\n')) {
          const block = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
        }
      }
    } catch {
      // aborted
    }
  })();
  return stream;
}

async function until<T>(get: () => T | undefined | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('live updates (Server-Sent Events)', () => {
  it('a grade reaches the parent’s open page at once; nobody else gets it; signing out ends the stream', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const cls = json(await admin.client.post('/api/admin/classes', { name: '7-a', gradeLevel: 7 })).item;
    const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Fizika' })).item;
    const teacher = await userClient(app, 'teacher', 'teacher1');
    const student = await userClient(app, 'student', 'student1', { classId: cls.id });
    const parent = await userClient(app, 'parent', 'parent1');
    const outsider = await userClient(app, 'parent', 'parent2');
    const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
    await markVerified(parent.user.id, student.user.id);
    const { code } = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`));
    expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);

    const anon = await fetch(`${base}/api/events`);
    expect(anon.status).toBe(401);
    const p = await openStream(parent.client.cookie);
    const o = await openStream(outsider.client.cookie);
    try {
      expect(p.status).toBe(200);
      await until(() => p.events.find((e) => e.event === 'ready'));
      await until(() => o.events.find((e) => e.event === 'ready'));

      expect((await teacher.client.post('/api/teacher/grades', { assignmentId: ta.id, gradedOn: schoolToday(), entries: [{ studentId: student.user.id, value: 5 }] })).statusCode).toBe(201);
      const got = await until(() => p.events.find((e) => e.event === 'notification'));
      expect(got.data).toMatchObject({ kind: 'grade.new', title: expect.any(String), id: expect.any(String) });
      // Only the id, the kind and the title travel: the page reloads what it is allowed to see.
      expect(Object.keys(got.data).sort()).toEqual(['id', 'kind', 'title']);
      await new Promise((r) => setTimeout(r, 300));
      expect(o.events.filter((e) => e.event === 'notification')).toHaveLength(0);

      // Signing out closes the stream of that session at once.
      await parent.client.post('/api/auth/logout');
      await Promise.race([p.ended, new Promise((_, rej) => setTimeout(() => rej(new Error('stream stayed open')), 4000))]);
    } finally {
      p.close();
      o.close();
    }
  });

  it('closing the server ends open streams (a restart does not hang)', async () => {
    const other = await makeApp();
    await other.listen({ port: 0, host: '127.0.0.1' });
    const url = `http://127.0.0.1:${(other.server.address() as AddressInfo).port}`;
    const parent = await userClient(other, 'parent', 'parent1');
    const res = await fetch(`${url}/api/events`, { headers: { cookie: parent.client.cookie } });
    expect(res.status).toBe(200);
    const reading = res.body?.getReader();
    const started = Date.now();
    await other.close();
    expect(Date.now() - started).toBeLessThan(3000);
    // The stream was ended by the server, not left hanging.
    for (;;) {
      const r = await reading?.read().catch(() => ({ done: true }));
      if (!r || r.done) break;
    }
  });
});

describe('error monitoring', () => {
  it('records errors grouped and cleaned of secrets; the website reports its own; only the director sees them', async () => {
    // The same failure twice from the same place is one row with a counter.
    // The server's own Groq key (TEST-ONLY, from the test settings) glued to a word, so only the
    // known-secrets list — not the key-shape pattern — can find it.
    const fail = () => new Error(`Provider failed with key sk-ant-test-only-secret-key-1234567890 for 998901234567 at postgres://m28:test-only-db-pass@db/x; groq=x${process.env.GROQ_API_KEY}`);
    for (let i = 0; i < 2; i++) await recordError('server', fail(), { path: 'GET /api/x/:id' });
    const anon = await fetch(`${base}/api/client-errors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({ source: 'web', message: 'TypeError: x is undefined', stack: 'TypeError: x is undefined\n    at Grades (assets/index.js:1:200)', url: 'http://site/app/grades?token=abc' }),
    });
    expect(anon.status).toBe(204);

    const admin = await userClient(app, 'admin', 'admin1');
    const m = json(await admin.client.get('/api/admin/monitoring'));
    expect(m.database).toMatchObject({ ok: true });
    expect(m.realtime).toMatchObject({ connections: expect.any(Number) });
    const server = m.recentErrors.find((e: { source: string }) => e.source === 'server');
    expect(server).toMatchObject({ count: 2, path: 'GET /api/x/:id' });
    expect(server.message).not.toContain('sk-ant-test-only-secret-key-1234567890');
    expect(server.message).not.toContain('998901234567');
    expect(server.message).not.toContain('test-only-db-pass');
    expect(server.message).not.toContain(process.env.GROQ_API_KEY!);
    expect(server.message).toContain('Error: Provider failed');
    const web = m.recentErrors.find((e: { source: string }) => e.source === 'web');
    expect(web).toMatchObject({ message: 'TypeError: x is undefined', path: '/app/grades' });

    // Big answers travel compressed when the browser accepts it (slow mobile internet).
    const packed = await app.inject({ method: 'GET', url: '/api/admin/monitoring', headers: { cookie: admin.client.cookie, 'accept-encoding': 'br, gzip' } });
    expect(packed.statusCode).toBe(200);
    expect(packed.headers['content-encoding']).toBe('br');
    expect(packed.rawPayload.length).toBeLessThan(Buffer.byteLength(JSON.stringify(m)));

    expect((await admin.client.post(`/api/admin/monitoring/errors/${server.id}/resolve`)).statusCode).toBe(200);
    expect(json(await admin.client.get('/api/admin/monitoring')).recentErrors.map((e: { id: string }) => e.id)).not.toContain(server.id);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get('/api/admin/monitoring')).statusCode).toBe(403);
  });

  it('shows each background job’s last run and result, the sign-in state and the «Ziyo» queue; a slow job never runs twice at once', async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const stopSlow = every(
      'test-slow',
      20,
      () => {
        calls++;
        return new Promise<void>((r) => {
          release = r;
        });
      },
      { now: true },
    );
    const stopBad = every(
      'test-bad',
      60_000,
      async () => {
        throw new Error('upstream refused key sk-ant-test-only-secret-key-1234567890');
      },
      { now: true },
    );
    await new Promise((r) => setTimeout(r, 150));
    expect(calls).toBe(1); // still running: later ticks were skipped, not stacked
    release();
    await new Promise((r) => setTimeout(r, 10));

    const admin = await userClient(app, 'admin', 'admin1');
    const m = json(await admin.client.get('/api/admin/monitoring'));
    expect(m.auth).toMatchObject({ ok: true, activeAdmins: 1, activeSessions: expect.any(Number) });
    expect(m.auth.activeSessions).toBeGreaterThanOrEqual(1);
    expect(m.aiWorker).toMatchObject({ running: expect.any(Boolean), listening: expect.any(Boolean), active: 0 });
    const slow = m.jobs.find((j: { name: string }) => j.name === 'test-slow');
    expect(slow).toMatchObject({ everyMs: 20, runs: 1, lastError: null });
    expect(slow.lastOkAt).toEqual(expect.any(String));
    const bad = m.jobs.find((j: { name: string }) => j.name === 'test-bad');
    expect(bad).toMatchObject({ runs: 1, lastOkAt: null, lastErrorAt: expect.any(String) });
    expect(bad.lastError).toContain('upstream refused key');
    expect(bad.lastError).not.toContain('sk-ant-test-only-secret-key-1234567890');
    stopSlow();
    stopBad();
    expect(json(await admin.client.get('/api/admin/monitoring')).jobs.map((j: { name: string }) => j.name)).not.toContain('test-bad');
  });
});
