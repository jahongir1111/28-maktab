import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { renameSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { files, notifications, onlineLessons } from '@m28/core/db/schema.js';
import { storagePath } from '@m28/core/lib/storage.js';
import { schoolClock, schoolDateTime } from '@m28/core/lib/time.js';
import { createGroup, setGroupMembers } from '@m28/core/services/groups.js';
import { announceOverdueLessons, assertVideoRoom, lessonPhase, lessonTelegramCard, shortName, videoLink, youtubeId } from '@m28/core/services/online-lessons.js';
import { json, makeApp, markVerified, resetData, TEST_JPEG, TEST_PDF, userClient } from './helpers.js';

/** A tiny MP4 (an "ftyp" box with the isom brand, then padding) and a WebM header — TEST-ONLY bytes. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(4), Buffer.from('isomiso2', 'latin1'), Buffer.alloc(2000, 7)]);
const MP4_2 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42', 'latin1'), Buffer.alloc(4), Buffer.from('isommp42', 'latin1'), Buffer.alloc(1500, 9)]);
/** A Word file's shape: a ZIP whose directory names [Content_Types].xml and word/document.xml. */
const DOCX = Buffer.concat([
  Buffer.from('PK\x03\x04', 'latin1'),
  Buffer.alloc(26),
  Buffer.from('[Content_Types].xml', 'latin1'),
  Buffer.alloc(40),
  Buffer.from('word/document.xml', 'latin1'),
  Buffer.alloc(40),
]);
const DOCM = Buffer.concat([DOCX, Buffer.from('word/vbaProject.bin', 'latin1')]);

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

const tomorrow = () => schoolClock(new Date(Date.now() + 86_400_000)).date;

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '10-A', gradeLevel: 10 })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'CHQBT' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1', { fullName: 'Dadonov Tohir Ismoilovich' });
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id, fullName: 'Karimov Anvar' });
  const classmate = await userClient(app, 'student', 'student3', { classId: cls.id, fullName: 'Aliyev Bobur' });
  const stranger = await userClient(app, 'student', 'student2', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1');
  const otherParent = await userClient(app, 'parent', 'parent2');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  // A group lesson: only the group's members (and their parents) see it.
  const group = await createGroup(admin.user.id, cls.id, '1-guruh');
  await setGroupMembers(admin.user.id, group.id, [classmate.user.id]);
  const subj2 = json(await admin.client.post('/api/admin/subjects', { name: 'Ingliz tili' })).item;
  const taGroup = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj2.id, groupId: group.id })).item;
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, cls, other, subj, teacher, teacher2, student, classmate, stranger, parent, otherParent, ta, taGroup };
}

const notes = (userId: string, kind = 'lesson.online') =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));

/** Moves a lesson in time (the state is computed from the clock). */
const startIn = (id: string, minutes: number) =>
  db
    .update(onlineLessons)
    .set({ startsAt: new Date(Date.now() + minutes * 60_000) })
    .where(eq(onlineLessons.id, id));

describe('links, names and the clock', () => {
  it('understands YouTube links and direct video files; nothing else plays in the platform', () => {
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=3', 'https://youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/live/dQw4w9WgXcQ'])
      expect(youtubeId(u), u).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(videoLink('https://cdn.example.uz/darslar/1.mp4')).toEqual({ kind: 'link', url: 'https://cdn.example.uz/darslar/1.mp4' });
    expect(videoLink('http://cdn.example.uz/1.mp4')).toBeNull();
    expect(videoLink('https://example.uz/page.html')).toBeNull();
    expect(shortName('Dadonov Tohir Ismoilovich')).toBe('Dadonov T.I.');
    expect(shortName('Karimov')).toBe('Karimov');
  });

  it('turns the school wall clock (Asia/Tashkent, UTC+5) into the instant and back', () => {
    expect(schoolDateTime('2026-11-13', '08:00')?.toISOString()).toBe('2026-11-13T03:00:00.000Z');
    expect(schoolClock(new Date('2026-11-13T03:00:00Z'))).toEqual({ date: '2026-11-13', time: '08:00' });
    expect(schoolDateTime('2026-02-30', '08:00')).toBeNull();
    expect(schoolDateTime('2026-11-13', '24:00')).toBeNull();
  });

  it('computes the button from the time: Rejalashtirilgan → Darsga kirish → Jonli darsga kirish → Yozuvni ko‘rish', () => {
    const now = Date.parse('2026-11-13T03:00:00Z');
    const base = { status: 'scheduled' as const, durationMin: 45, meetingUrl: null, videoUrl: null, videoFileId: null };
    const at = (min: number) => new Date(now + min * 60_000);
    expect(lessonPhase({ ...base, startsAt: at(30) }, now).action).toEqual({ label: 'Rejalashtirilgan', enabled: false, target: 'none' });
    expect(lessonPhase({ ...base, startsAt: at(5) }, now)).toMatchObject({ phase: 'open', action: { label: 'Darsga kirish', enabled: true, target: 'lesson' } });
    expect(lessonPhase({ ...base, meetingUrl: 'https://meet.google.com/a', startsAt: at(-5) }, now).action).toEqual({ label: 'Jonli darsga kirish', enabled: true, target: 'meeting' });
    expect(lessonPhase({ ...base, startsAt: at(-5) }, now).action.label).toBe('Darsga kirish');
    expect(lessonPhase({ ...base, videoFileId: 'x', startsAt: at(-60) }, now).action).toEqual({ label: 'Yozuvni ko‘rish', enabled: true, target: 'recording' });
    // No recording: no made-up video.
    expect(lessonPhase({ ...base, startsAt: at(-60) }, now).action).toEqual({ label: 'Dars tugagan', enabled: false, target: 'none' });
    expect(lessonPhase({ ...base, status: 'cancelled', startsAt: at(5) }, now).phase).toBe('cancelled');
    expect(lessonPhase({ ...base, status: 'live', meetingUrl: 'https://meet.google.com/a', startsAt: at(20) }, now).phase).toBe('live');
  });

  it('refuses a video when the storage limit or the disk would be passed', async () => {
    await expect(assertVideoRoom({ maxBytes: 1000, quotaBytes: 500, expectedBytes: 600 })).rejects.toMatchObject({ statusCode: 507, code: 'video_storage_full' });
    await expect(assertVideoRoom({ maxBytes: 1000, quotaBytes: 10 ** 15, expectedBytes: 10, reserveBytes: 10 ** 18 })).rejects.toMatchObject({ statusCode: 507, code: 'disk_full' });
    await expect(assertVideoRoom({ maxBytes: 1000, quotaBytes: 10 ** 12, expectedBytes: 10, reserveBytes: 0 })).resolves.toBeUndefined();
  });
});

describe('online lessons', () => {
  it('a teacher puts a lesson by date and time (Tashkent); only the class and its parents are told, with the template', async () => {
    const s = await school();
    const date = tomorrow();
    // Only the assignment's teacher (or an administrator) may put it.
    expect((await s.teacher2.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kasrlar', date, time: '08:00' })).statusCode).toBe(403);
    expect((await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kasrlar', date, time: '25:00' })).statusCode).toBe(400);
    expect((await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kasrlar', date, time: '08:00', videoUrl: 'https://example.uz/x.html' })).statusCode).toBe(400);
    const made = await s.teacher.client.post('/api/lessons', {
      assignmentId: s.ta.id,
      title: 'Axborot xavfsizligi',
      topic: '1-mavzu',
      chapter: '1-bob',
      date,
      time: '08:00',
      durationMin: 45,
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(made.statusCode, made.body).toBe(201);
    const { id } = json(made);
    const [row] = await db.select().from(onlineLessons).where(eq(onlineLessons.id, id));
    expect(row!.startsAt.toISOString()).toBe(schoolDateTime(date, '08:00')!.toISOString());
    expect(row!.videoUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    // The class and its parents — nobody else.
    const [n] = await notes(s.student.user.id);
    expect(n).toMatchObject({ title: 'Onlayn dars', link: `/app/lessons/${id}` });
    expect(n!.body).toContain('Fan: CHQBT');
    expect(n!.body).toContain('Sinf: 10-A');
    expect(n!.body).toContain('Mavzu: 1-mavzu, 1-bob');
    expect(n!.body).toContain('O‘qituvchi: Dadonov T.I.');
    expect(n!.body).toContain('Boshlanish vaqti: 08:00');
    expect(n!.body).toContain('Davomiyligi: 45 daqiqa');
    expect(n!.body).toContain('Holati: Rejalashtirilgan');
    expect(await notes(s.classmate.user.id)).toHaveLength(1);
    expect(await notes(s.parent.user.id)).toHaveLength(1);
    expect(await notes(s.stranger.user.id)).toHaveLength(0);
    expect(await notes(s.otherParent.user.id)).toHaveLength(0);
    // The bot's card at sending time.
    const card = await lessonTelegramCard(id);
    expect(card!.lines.map(([k]) => k)).toEqual(['Fan', 'Sinf', 'Mavzu', 'O‘qituvchi', 'Sana', 'Boshlanish vaqti', 'Davomiyligi', 'Holati', 'Video dars']);
    expect(card!.lines.find(([k]) => k === 'Sana')![1]).toMatch(/^\d{1,2}-(yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|oktabr|noyabr|dekabr)$/);
    expect(card!.path).toBe(`/app/lessons/${id}`);
    expect(card!.video).toBeNull();
  });

  it('who sees what: class, group, linked parent, own teacher, administrator — the video and the live link only from «Darsga kirish»', async () => {
    const s = await school();
    const date = tomorrow();
    const whole = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Butun sinf', date, time: '09:00', meetingUrl: 'https://meet.google.com/abc-defg-hij' })).id;
    const grp = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.taGroup.id, title: 'Guruh darsi', date, time: '10:00', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' })).id;
    const titles = async (c: typeof s.student.client) => (json(await c.get('/api/lessons')).items as { title: string }[]).map((x) => x.title).sort();
    expect(await titles(s.student.client)).toEqual(['Butun sinf']);
    expect(await titles(s.classmate.client)).toEqual(['Butun sinf', 'Guruh darsi']);
    expect(await titles(s.stranger.client)).toEqual([]);
    expect(await titles(s.parent.client)).toEqual(['Butun sinf']);
    expect(await titles(s.otherParent.client)).toEqual([]);
    expect(await titles(s.teacher2.client)).toEqual([]);
    expect(await titles(s.admin.client)).toEqual(['Butun sinf', 'Guruh darsi']);
    // A parent sees whose lesson it is.
    expect(json(await s.parent.client.get('/api/lessons')).items[0].childNames).toEqual(['Karimov Anvar']);
    // One lesson: 404 for those who may not see it (its existence is not revealed).
    expect((await s.stranger.client.get(`/api/lessons/${whole}`)).statusCode).toBe(404);
    expect((await s.student.client.get(`/api/lessons/${grp}`)).statusCode).toBe(404);
    expect((await s.otherParent.client.get(`/api/lessons/${whole}`)).statusCode).toBe(404);
    // Before the start: the button is «Rejalashtirilgan», no link and no video yet for pupils.
    let seen = json(await s.student.client.get(`/api/lessons/${whole}`)).item;
    expect(seen).toMatchObject({ phase: 'scheduled', action: { label: 'Rejalashtirilgan', enabled: false }, meetingUrl: null, provider: 'Google Meet' });
    let g = json(await s.classmate.client.get(`/api/lessons/${grp}`)).item;
    expect(g).toMatchObject({ videoKind: 'youtube', video: null, canWatch: false });
    // The teacher always sees the link (to check it).
    expect(json(await s.teacher.client.get(`/api/lessons/${whole}`)).item.meetingUrl).toBe('https://meet.google.com/abc-defg-hij');
    // 5 minutes before: «Darsga kirish»; during: «Jonli darsga kirish».
    await startIn(whole, 5);
    seen = json(await s.student.client.get(`/api/lessons/${whole}`)).item;
    expect(seen).toMatchObject({ phase: 'open', action: { label: 'Darsga kirish', enabled: true, target: 'meeting' }, meetingUrl: 'https://meet.google.com/abc-defg-hij' });
    await startIn(whole, -5);
    expect(json(await s.parent.client.get(`/api/lessons/${whole}`)).item.action).toEqual({ label: 'Jonli darsga kirish', enabled: true, target: 'meeting' });
    await startIn(grp, -2);
    g = json(await s.classmate.client.get(`/api/lessons/${grp}`)).item;
    expect(g.video).toMatchObject({ kind: 'youtube', youtubeId: 'dQw4w9WgXcQ' });
    expect(g.video.embedUrl).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    // After the end: the YouTube video is the recording.
    await startIn(grp, -120);
    expect(json(await s.classmate.client.get(`/api/lessons/${grp}`)).item.action).toEqual({ label: 'Yozuvni ko‘rish', enabled: true, target: 'recording' });
    // The library: finished lessons with a recording, searchable.
    const lib = json(await s.classmate.client.get('/api/lessons?scope=library&recording=1&q=guruh')).items;
    expect(lib.map((x: { title: string }) => x.title)).toEqual(['Guruh darsi']);
    expect(json(await s.classmate.client.get('/api/lessons?scope=upcoming')).items.map((x: { title: string }) => x.title)).toEqual(['Butun sinf']);
    const opts = json(await s.classmate.client.get('/api/lessons/filters'));
    expect(opts.subjects.map((x: { name: string }) => x.name).sort()).toEqual(['CHQBT', 'Ingliz tili']);
    expect(json(await s.classmate.client.get(`/api/lessons?subjectId=${s.taGroup.subjectId}`)).items).toHaveLength(1);
  });

  it('the uploaded video: type checked by content, streamed in ranges only to those allowed, replaced cleanly; the class is told when it arrives', async () => {
    const s = await school();
    const id = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Video dars', date: tomorrow(), time: '08:00', videoUpload: true })).id;
    // Waiting for the video: nobody told yet.
    expect(await notes(s.student.user.id)).toHaveLength(0);
    // Before a new lesson is made: the same answer without a lesson (nothing is created when there is no room).
    expect((await s.teacher.client.post('/api/lessons/video-check', { size: 10 ** 12 })).statusCode).toBe(413);
    expect((await s.teacher.client.post('/api/lessons/video-check', { size: 1000 })).statusCode).toBe(200);
    expect((await s.student.client.post('/api/lessons/video-check', { size: 1000 })).statusCode).toBe(403);
    expect((await s.teacher.client.post(`/api/lessons/${id}/video-check`, { size: 10 ** 12 })).statusCode).toBe(413);
    expect((await s.teacher2.client.post(`/api/lessons/${id}/video-check`, { size: 1000 })).statusCode).toBe(404);
    expect((await s.teacher.client.post(`/api/lessons/${id}/video-check`, { size: 1000 })).statusCode).toBe(200);
    expect((await s.teacher.client.upload(`/api/lessons/${id}/video`, {}, [{ name: 'x.mp4', type: 'video/mp4', data: TEST_JPEG }])).statusCode).toBe(400);
    expect((await s.teacher2.client.upload(`/api/lessons/${id}/video`, {}, [{ name: 'x.mp4', type: 'video/mp4', data: MP4 }])).statusCode).toBe(403);
    const up = await s.teacher.client.upload(`/api/lessons/${id}/video`, {}, [{ name: 'dars.mp4', type: 'video/mp4', data: MP4 }]);
    expect(up.statusCode, up.body).toBe(200);
    expect(json(up)).toMatchObject({ mime: 'video/mp4', size: MP4.length });
    // Now the class is told — once.
    expect(await notes(s.student.user.id)).toHaveLength(1);
    expect(await notes(s.parent.user.id)).toHaveLength(1);
    expect(await announceOverdueLessons(new Date(Date.now() + 3_600_000))).toBe(0);
    // Before the start the pupils may not stream it; the teacher may.
    const range = (c: { cookie: string }, h: Record<string, string> = {}) => app.inject({ method: 'GET', url: `/api/lessons/${id}/video`, headers: { cookie: c.cookie, ...h } });
    expect((await range(s.student.client)).statusCode).toBe(403);
    const whole = await range(s.teacher.client);
    expect(whole.statusCode).toBe(200);
    expect(whole.headers['accept-ranges']).toBe('bytes');
    expect(whole.rawPayload.equals(MP4)).toBe(true);
    await startIn(id, -10);
    const part = await range(s.student.client, { range: 'bytes=4-11' });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 4-11/${MP4.length}`);
    expect(part.rawPayload.toString('latin1')).toBe('ftypisom');
    expect((await range(s.student.client, { range: `bytes=${MP4.length + 10}-` })).statusCode).toBe(416);
    expect((await range(s.stranger.client)).statusCode).toBe(404);
    expect((await range(s.otherParent.client)).statusCode).toBe(404);
    expect((await range(s.parent.client, { range: 'bytes=-8' })).statusCode).toBe(206);
    // The app's short link: a ticket for this person and this video only.
    const t = json(await s.student.client.post(`/api/lessons/${id}/video-ticket`));
    const viaTicket = await app.inject({ method: 'GET', url: t.path, headers: { range: 'bytes=0-3' } });
    expect(viaTicket.statusCode).toBe(206);
    expect((await app.inject({ method: 'GET', url: t.path.replace(/ticket=.*/, 'ticket=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') })).statusCode).toBe(401);
    expect((await s.stranger.client.post(`/api/lessons/${id}/video-ticket`)).statusCode).toBe(404);
    // A new video replaces the old one and the old file is gone.
    const before = await db.select().from(files).where(eq(files.kind, 'lesson_video'));
    expect(before).toHaveLength(1);
    expect((await s.teacher.client.upload(`/api/lessons/${id}/video`, {}, [{ name: 'yangi.mp4', type: 'video/mp4', data: MP4_2 }])).statusCode).toBe(200);
    const after = await db.select().from(files).where(eq(files.kind, 'lesson_video'));
    expect(after).toHaveLength(1);
    expect(after[0]!.id).not.toBe(before[0]!.id);
    expect(after[0]!.sizeBytes).toBe(MP4_2.length);
    // The card the bot sends: an MP4 under 50 MB goes as the video itself.
    expect((await lessonTelegramCard(id))!.video).toMatchObject({ size: MP4_2.length });
    // The file missing on the server (restored without videos): a clear 404, not a broken stream.
    const path = storagePath(after[0]!.storageKey);
    renameSync(path, `${path}.away`);
    const missing = await range(s.student.client, { range: 'bytes=0-3' });
    expect(missing.statusCode).toBe(404);
    expect(json(missing).error.code).toBe('file_missing');
    renameSync(`${path}.away`, path);
    expect((await range(s.student.client, { range: 'bytes=0-3' })).statusCode).toBe(206);
    expect((await s.teacher.client.del(`/api/lessons/${id}/video`)).statusCode).toBe(200);
    expect(await db.select().from(files).where(eq(files.kind, 'lesson_video'))).toHaveLength(0);
    // Ended without a recording now: «Dars tugagan», no made-up video.
    await startIn(id, -200);
    expect(json(await s.student.client.get(`/api/lessons/${id}`)).item).toMatchObject({ action: { label: 'Dars tugagan', enabled: false }, video: null, hasRecording: false });
  });

  it('a lesson whose video never came is announced anyway after 15 minutes', async () => {
    const s = await school();
    const id = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kutilgan video', date: tomorrow(), time: '08:00', videoUpload: true })).id;
    expect(await announceOverdueLessons()).toBe(0);
    expect(await notes(s.student.user.id)).toHaveLength(0);
    expect(await announceOverdueLessons(new Date(Date.now() + 16 * 60_000))).toBe(1);
    expect(await notes(s.student.user.id)).toHaveLength(1);
    expect(await announceOverdueLessons(new Date(Date.now() + 30 * 60_000))).toBe(0);
    void id;
    // Saved again with no upload to come (the teacher dropped the video): the class is told at once.
    const other = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Videosiz', date: tomorrow(), time: '09:00', videoUpload: true })).id;
    expect((await s.teacher.client.put(`/api/lessons/${other}`, { title: 'Videosiz', date: tomorrow(), time: '09:00', videoUpload: true })).statusCode).toBe(200);
    expect(await notes(s.student.user.id)).toHaveLength(1);
    expect((await s.teacher.client.put(`/api/lessons/${other}`, { title: 'Videosiz', date: tomorrow(), time: '09:00' })).statusCode).toBe(200);
    expect(await notes(s.student.user.id)).toHaveLength(2);
    expect((await s.teacher.client.put(`/api/lessons/${other}`, { title: 'Videosiz dars', date: tomorrow(), time: '09:00' })).statusCode).toBe(200);
    expect(await notes(s.student.user.id)).toHaveLength(2);
  });

  it('materials: PDF, pictures, Word…; macros refused; read only by those who see the lesson; edited, rescheduled and cancelled with notices', async () => {
    const s = await school();
    const id = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Materiallar', date: tomorrow(), time: '11:00', notifyParents: false })).id;
    // notifyParents: false — only the pupils.
    expect(await notes(s.parent.user.id)).toHaveLength(0);
    expect(await notes(s.student.user.id)).toHaveLength(1);
    expect((await s.teacher.client.upload(`/api/lessons/${id}/materials`, {}, [{ name: 'makros.docm', data: DOCM }])).statusCode).toBe(400);
    expect((await s.teacher.client.upload(`/api/lessons/${id}/materials`, {}, [{ name: 'x.exe', data: Buffer.from('MZ\x90\x00') }])).statusCode).toBe(400);
    const up = await s.teacher.client.upload(`/api/lessons/${id}/materials`, { title0: 'Darslik bobi', title1: 'Topshiriqlar' }, [
      { name: 'bob.pdf', type: 'application/pdf', data: TEST_PDF },
      { name: 'topshiriq.docx', data: DOCX },
    ]);
    expect(up.statusCode, up.body).toBe(201);
    const item = json(await s.student.client.get(`/api/lessons/${id}`)).item;
    expect(item.materials.map((m: { title: string; file: { mime: string } }) => [m.title, m.file.mime])).toEqual([
      ['Darslik bobi', 'application/pdf'],
      ['Topshiriqlar', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ]);
    const pdf = item.materials[0];
    expect((await s.student.client.get(`/api/files/${pdf.file.id}`)).statusCode).toBe(200);
    expect((await s.parent.client.get(`/api/files/${pdf.file.id}`)).statusCode).toBe(200);
    expect((await s.stranger.client.get(`/api/files/${pdf.file.id}`)).statusCode).toBe(404);
    const word = await s.student.client.get(`/api/lessons/${id}/materials/${item.materials[1].id}/file`);
    expect(word.statusCode).toBe(200);
    expect(word.headers['content-disposition']).toMatch(/^attachment/);
    expect((await s.stranger.client.get(`/api/lessons/${id}/materials/${item.materials[1].id}/file`)).statusCode).toBe(404);
    // Edit: a new time is told (once per new time).
    const day = tomorrow();
    expect((await s.teacher.client.put(`/api/lessons/${id}`, { title: 'Materiallar (yangi vaqt)', date: day, time: '12:30', notifyParents: false })).statusCode).toBe(200);
    expect((await notes(s.student.user.id)).map((n) => n.title).sort()).toEqual(['Onlayn dars', 'Onlayn dars vaqti o‘zgardi']);
    expect((await s.teacher.client.put(`/api/lessons/${id}`, { title: 'Faqat nom', date: day, time: '12:30', notifyParents: false })).statusCode).toBe(200);
    expect(await notes(s.student.user.id)).toHaveLength(2);
    expect((await s.teacher.client.del(`/api/lessons/${id}/materials/${item.materials[1].id}`)).statusCode).toBe(200);
    expect(json(await s.student.client.get(`/api/lessons/${id}`)).item.materials).toHaveLength(1);
    // Cancel: told, frozen.
    expect((await s.teacher.client.post(`/api/lessons/${id}/status`, { status: 'live' })).statusCode).toBe(400);
    expect((await s.teacher.client.post(`/api/lessons/${id}/status`, { status: 'cancelled' })).statusCode).toBe(200);
    expect((await notes(s.student.user.id)).some((n) => n.title === 'Onlayn dars bekor qilindi')).toBe(true);
    expect((await s.teacher.client.put(`/api/lessons/${id}`, { title: 'x', date: day, time: '12:30' })).statusCode).toBe(409);
    expect(json(await s.student.client.get(`/api/lessons/${id}`)).item).toMatchObject({ phase: 'cancelled', action: { label: 'Bekor qilingan', enabled: false }, materials: [] });
  });
});
