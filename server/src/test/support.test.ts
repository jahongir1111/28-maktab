import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, notifications, supportMessages } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * «Eng katta administrator bilan aloqa» / Global Support Center (services/support.ts): every school role writes to the
 * platform owner; each person sees only their own tickets (not the director, not another school); the owner sees all,
 * answers, keeps internal notes the writer never sees, sets status and priority (audited); AI only drafts.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
});

const OWNER_PASSWORD = 'TestOnly-Owner-2026';
const CHIEF_PASSWORD = 'TestOnly-NewChief-2026';

async function ownerClient() {
  const applied = await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(applied.status);
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login: 'platforma', password: OWNER_PASSWORD });
  if (res.statusCode !== 200) throw new Error(res.body);
  return c;
}

/** A second, active school (application → approval → activation) and its director, signed in. */
async function secondSchoolAdmin(owner: Client) {
  const applied = await new Client(app).post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67' });
  expect(applied.statusCode, applied.body).toBe(201);
  const { schoolId } = json(await owner.post(`/api/platform/applications/${json(applied).id}/review`, { status: 'approved' })).item;
  const act = await owner.post(`/api/platform/schools/${schoolId}/activate`, { adminFullName: 'Karimov Bek', adminLogin: 'bek.admin' });
  expect(act.statusCode, act.body).toBe(200);
  const c = new Client(app);
  const temporaryPassword = json(act).admin.temporaryPassword;
  expect((await c.post('/api/auth/login', { login: 'bek.admin', password: temporaryPassword })).statusCode).toBe(200);
  expect((await c.post('/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: CHIEF_PASSWORD })).statusCode).toBe(200);
  return c;
}

/** A real 2×2 PNG — TEST-ONLY picture (a «screenshot»). */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.from([0, 200, 30, 30, 200, 30, 30]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
}

const open = (c: Client, kind: string, subject: string, body: string, extra: Record<string, unknown> = {}) => c.post('/api/support/tickets', { kind, subject, body, ...extra });

describe('support: writing to the platform owner', () => {
  it('every school role writes; each sees only their own; the owner sees all, with who and which school', async () => {
    const owner = await ownerClient();
    const student = await userClient(app, 'student', 'oquvchi1');
    const teacher = await userClient(app, 'teacher', 'oqituvchi1');
    const parent = await userClient(app, 'parent', 'otaona1');
    const director = await userClient(app, 'admin', 'direktor1');

    const s = await open(student.client, 'login', 'Parolim ishlamayapti', 'Kecha kirgan edim, bugun parol xato deyapti.');
    expect(s.statusCode, s.body).toBe(201);
    const st = json(s);
    expect(st.ticket).toMatchObject({ kind: 'login', status: 'new', priority: 'normal', role: 'student', onBehalfOfSchool: false });
    expect(st.ticket.number).toBeGreaterThanOrEqual(1001);
    expect(st.messages).toHaveLength(1);
    expect(st.messages[0]).toMatchObject({ fromOwner: false, body: 'Kecha kirgan edim, bugun parol xato deyapti.' });
    expect(st.messages[0]).not.toHaveProperty('internal');
    expect((await open(teacher.client, 'timetable', 'Jadvalda xato', 'Seshanba 3-dars ikki marta chiqyapti.')).statusCode).toBe(201);
    expect((await open(parent.client, 'mobile', 'Ilova', 'Android ilovada baho ko‘rinmayapti.')).statusCode).toBe(201);
    const d = await open(director.client, 'feature', 'Maktab nomidan taklif', 'Davomat hisobotini Excel’da olish kerak.', { onBehalfOfSchool: true });
    expect(d.statusCode, d.body).toBe(201);
    expect(json(d).ticket.onBehalfOfSchool).toBe(true);
    // Only a director writes in the school's name.
    expect(json(await open(teacher.client, 'other', 'Maktab nomidan', 'Sinov', { onBehalfOfSchool: true })).error.code).toBe('on_behalf');

    // Each sees only their own — the director does not see the others' tickets either.
    expect(json(await student.client.get('/api/support/tickets')).items.map((t: { subject: string }) => t.subject)).toEqual(['Parolim ishlamayapti']);
    expect(json(await director.client.get('/api/support/tickets')).items).toHaveLength(1);
    expect((await director.client.get(`/api/support/tickets/${st.ticket.id}`)).statusCode).toBe(404);
    expect((await teacher.client.post(`/api/support/tickets/${st.ticket.id}/messages`, { body: 'men ham' })).statusCode).toBe(404);

    // The owner: every ticket, with the writer's name, role and school; tabs counted.
    const list = json(await owner.get('/api/platform/support/tickets'));
    expect(list.items).toHaveLength(4);
    expect(list.counts.new).toBe(4);
    const mine = list.items.find((t: { id: string }) => t.id === st.ticket.id);
    expect(mine).toMatchObject({ userName: expect.any(String), role: 'student', schoolName: expect.any(String), unread: 1 });
    expect(json(await owner.get('/api/platform/support/tickets?kind=feature')).items).toHaveLength(1);
    expect(json(await owner.get(`/api/platform/support/tickets?q=%23${st.ticket.number}`)).items.map((t: { id: string }) => t.id)).toEqual([st.ticket.id]);
    expect(json(await owner.get('/api/platform/support/tickets?q=jadvalda')).items).toHaveLength(1);
    expect(json(await owner.get(`/api/platform/support/tickets?q=${student.user.id}`)).items).toHaveLength(1);

    // The owner was told (a platform notification per new ticket).
    const told = await asPlatform(() => db.select().from(notifications).where(eq(notifications.kind, 'support.new')));
    expect(told).toHaveLength(4);
  });

  it('the owner answers: the writer is notified and sees it; internal notes stay with the owner; statuses follow the conversation', async () => {
    const owner = await ownerClient();
    const student = await userClient(app, 'student', 'oquvchi1');
    const t = json(await open(student.client, 'tech_error', 'Uy vazifasi yuklanmayapti', 'PDF yuklasam xato chiqyapti.')).ticket;

    // Opening a new ticket marks it «Ko‘rib chiqilmoqda» (the writer sees it).
    expect((await owner.post(`/api/platform/support/tickets/${t.id}/read`, {})).statusCode).toBe(200);
    expect(json(await student.client.get(`/api/support/tickets/${t.id}`)).ticket.status).toBe('in_review');

    const note = await owner.post(`/api/platform/support/tickets/${t.id}/messages`, { body: 'Ichki: fayl hajmini tekshirish kerak', internal: true });
    expect(note.statusCode, note.body).toBe(200);
    expect(json(note).messages.find((m: { internal: boolean }) => m.internal).body).toBe('Ichki: fayl hajmini tekshirish kerak');
    const answer = await owner.post(`/api/platform/support/tickets/${t.id}/messages`, { body: 'Fayl 10 MB dan kichik bo‘lsin. Qayta urinib ko‘ring.', clientId: 'own-1' });
    expect(json(answer).ticket.status).toBe('answered');
    // The same send retried is not saved twice.
    await owner.post(`/api/platform/support/tickets/${t.id}/messages`, { body: 'Fayl 10 MB dan kichik bo‘lsin. Qayta urinib ko‘ring.', clientId: 'own-1' });

    const seen = json(await student.client.get(`/api/support/tickets/${t.id}`));
    expect(seen.messages.map((m: { body: string; fromOwner: boolean }) => [m.fromOwner, m.body])).toEqual([
      [false, 'PDF yuklasam xato chiqyapti.'],
      [true, 'Fayl 10 MB dan kichik bo‘lsin. Qayta urinib ko‘ring.'],
    ]);
    expect(JSON.stringify(seen)).not.toContain('Ichki');
    expect(json(await student.client.get('/api/support/unread')).unread).toBe(1);
    expect(json(await student.client.get('/api/support/tickets')).items[0].unread).toBe(1);
    const n = await asPlatform(() =>
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, student.user.id), eq(notifications.kind, 'support.reply'))),
    );
    expect(n).toHaveLength(1);
    expect(n[0]!.link).toBe(`/app/support?t=${t.id}`);
    expect(n[0]!.body).not.toContain('Ichki');
    expect((await student.client.post(`/api/support/tickets/${t.id}/read`, {})).statusCode).toBe(200);
    expect(json(await student.client.get('/api/support/unread')).unread).toBe(0);

    // The writer answers back → the owner's queue again, unread for the owner.
    const back = await student.client.post(`/api/support/tickets/${t.id}/messages`, { body: 'Endi ishladi, rahmat!', clientId: 'st-1' });
    expect(json(back).ticket.status).toBe('in_review');
    await student.client.post(`/api/support/tickets/${t.id}/messages`, { body: 'Endi ishladi, rahmat!', clientId: 'st-1' });
    expect(json(await student.client.get(`/api/support/tickets/${t.id}`)).messages).toHaveLength(3);
    expect(json(await owner.get('/api/platform/support/unread')).unread).toBe(1);

    // Status and priority: audited as the owner's platform actions (not in the school's own log).
    const upd = await owner.patch(`/api/platform/support/tickets/${t.id}`, { status: 'resolved', priority: 'important' });
    expect(json(upd).ticket).toMatchObject({ status: 'resolved', priority: 'important' });
    expect(json(upd).ticket.resolvedAt).toBeTruthy();
    const log = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.entityId, t.id)));
    expect(log.map((l) => l.action).sort()).toEqual(['support.note', 'support.priority', 'support.reply', 'support.status', 'support.status']);
    expect(log.every((l) => l.schoolId === null)).toBe(true);
    const solved = await asPlatform(() =>
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, student.user.id), eq(notifications.kind, 'support.reply'))),
    );
    expect(solved.map((x) => x.title)).toContain(`Murojaat #${t.number}: Hal qilindi`);

    // Closed: no more messages from the writer (a new ticket instead).
    await owner.patch(`/api/platform/support/tickets/${t.id}`, { status: 'closed' });
    const late = await student.client.post(`/api/support/tickets/${t.id}/messages`, { body: 'Yana bir savol' });
    expect(late.statusCode).toBe(409);
    expect(json(late).error.code).toBe('ticket_closed');
  });

  it('another school sees nothing of this school’s tickets; the owner sees both schools', async () => {
    const owner = await ownerClient();
    const student = await userClient(app, 'student', 'oquvchi1');
    const t = json(await open(student.client, 'other', 'Bizning maktab savoli', 'Matn')).ticket;
    const other = await secondSchoolAdmin(owner);
    expect((await open(other, 'other', '12-maktab savoli', 'Boshqa maktabdan')).statusCode).toBe(201);
    expect((await other.get(`/api/support/tickets/${t.id}`)).statusCode).toBe(404);
    expect(json(await other.get('/api/support/tickets')).items.map((x: { subject: string }) => x.subject)).toEqual(['12-maktab savoli']);
    const all = json(await owner.get('/api/platform/support/tickets'));
    expect(new Set(all.items.map((x: { schoolName: string }) => x.schoolName)).size).toBe(2);
    expect(all.schools).toHaveLength(2);
    const second = all.schools.find((s: { name: string }) => s.name === '12-maktab');
    expect(json(await owner.get(`/api/platform/support/tickets?school=${second.id}`)).items.map((x: { subject: string }) => x.subject)).toEqual(['12-maktab savoli']);
  });

  it('a picture is attached and read only by its writer and the owner; other files are refused', async () => {
    const owner = await ownerClient();
    const student = await userClient(app, 'student', 'oquvchi1');
    const classmate = await userClient(app, 'student', 'oquvchi2');
    const t = json(await open(student.client, 'tech_error', 'Skrinshot', 'Rasmda ko‘rinadi')).ticket;
    const up = await student.client.upload(`/api/support/tickets/${t.id}/files`, { caption: 'Mana skrinshot', clientId: 'f-1' }, [{ name: 'xato.png', type: 'image/png', data: png() }]);
    expect(up.statusCode, up.body).toBe(200);
    const msg = json(up).messages.at(-1);
    expect(msg).toMatchObject({ body: 'Mana skrinshot', file: { name: 'xato.png', mime: 'image/png' } });
    const fileId = msg.file.id;
    const mineFile = await student.client.get(`/api/support/files/${fileId}`);
    expect(mineFile.statusCode).toBe(200);
    expect(mineFile.headers['content-type']).toBe('image/png');
    expect((await owner.get(`/api/support/files/${fileId}`)).statusCode).toBe(200);
    expect((await classmate.client.get(`/api/support/files/${fileId}`)).statusCode).toBe(404);
    // Pretending to be a picture, or a program: refused by its contents.
    const fake = await student.client.upload(`/api/support/tickets/${t.id}/files`, {}, [{ name: 'rasm.png', type: 'image/png', data: Buffer.from('<script>alert(1)</script>') }]);
    expect(fake.statusCode).toBeGreaterThanOrEqual(400);
    const exe = await student.client.upload(`/api/support/tickets/${t.id}/files`, {}, [{ name: 'dastur.exe', type: 'application/octet-stream', data: Buffer.from('MZ\x90\x00\x03\x00\x00\x00') }]);
    expect(exe.statusCode).toBeGreaterThanOrEqual(400);
    expect(json(await student.client.get(`/api/support/tickets/${t.id}`)).messages).toHaveLength(2);
  });

  it('«AI tahlil» suggests and drafts, and sends nothing; without an AI it says so and uses the rules', async () => {
    const owner = await ownerClient();
    const student = await userClient(app, 'student', 'oquvchi1');
    const t = json(await open(student.client, 'other', 'Saytga kira olmayapman', 'Parolni kiritsam ham kira olmayapman, hamma sinfdoshlarim ham shunday.')).ticket;
    const before = await asPlatform(() => db.select().from(supportMessages).where(eq(supportMessages.ticketId, t.id)));
    const res = await owner.post(`/api/platform/support/tickets/${t.id}/analyze`, {});
    expect(res.statusCode, res.body).toBe(200);
    const a = json(res);
    expect(a).toMatchObject({ suggestedKind: 'login', via: 'rules', draft: expect.stringContaining(`#${t.number}`) });
    expect(['important', 'urgent']).toContain(a.suggestedPriority);
    expect(a.aiError).toBeTruthy();
    expect(Array.isArray(a.relatedErrors) && Array.isArray(a.similar)).toBe(true);
    const after = await asPlatform(() => db.select().from(supportMessages).where(eq(supportMessages.ticketId, t.id)));
    expect(after).toHaveLength(before.length);
    expect(json(await student.client.get(`/api/support/tickets/${t.id}`)).messages).toHaveLength(1);
  });

  it('each side only through its own door; bad input is refused plainly', async () => {
    const owner = await ownerClient();
    const teacher = await userClient(app, 'teacher', 'oqituvchi1');
    expect((await teacher.client.get('/api/platform/support/tickets')).statusCode).toBe(403);
    expect((await teacher.client.post('/api/platform/support/tickets/00000000-0000-4000-8000-000000000000/messages', { body: 'x' })).statusCode).toBe(403);
    expect((await owner.get('/api/support/tickets')).statusCode).toBe(403);
    expect((await new Client(app).get('/api/support/tickets')).statusCode).toBe(401);
    expect(json(await open(teacher.client, 'nope', 'Mavzu', 'Matn')).error.message).toContain('Murojaat turini tanlang');
    expect((await open(teacher.client, 'other', 'ab', 'Matn')).statusCode).toBe(400);
    expect((await open(teacher.client, 'other', 'Mavzu', '')).statusCode).toBe(400);
    // A retried «Yuborish» returns the same ticket.
    const a = json(await open(teacher.client, 'message', 'Savol', 'Oddiy xabar', { clientId: 'c-1' }));
    const b = json(await open(teacher.client, 'message', 'Savol', 'Oddiy xabar', { clientId: 'c-1' }));
    expect(b.ticket.id).toBe(a.ticket.id);
    expect(json(await teacher.client.get('/api/support/tickets')).items).toHaveLength(1);
    // Writing is not logged in the school's audit log (the director would see who wrote) — only the owner's actions are.
    const logged = await asPlatform(() => db.select().from(auditLogs));
    expect(logged.filter((l) => l.action.startsWith('support.'))).toHaveLength(0);
  });
});
