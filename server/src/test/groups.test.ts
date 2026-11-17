import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { grades, notifications, parentLinks } from '@m28/core/db/schema.js';
import { normalizeGroupName } from '@m28/core/services/groups.js';
import { schoolToday } from '@m28/core/lib/time.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/** Class groups: membership rules, group-only rosters, homework, timetable slots (TEST-ONLY data). */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

type Roster = { id: string; fullName: string; groups: { id: string; name: string; division: string }[] };
/** The student's group in a division (the «Asosiy» one by default). */
const groupIn = (s: Roster, division = 'Asosiy') => s.groups.find((g) => g.division === division)?.name ?? null;

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '7-a', gradeLevel: 7, room: '101' })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '8-b', gradeLevel: 8 })).item;
  const english = json(await admin.client.post('/api/admin/subjects', { name: 'Ingliz tili' })).item;
  const math = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
  const tA = await userClient(app, 'teacher', 'teacher-a', { fullName: 'Karimova Nodira' });
  const tB = await userClient(app, 'teacher', 'teacher-b', { fullName: 'Aliyev Bobur' });
  const tM = await userClient(app, 'teacher', 'teacher-m', { fullName: 'Sodiqov Murod' });
  const names = ['Abdullayev Anvar', 'Botirova Barno', 'Valiyev Vali', 'Gulomova Gulnora'];
  const s = [];
  for (const [i, n] of names.entries()) s.push(await userClient(app, 'student', `student${i + 1}`, { classId: cls.id, fullName: n }));
  return { admin, cls, other, english, math, tA, tB, tM, s };
}

describe('class groups', () => {
  it('normalizes how schools write group names', () => {
    for (const raw of ['1', '1-guruh', '1 guruh', 'guruh 1', 'I guruh', '1-gr.', 'Группа 1', '1-гуруҳ', 'group 1']) expect(normalizeGroupName(raw), raw).toBe('1-guruh');
    expect(normalizeGroupName('II')).toBe('2-guruh');
    expect(normalizeGroupName('Ingliz A')).toBe('Ingliz A');
    expect(normalizeGroupName('  ')).toBeNull();
  });

  it('splits a class, never moves a student silently, and keeps one group per student', async () => {
    const { admin, cls, s } = await school();
    const split = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    expect(split.map((g: { name: string; memberCount: number }) => [g.name, g.memberCount])).toEqual([
      ['1-guruh', 2],
      ['2-guruh', 2],
    ]);
    expect((await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).statusCode).toBe(409);
    const view = json(await admin.client.get(`/api/admin/classes/${cls.id}/groups`));
    // Alphabetical halves: Abdullayev, Botirova → 1-guruh; Valiyev, Gulomova… sorted by name.
    expect(view.students.map((x: Roster) => [x.fullName, groupIn(x)])).toEqual([
      ['Abdullayev Anvar', '1-guruh'],
      ['Botirova Barno', '1-guruh'],
      ['Gulomova Gulnora', '2-guruh'],
      ['Valiyev Vali', '2-guruh'],
    ]);
    const [g1, g2] = split;
    const v = s[2]!.user.id; // Valiyev — in 2-guruh
    const keep = view.students.filter((x: Roster) => groupIn(x) === '1-guruh').map((x: Roster) => x.id);
    const refused = await admin.client.put(`/api/admin/groups/${g1.id}/members`, { studentIds: [...keep, v] });
    expect([refused.statusCode, json(refused).error.code]).toEqual([409, 'group_move_required']);
    expect(json(refused).error.message).toContain('Valiyev Vali (2-guruh)');
    const moved = json(await admin.client.put(`/api/admin/groups/${g1.id}/members`, { studentIds: [...keep, v], move: true })).change;
    expect(moved).toEqual({ added: [], moved: [{ studentId: v, from: '2-guruh' }], removed: [] });
    const after = json(await admin.client.get(`/api/admin/classes/${cls.id}/groups`)).items;
    expect(after.map((g: { name: string; memberCount: number }) => [g.name, g.memberCount])).toEqual([
      ['1-guruh', 3],
      ['2-guruh', 1],
    ]);
    // Only students of the class; a duplicate name is refused.
    const outsider = await userClient(app, 'student', 'outsider');
    expect((await admin.client.put(`/api/admin/groups/${g2.id}/members`, { studentIds: [outsider.user.id] })).statusCode).toBe(400);
    expect((await admin.client.post(`/api/admin/classes/${cls.id}/groups`, { name: '1 guruh' })).statusCode).toBe(409);
  });

  it('a group’s lessons, roster, grades and homework concern only its members', async () => {
    const { admin, cls, english, math, tA, tB, tM, s } = await school();
    const [g1, g2] = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    const en1 = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).item;
    const en2 = json(await admin.client.post('/api/admin/assignments', { teacherId: tB.user.id, classId: cls.id, subjectId: english.id, groupId: g2.id })).item;
    const ma = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: math.id })).item;
    expect((await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).statusCode).toBe(409);
    const foreign = json(await admin.client.post('/api/admin/classes', { name: '9-v', gradeLevel: 9 })).item;
    expect((await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: foreign.id, subjectId: english.id, groupId: g1.id })).statusCode).toBe(400);

    const list = json(await tA.client.get('/api/teacher/assignments')).items;
    expect(list).toEqual([expect.objectContaining({ id: en1.id, className: '7-A', groupName: '1-guruh' })]);
    const g1Ids = json(await tA.client.get(`/api/teacher/assignments/${en1.id}/students`)).items.map((x: { id: string }) => x.id);
    const [a, b, gul, vali] = [s[0]!, s[1]!, s[3]!, s[2]!];
    expect(g1Ids.sort()).toEqual([a.user.id, b.user.id].sort());
    expect(json(await tM.client.get(`/api/teacher/assignments/${ma.id}/students`)).items).toHaveLength(4);

    // Grades: only the group's students.
    const wrong = await tA.client.post('/api/teacher/grades', { assignmentId: en1.id, gradedOn: schoolToday(), entries: [{ studentId: vali.user.id, value: 5 }] });
    expect([wrong.statusCode, json(wrong).error.message]).toEqual([400, 'Ro‘yxatda bu guruhga tegishli bo‘lmagan o‘quvchi bor']);
    expect((await tA.client.post('/api/teacher/grades', { assignmentId: en1.id, gradedOn: schoolToday(), entries: [{ studentId: a.user.id, value: 5 }] })).statusCode).toBe(201);

    // Homework: notified, listed and opened only by the group.
    const hw = json(await tA.client.post('/api/teacher/homework', { assignmentId: en1.id, title: 'Unit 3', description: '', dueDate: schoolToday() })).item;
    const got = await db.select({ userId: notifications.userId }).from(notifications).where(eq(notifications.kind, 'homework.new'));
    expect(got.map((n) => n.userId).sort()).toEqual([a.user.id, b.user.id].sort());
    expect(json(await a.client.get(`/api/students/${a.user.id}/homework`)).items.map((h: { id: string }) => h.id)).toContain(hw.id);
    expect(json(await gul.client.get(`/api/students/${gul.user.id}/homework`)).items.map((h: { id: string }) => h.id)).not.toContain(hw.id);
    expect((await gul.client.get(`/api/homework/${hw.id}`)).statusCode).toBe(403);
    expect((await a.client.get(`/api/homework/${hw.id}`)).statusCode).toBe(200);
    const review = json(await tA.client.get(`/api/homework/${hw.id}`));
    expect(review.summary.students).toBe(2);
    void tB;
    void en2;
    void g2;
  });

  it('timetable: two groups at the same time; never a whole-class lesson with them; teacher and room stay free', async () => {
    const { admin, cls, english, math, tA, tB, tM, s } = await school();
    const [g1, g2] = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    const en1 = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).item;
    const en2 = json(await admin.client.post('/api/admin/assignments', { teacherId: tB.user.id, classId: cls.id, subjectId: english.id, groupId: g2.id })).item;
    const en2a = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g2.id })).item;
    const ma = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: math.id })).item;
    const put = (assignmentId: string, room?: string) => admin.client.put('/api/admin/schedule', { assignmentId, weekday: 1, lessonNumber: 1, room: room ?? null });

    expect((await put(en1.id, '204')).statusCode).toBe(200);
    // Same teacher for the other group at the same time: refused.
    const sameTeacher = await put(en2a.id, '205');
    expect([sameTeacher.statusCode, json(sameTeacher).error.message]).toEqual([409, 'O‘qituvchi Karimova Nodira bu vaqtda 7-A sinfida (1-guruh) dars o‘tadi']);
    // Same room: refused.
    const sameRoom = await put(en2.id, '204');
    expect([sameRoom.statusCode, json(sameRoom).error.message]).toEqual([409, '204 xona bu vaqtda 7-A sinfiga (1-guruh) band']);
    expect((await put(en2.id, '205')).statusCode).toBe(200);
    // A whole-class lesson cannot join them (nothing is overwritten silently).
    const whole = await put(ma.id);
    expect([whole.statusCode, json(whole).error.message]).toEqual([409, 'Bu vaqtda guruh darslari bor — butun sinf darsini qo‘yish uchun avval ularni olib tashlang']);

    // Staff see both groups; each student sees the whole class's lessons and their own group's.
    const staff = json(await admin.client.get(`/api/timetable/class/${cls.id}`)).days[0].lessons;
    expect(staff.map((l: { groupName: string; teacherName: string; room: string }) => [l.groupName, l.teacherName, l.room])).toEqual([
      ['1-guruh', 'Karimova Nodira', '204'],
      ['2-guruh', 'Aliyev Bobur', '205'],
    ]);
    const [a, , vali] = [s[0]!, s[1]!, s[2]!];
    const mine = json(await a.client.get(`/api/timetable/class/${cls.id}`)).days[0].lessons;
    expect(mine.map((l: { groupName: string }) => l.groupName)).toEqual(['1-guruh']);
    const overview = json(await vali.client.get('/api/me/overview'));
    expect(overview.schedule.map((l: { groupName: string; teacherName: string }) => [l.groupName, l.teacherName])).toEqual([['2-guruh', 'Aliyev Bobur']]);
    // The plain class schedule API follows the same rule for students (staff still see every group).
    const listed = json(await a.client.get(`/api/schedule?classId=${cls.id}`)).items;
    expect(listed.map((l: { groupName: string }) => l.groupName)).toEqual(['1-guruh']);
    expect(json(await admin.client.get(`/api/schedule?classId=${cls.id}`)).items).toHaveLength(2);
    // A parent sees their child's group only — with or without naming the child.
    const parent = await userClient(app, 'parent', 'parent-v');
    await db.insert(parentLinks).values({ parentId: parent.user.id, studentId: vali.user.id, via: 'import' });
    const groupsSeen = async (url: string) => json(await parent.client.get(url)).days?.[0]?.lessons.map((l: { groupName: string }) => l.groupName);
    expect(await groupsSeen(`/api/timetable/class/${cls.id}`)).toEqual(['2-guruh']);
    expect(await groupsSeen(`/api/timetable/class/${cls.id}?student=${vali.user.id}`)).toEqual(['2-guruh']);
    expect(json(await parent.client.get(`/api/schedule?classId=${cls.id}`)).items.map((l: { groupName: string }) => l.groupName)).toEqual(['2-guruh']);
    // Another family's child cannot be named.
    expect((await parent.client.get(`/api/timetable/class/${cls.id}?student=${a.user.id}`)).statusCode).toBe(403);
  });

  it('timetable: editing one lesson of a slot replaces exactly that lesson', async () => {
    const { admin, cls, english, math, tA, tB, tM } = await school();
    const [g1, g2] = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    const en1 = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).item;
    const en2 = json(await admin.client.post('/api/admin/assignments', { teacherId: tB.user.id, classId: cls.id, subjectId: english.id, groupId: g2.id })).item;
    const ma = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: math.id })).item;
    const ma2 = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: math.id, groupId: g2.id })).item;
    // Each group has its own room (with none, both would get the class's room 101 — a clash).
    const ROOM: Record<string, string> = { [en1.id]: '204', [en2.id]: '205', [ma2.id]: '206' };
    const put = (assignmentId: string, replaceId?: string, lessonNumber = 1) =>
      admin.client.put('/api/admin/schedule', { assignmentId, weekday: 1, lessonNumber, room: ROOM[assignmentId] ?? null, replaceId });
    const slot = async () => {
      const items = json(await admin.client.get(`/api/schedule?classId=${cls.id}`)).items as { id: string; lessonNumber: number; subjectName: string; groupName: string | null }[];
      return items.filter((l) => l.lessonNumber === 1);
    };

    // A whole-class lesson becomes group 1's lesson in one step; group 2 is then free at that time.
    expect((await put(ma.id)).statusCode).toBe(200);
    const [whole] = await slot();
    expect((await put(en1.id, whole!.id)).statusCode).toBe(200);
    expect((await slot()).map((l) => [l.subjectName, l.groupName])).toEqual([['Ingliz tili', '1-guruh']]);
    expect((await put(en2.id)).statusCode).toBe(200);
    const [l1, l2] = await slot();

    // Group 1's lesson cannot be turned into a lesson of group 2, which already has one then.
    const taken = await put(ma2.id, l1!.id);
    expect([taken.statusCode, json(taken).error.message]).toEqual([409, 'Bu vaqtda 2-guruh uchun boshqa dars bor — avval o‘sha darsni o‘zgartiring yoki olib tashlang']);
    // Group 2's own lesson can: it is replaced, group 1's lesson stays.
    expect((await put(ma2.id, l2!.id)).statusCode).toBe(200);
    expect((await slot()).map((l) => [l.subjectName, l.groupName])).toEqual([
      ['Ingliz tili', '1-guruh'],
      ['Matematika', '2-guruh'],
    ]);
    // A whole-class lesson still cannot push the other group's lesson out.
    const mixed = await put(ma.id, l1!.id);
    expect([mixed.statusCode, json(mixed).error.message]).toEqual([409, 'Bu vaqtda guruh darslari bor — butun sinf darsini qo‘yish uchun avval ularni olib tashlang']);
    // A lesson that is no longer there, or one from another slot, is never replaced.
    const stale = await put(en1.id, '00000000-0000-4000-8000-000000000000');
    expect([stale.statusCode, json(stale).error.message]).toEqual([409, 'O‘zgartirilayotgan dars bu vaqtda endi yo‘q — sahifani yangilab, qaytadan urinib ko‘ring']);
    expect((await put(en1.id, l1!.id, 2)).statusCode).toBe(409);
    expect(await slot()).toHaveLength(2);
  });

  it('divisions: one group per student per division; lessons of two divisions never share a slot', async () => {
    const { admin, cls, english, math, tA, tB, tM, s } = await school();
    const [g1, g2] = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    // A second division of the same class: boys and girls (names given by the school).
    const boys = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups`, { name: 'O‘g‘il bolalar', division: 'texnologiya' })).item;
    const girls = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups`, { name: 'Qiz bolalar', division: 'Texnologiya' })).item;
    expect([boys.division, girls.division]).toEqual(['Texnologiya', 'Texnologiya']);
    const [anvar, barno, vali, gulnora] = [s[0]!, s[1]!, s[2]!, s[3]!];
    // Anvar (1-guruh) and Vali (2-guruh) are boys: being in a Texnologiya group is not a move.
    const added = json(await admin.client.put(`/api/admin/groups/${boys.id}/members`, { studentIds: [anvar.user.id, vali.user.id] })).change;
    expect(added).toEqual({ added: [anvar.user.id, vali.user.id], moved: [], removed: [] });
    expect(json(await admin.client.put(`/api/admin/groups/${girls.id}/members`, { studentIds: [barno.user.id, gulnora.user.id] })).change.moved).toEqual([]);
    // Within a division it still is a move.
    const refused = await admin.client.put(`/api/admin/groups/${girls.id}/members`, { studentIds: [barno.user.id, gulnora.user.id, vali.user.id] });
    expect([refused.statusCode, json(refused).error.code]).toEqual([409, 'group_move_required']);
    const view = json(await admin.client.get(`/api/admin/classes/${cls.id}/groups`));
    expect(view.divisions).toEqual(['Asosiy', 'Texnologiya']);
    const vRow = view.students.find((x: Roster) => x.id === vali.user.id);
    expect([groupIn(vRow), groupIn(vRow, 'Texnologiya')]).toEqual(['2-guruh', 'O‘g‘il bolalar']);
    // Splitting the second division again is refused; names never collide across divisions.
    expect((await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2, division: 'Texnologiya' })).statusCode).toBe(409);
    expect((await admin.client.post(`/api/admin/classes/${cls.id}/groups`, { name: '1 guruh', division: 'Texnologiya' })).statusCode).toBe(409);

    // Timetable: 1-guruh's English and the boys' technology lesson at once would put Anvar in two places.
    const tech = json(await admin.client.post('/api/admin/subjects', { name: 'Texnologiya' })).item;
    const en1 = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).item;
    const en2 = json(await admin.client.post('/api/admin/assignments', { teacherId: tB.user.id, classId: cls.id, subjectId: english.id, groupId: g2.id })).item;
    const techBoys = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: tech.id, groupId: boys.id })).item;
    const techGirls = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: tech.id, groupId: girls.id })).item;
    const put = (assignmentId: string, room: string, lessonNumber = 1) => admin.client.put('/api/admin/schedule', { assignmentId, weekday: 2, lessonNumber, room });
    expect((await put(en1.id, '204')).statusCode).toBe(200);
    const mixed = await put(techBoys.id, 'Ustaxona');
    expect([mixed.statusCode, json(mixed).error.message]).toEqual([
      409,
      'Bu vaqtda «Asosiy» bo‘linishidagi 1-guruh darsi bor — «O‘g‘il bolalar» (Texnologiya) bilan bir vaqtda bo‘lmaydi: bir o‘quvchi ikkala guruhda bo‘lishi mumkin',
    ]);
    expect((await put(en2.id, '205')).statusCode).toBe(200);
    // Both technology groups at another time: fine (same division, different teachers and rooms).
    expect((await put(techBoys.id, 'Ustaxona', 2)).statusCode).toBe(200);
    expect((await put(techGirls.id, '206', 2)).statusCode).toBe(200);
    expect(json(await anvar.client.get('/api/me/overview')).schedule.map((l: { groupName: string }) => l.groupName)).toEqual(['1-guruh', 'O‘g‘il bolalar']);
    expect(json(await gulnora.client.get('/api/me/overview')).schedule.map((l: { groupName: string }) => l.groupName)).toEqual(['2-guruh', 'Qiz bolalar']);
    // A math lesson for the whole class still cannot join group lessons.
    const ma = json(await admin.client.post('/api/admin/assignments', { teacherId: tM.user.id, classId: cls.id, subjectId: math.id })).item;
    expect((await put(ma.id, '101', 2)).statusCode).toBe(409);

    // Moving the boys' group into «Asosiy» is refused: its members are already in 1-/2-guruh there.
    const move = await admin.client.patch(`/api/admin/groups/${boys.id}`, { division: 'Asosiy' });
    expect([move.statusCode, json(move).error.message]).toEqual([
      409,
      '«Asosiy» bo‘linishida bu o‘quvchilar boshqa guruhda: Abdullayev Anvar (1-guruh), Valiyev Vali (2-guruh). Avval ularni bitta guruhda qoldiring.',
    ]);
    // Renaming a division renames it for its groups and members; merging two divisions is refused.
    expect(json(await admin.client.patch(`/api/admin/classes/${cls.id}/divisions`, { from: 'texnologiya', to: 'Mehnat' }))).toEqual({ from: 'Texnologiya', to: 'Mehnat' });
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}/divisions`, { from: 'Mehnat', to: 'asosiy' })).statusCode).toBe(409);
    const after = json(await admin.client.get(`/api/admin/classes/${cls.id}/groups`));
    expect(after.divisions).toEqual(['Asosiy', 'Mehnat']);
    expect(
      groupIn(
        after.students.find((x: Roster) => x.id === vali.user.id),
        'Mehnat',
      ),
    ).toBe('O‘g‘il bolalar');
    // An empty group of another division can move; one whose lessons share a slot with another division cannot.
    const spare = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups`, { name: 'Zaxira', division: 'Mehnat' })).item;
    expect(json(await admin.client.patch(`/api/admin/groups/${spare.id}`, { division: 'Asosiy' })).item.division).toBe('Asosiy');
    await admin.client.put(`/api/admin/groups/${girls.id}/members`, { studentIds: [] });
    const girlsMove = await admin.client.patch(`/api/admin/groups/${girls.id}`, { division: 'Asosiy' });
    expect([girlsMove.statusCode, json(girlsMove).error.message]).toEqual([
      409,
      'Seshanba, 2-dars: «Qiz bolalar» darsi «O‘g‘il bolalar» (Mehnat) darsi bilan bir vaqtda — «Asosiy» bo‘linishiga o‘tkazib bo‘lmaydi',
    ]);
  });

  it('history is kept: a used group or an assignment with grades is not deleted; the teacher can be changed', async () => {
    const { admin, cls, english, tA, tB, s } = await school();
    const [g1] = json(await admin.client.post(`/api/admin/classes/${cls.id}/groups/split`, { parts: 2 })).items;
    const en1 = json(await admin.client.post('/api/admin/assignments', { teacherId: tA.user.id, classId: cls.id, subjectId: english.id, groupId: g1.id })).item;
    await tA.client.post('/api/teacher/grades', { assignmentId: en1.id, gradedOn: schoolToday(), entries: [{ studentId: s[0]!.user.id, value: 4 }] });
    const del = await admin.client.del(`/api/admin/groups/${g1.id}`);
    expect([del.statusCode, json(del).error.message]).toEqual([409, 'Bu guruhga fan biriktirilgan (dars, baho, vazifalar bor) — avval biriktiruvni o‘zgartiring. Guruh o‘chirilmadi.']);
    const delTa = await admin.client.del(`/api/admin/assignments/${en1.id}`);
    expect([delTa.statusCode, json(delTa).error.code]).toEqual([409, 'assignment_has_history']);
    expect(json(await admin.client.patch(`/api/admin/assignments/${en1.id}`, { teacherId: tB.user.id })).item.teacherId).toBe(tB.user.id);
    expect(
      await db
        .select()
        .from(grades)
        .where(and(eq(grades.assignmentId, en1.id))),
    ).toHaveLength(1);
    expect(json(await tB.client.get(`/api/teacher/assignments/${en1.id}/students`)).items).toHaveLength(2);

    // Moving to another class leaves the old class's group.
    const other = json(await admin.client.post('/api/admin/classes', { name: '7-b', gradeLevel: 7 })).item;
    expect((await admin.client.patch(`/api/admin/users/${s[0]!.user.id}`, { classId: other.id })).statusCode).toBe(200);
    expect(json(await tB.client.get(`/api/teacher/assignments/${en1.id}/students`)).items).toHaveLength(1);
    const view = json(await admin.client.get(`/api/admin/classes/${cls.id}/groups`)).items;
    expect(view[0]).toMatchObject({ name: '1-guruh', memberCount: 1 });
  });
});
