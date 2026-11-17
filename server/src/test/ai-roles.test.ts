import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { setAiProviderForTests, type AiProvider, type AiStreamRequest } from '@m28/core/ai/provider.js';
import { pool } from '@m28/core/db/index.js';
import { repliesToday } from '@m28/core/services/ai.js';
import { schoolToday } from '@m28/core/lib/time.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * Ziyo by role: tests and assignments for teachers, results explained to a parent for one child,
 * and only data the person may see. TEST-ONLY AI provider (answers are scripted).
 */
class ScriptedProvider implements AiProvider {
  readonly name = 'test-scripted';
  requests: AiStreamRequest[] = [];
  constructor(private readonly answer: string) {}
  async *stream(request: AiStreamRequest) {
    this.requests.push(request);
    yield { type: 'text' as const, text: this.answer };
    yield { type: 'done' as const, inputTokens: 50, outputTokens: 200, stopReason: 'end_turn' };
  }
}

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);
afterEach(() => setAiProviderForTests(undefined));

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '6-a', gradeLevel: 6 })).item;
  const cls2 = json(await admin.client.post('/api/admin/classes', { name: '9-b', gradeLevel: 9 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Biologiya' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1');
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  const ta2 = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher2.user.id, classId: cls2.id, subjectId: subj.id })).item;
  const topic = json(await admin.client.post('/api/topics', { subjectId: subj.id, gradeLevel: 6, title: 'Hujayra tuzilishi', description: 'Hujayra qismlari va vazifalari' })).item;
  return { admin, cls, cls2, subj, teacher, teacher2, ta, ta2, topic };
}

const TEST_JSON = JSON.stringify({
  title: 'Hujayra tuzilishi — test',
  questions: [
    { question: 'Hujayraning boshqaruv markazi qaysi?', options: ['Yadro', 'Mitoxondriya', 'Ribosoma', 'Vakuola'], answer: 0, explanation: 'Yadroda irsiy axborot bor.' },
    { question: 'Energiya hosil qiluvchi organoid?', options: ['Lizosoma', 'Mitoxondriya', 'Golji', 'Yadrocha'], answer: 1, explanation: 'Mitoxondriyada nafas olish jarayoni boradi.' },
  ],
});

describe('Ziyo for teachers: tests and assignments', () => {
  it('builds a test for the teacher’s own class and topic; the answer key is kept out of the students’ text', async () => {
    const s = await school();
    const provider = new ScriptedProvider(`Mana test:\n\`\`\`json\n${TEST_JSON}\n\`\`\``);
    setAiProviderForTests(provider);
    const res = await s.teacher.client.post('/api/ai/teacher/material', { assignmentId: s.ta.id, topicId: s.topic.id, kind: 'test', count: 2, difficulty: 'medium' });
    expect(res.statusCode, res.body).toBe(200);
    const t = json(res);
    expect(t).toMatchObject({ kind: 'test', title: 'Hujayra tuzilishi — test', answerKey: '1-A, 2-B' });
    expect(t.studentText).toBe(
      '1. Hujayraning boshqaruv markazi qaysi?\n   A) Yadro\n   B) Mitoxondriya\n   C) Ribosoma\n   D) Vakuola\n\n2. Energiya hosil qiluvchi organoid?\n   A) Lizosoma\n   B) Mitoxondriya\n   C) Golji\n   D) Yadrocha',
    );
    expect(t.studentText).not.toContain('irsiy axborot');
    // Only the subject, the grade and the topic reach the AI — no people.
    const req = provider.requests[0]!;
    expect(req.system).toContain('Biologiya, 6-sinf');
    expect(req.messages[0]!.content).toContain('«Hujayra tuzilishi — Hujayra qismlari va vazifalari»');
    expect(req.messages[0]!.content).toContain('2 ta test savoli');
    expect(JSON.stringify(req)).not.toContain('teacher1');
    expect(await repliesToday(s.teacher.user.id)).toBe(1);

    // Then the teacher gives it as homework (edited text, no answer key).
    const hw = await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: t.title, description: t.studentText, dueDate: schoolToday(), topicId: s.topic.id });
    expect(hw.statusCode).toBe(201);
  });

  it('an assignment draft; another teacher’s class, a foreign topic and a broken answer are refused', async () => {
    const s = await school();
    setAiProviderForTests(
      new ScriptedProvider(
        JSON.stringify({ title: 'Hujayra — uy vazifasi', tasks: ['Hujayra rasmini chizing va qismlarini belgilang.', 'Yadro vazifasini 3 jumlada yozing.'], criteria: 'To‘liq va aniq javob — 5' }),
      ),
    );
    const a = json(await s.teacher.client.post('/api/ai/teacher/material', { assignmentId: s.ta.id, topicText: 'Hujayra', kind: 'assignment', count: 2 }));
    expect(a).toMatchObject({ kind: 'assignment', title: 'Hujayra — uy vazifasi' });
    expect(a.studentText).toBe('1. Hujayra rasmini chizing va qismlarini belgilang.\n\n2. Yadro vazifasini 3 jumlada yozing.\n\nBaholash: To‘liq va aniq javob — 5');

    expect((await s.teacher.client.post('/api/ai/teacher/material', { assignmentId: s.ta2.id, kind: 'test', count: 3 })).statusCode).toBe(403);
    // The topic is for grade 6; teacher2 teaches grade 9.
    expect((await s.teacher2.client.post('/api/ai/teacher/material', { assignmentId: s.ta2.id, topicId: s.topic.id, kind: 'test', count: 3 })).statusCode).toBe(400);
    const student = await userClient(app, 'student', 'student1', { classId: s.cls.id });
    expect((await student.client.post('/api/ai/teacher/material', { assignmentId: s.ta.id, kind: 'test', count: 3 })).statusCode).toBe(403);

    // A reply that is not the requested JSON is reported, and the daily reply is given back.
    setAiProviderForTests(new ScriptedProvider('Kechirasiz, test tuza olmayman.'));
    const before = await repliesToday(s.teacher.user.id);
    const bad = await s.teacher.client.post('/api/ai/teacher/material', { assignmentId: s.ta.id, kind: 'test', count: 3 });
    expect([bad.statusCode, json(bad).error.code]).toEqual([502, 'ai_bad_output']);
    expect(await repliesToday(s.teacher.user.id)).toBe(before + 1); // the model did answer (tokens were used)
    setAiProviderForTests(null);
    expect(json(await s.teacher.client.post('/api/ai/teacher/material', { assignmentId: s.ta.id, kind: 'test', count: 3 })).error.code).toBe('ai_disabled');
  });
});

describe('Ziyo for parents and students: only their own records', () => {
  it('a parent’s question about one child carries only that child’s records', async () => {
    const s = await school();
    const kidA = await userClient(app, 'student', 'kida', { classId: s.cls.id });
    const kidB = await userClient(app, 'student', 'kidb', { classId: s.cls2.id });
    const stranger = await userClient(app, 'student', 'stranger', { classId: s.cls2.id });
    const parent = await userClient(app, 'parent', 'parent1');
    await markVerified(parent.user.id, kidA.user.id, kidB.user.id);
    for (const kid of [kidA, kidB]) {
      const { code } = json(await s.admin.client.post(`/api/admin/students/${kid.user.id}/parent-code`));
      expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
    }
    await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: kidA.user.id, value: 5 }] });

    const provider = new ScriptedProvider('Farzandingiz biologiyadan a’lo.');
    setAiProviderForTests(provider);
    const ask = (childId: string) => parent.client.post('/api/ai/chat', { content: 'Natijalarini tushuntirib bering', useMyData: true, childId });
    expect((await ask(kidA.user.id)).statusCode).toBe(200);
    const system = provider.requests[0]!.system;
    expect(system).toContain('Sinf: 6-A');
    expect(system).toContain('1-farzand');
    expect(system).not.toContain('2-farzand');
    expect(system).toContain('Biologiya 5');
    expect(system).not.toContain('9-B');
    expect(system).not.toContain('kida');
    // Another family's child: refused before anything reaches the AI.
    const foreign = await ask(stranger.user.id);
    expect([foreign.statusCode, json(foreign).error.message]).toEqual([403, 'Bu farzand sizga bog‘lanmagan.']);
    expect(provider.requests).toHaveLength(1);
  });
});
