import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { extractText, getDocumentProxy } from 'unpdf';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, classes, parentLinks, studentProfiles, users } from '@m28/core/db/schema.js';
import { hashPassword } from '@m28/core/lib/password.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/** Student list PDF: selections, chosen columns, Uzbek letters, pages; never passwords (TEST-ONLY data). */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

async function pdfText(buf: Buffer) {
  const doc = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(doc, { mergePages: true });
  return { pages: totalPages, text: (text as string).replace(/\s+/g, ' ') };
}

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  await admin.client.put('/api/admin/school', { name: '28-Global maktab', officialName: 'Toshkent shahri 28-umumiy o‘rta ta’lim maktabi' }).catch(() => undefined);
  const a = json(await admin.client.post('/api/admin/classes', { name: '7-A', gradeLevel: 7 })).item;
  const b = json(await admin.client.post('/api/admin/classes', { name: '8-B', gradeLevel: 8 })).item;
  const s1 = await userClient(app, 'student', 'otkirova.guncha', { classId: a.id, fullName: 'O‘tkirova Gʻuncha Shavkatovna' });
  const s2 = await userClient(app, 'student', 'aliyev.vali', { classId: a.id, fullName: 'Aliyev Vali' });
  const s3 = await userClient(app, 'student', 'karimov.olim', { classId: b.id, fullName: 'Karimov Olim' });
  const [g1] = json(await admin.client.post(`/api/admin/classes/${a.id}/groups/split`, { parts: 2 })).items;
  const parent = await userClient(app, 'parent', 'parent-g', { fullName: 'O‘tkirova Malika' });
  await db.insert(parentLinks).values({ parentId: parent.user.id, studentId: s1.user.id, via: 'import' });
  return { admin, a, b, g1, s1, s2, s3, parent };
}

describe('student list export (PDF)', () => {
  it('exports a class with the chosen columns; Uzbek letters, school name, date and page numbers are right', async () => {
    const { admin, a } = await school();
    const res = await admin.client.get(`/api/admin/students/export.pdf?classId=${a.id}&columns=lastName,firstName,middleName,className,groups,login,parents`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(String(res.headers['content-disposition'])).toMatch(/attachment; filename="oquvchilar-7-a-\d{4}-\d{2}-\d{2}\.pdf"/);
    const { pages, text } = await pdfText(res.rawPayload);
    expect(pages).toBe(1);
    for (const want of [
      'O‘quvchilar ro‘yxati',
      '7-A sinf',
      '2 ta o‘quvchi',
      'Familiya',
      'Otasining ismi',
      'O‘tkirova',
      'Gʻuncha',
      'Shavkatovna',
      'otkirova.guncha',
      'O‘tkirova Malika',
      '1 / 1',
      'Yaratilgan:',
    ])
      expect(text, want).toContain(want);
    expect(text).not.toContain('Karimov'); // another class
    expect(text).toMatch(/1-guruh|2-guruh/);
  });

  it('a group, a search, all classes; inactive students only on request', async () => {
    const { admin, a, g1, s2 } = await school();
    const group = await pdfText((await admin.client.get(`/api/admin/students/export.pdf?classId=${a.id}&groupId=${g1.id}&columns=fullName,groups`)).rawPayload);
    expect(group.text).toContain('1-guruh');
    const search = await pdfText((await admin.client.get('/api/admin/students/export.pdf?q=karim&columns=fullName,className')).rawPayload);
    expect(search.text).toContain('Karimov Olim');
    expect(search.text).not.toContain('Aliyev');
    await db.update(users).set({ isActive: false }).where(eq(users.id, s2.user.id));
    const all = await pdfText((await admin.client.get('/api/admin/students/export.pdf?columns=fullName,className,status')).rawPayload);
    expect(all.text).toContain('barcha sinflar');
    expect(all.text).not.toContain('Aliyev Vali');
    const withInactive = await pdfText((await admin.client.get('/api/admin/students/export.pdf?inactive=1&columns=fullName,status')).rawPayload);
    expect(withInactive.text).toContain('Aliyev Vali');
    expect(withInactive.text).toContain('o‘chirilgan');
  });

  it('never contains passwords; only administrators; unknown columns refused; logged without names', async () => {
    const { admin, a, s1, parent } = await school();
    // A known password on the account: it must not appear anywhere in the file.
    await db
      .update(users)
      .set({ passwordHash: await hashPassword('MaxfiyParol2026') })
      .where(eq(users.id, s1.user.id));
    const res = await admin.client.get(`/api/admin/students/export.pdf?classId=${a.id}&columns=fullName,login,phone,parents,status,verified,lastLogin`);
    const { text } = await pdfText(res.rawPayload);
    expect(text).not.toMatch(/MaxfiyParol2026|scrypt|Parol/);
    expect((await admin.client.get('/api/admin/students/export.pdf?columns=password')).statusCode).toBe(400);
    expect((await admin.client.get('/api/admin/students/export.pdf?columns=passwordHash,login')).statusCode).toBe(400);
    for (const c of [parent.client, s1.client, (await userClient(app, 'teacher', 'teacher1')).client]) expect((await c.get('/api/admin/students/export.pdf')).statusCode).toBe(403);
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, 'students.export'));
    expect(log?.meta).toMatchObject({ columns: ['fullName', 'login', 'phone', 'parents', 'status', 'verified', 'lastLogin'], count: 2, search: false });
    expect(JSON.stringify(log)).not.toContain('O‘tkirova');
  });

  it('a large list (1 200 students in 30 classes) is split into pages with the header on each', async () => {
    const { admin } = await school();
    const hash = await hashPassword('test-only-unused');
    const cls = [];
    for (let i = 0; i < 30; i++) cls.push({ name: `${5 + (i % 7)}-${'ABCDEFGHIJ'[Math.floor(i / 7)]}${i}`, gradeLevel: 5 + (i % 7) });
    const created = await db.insert(classes).values(cls).returning({ id: classes.id });
    const people = Array.from({ length: 1200 }, (_, i) => ({ role: 'student' as const, login: `test.oquvchi${i}`, passwordHash: hash, fullName: `Sinovov Oquvchi${i} Testovich` }));
    const ids: { id: string }[] = [];
    for (let i = 0; i < people.length; i += 400)
      ids.push(
        ...(await db
          .insert(users)
          .values(people.slice(i, i + 400))
          .returning({ id: users.id })),
      );
    await db.insert(studentProfiles).values(ids.map((u, i) => ({ userId: u.id, classId: created[i % 30]!.id })));
    const started = Date.now();
    const res = await admin.client.get('/api/admin/students/export.pdf?columns=lastName,firstName,className,login');
    expect(res.statusCode).toBe(200);
    expect(Date.now() - started).toBeLessThan(20_000);
    const { pages, text } = await pdfText(res.rawPayload);
    expect(pages).toBeGreaterThan(20);
    expect(text).toContain('1203 ta o‘quvchi');
    expect(text).toContain(`${pages} / ${pages}`);
    // The table header is repeated on every page.
    expect(text.split('Familiya').length - 1).toBe(pages);
  }, 60_000);
});
