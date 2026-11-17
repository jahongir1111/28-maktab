/**
 * «Fayldan test»: the teacher uploads a Word, PDF, Excel, CSV or text file; the server reads the
 * questions (import/test-file — never adding anything the file does not say), stores the question
 * pictures (only that teacher can see them until the test is saved) and returns a ready test to check:
 * every question with its problems, the answers waiting for confirmation, and the title, topic and
 * length found in the file. The teacher then picks only the day and the start time: scheduleExam.
 */
import { and, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { examQuestions, files } from '../db/schema.js';
import { forbidden } from '../lib/errors.js';
import { deleteStored } from '../lib/storage.js';
import { readTestFile } from '../import/test-file/index.js';
import type { Actor } from './access.js';
import { getExamDefaultMinutes } from './school.js';
import { withStoredFiles } from './filestore.js';

const ext = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

/** A file name made readable as a title: «biologiya_7-sinf.docx» → «biologiya 7-sinf». */
const titleFromName = (name: string) =>
  name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200) || null;

export async function importTestFile(actor: Actor, input: { buffer: Buffer; fileName: string }) {
  if (actor.role !== 'teacher' && actor.role !== 'admin') throw forbidden('Testni faqat o‘qituvchi yoki ma’muriyat yuklaydi');
  const parsed = await readTestFile(input.buffer, input.fileName, { userId: actor.id });
  const paths = [...parsed.images.keys()];
  const stored = new Map<string, string>();
  if (paths.length) {
    const rows = await withStoredFiles(
      actor.id,
      'exam_image',
      paths.map((p, i) => ({ buffer: parsed.images.get(p)!.data, originalName: `savol-rasmi-${i + 1}.${ext(parsed.images.get(p)!.mime)}` })),
      ['image/jpeg', 'image/png', 'image/webp'],
      async (_tx, r) => r,
    );
    for (const [i, p] of paths.entries()) stored.set(p, rows[i]!.id);
  }
  const questions = parsed.questions.map(({ image, ...q }) => {
    const imageId = image ? (stored.get(image) ?? null) : null;
    return { ...q, imageId, imageUrl: imageId ? `/api/files/${imageId}` : null };
  });
  const errors = questions.filter((q) => q.issues.some((i) => i.level === 'error')).length;
  const unconfirmed = questions.filter((q) => q.needsConfirm).length;
  return {
    format: parsed.format,
    fileName: input.fileName.slice(0, 200),
    title: parsed.title ?? titleFromName(input.fileName),
    topic: parsed.topic,
    timeLimitMin: parsed.timeLimitMin,
    defaultTimeLimitMin: await getExamDefaultMinutes(),
    readByAi: Boolean(parsed.readByAi),
    questions,
    notes: parsed.notes,
    summary: { questions: questions.length, errors, unconfirmed, images: stored.size },
  };
}

/**
 * Pictures uploaded with a file whose test was never saved: removed after a day (jobs.ts). Pictures of
 * saved tests stay; a question changed later can leave its old picture behind — removed the same way.
 */
export async function cleanupExamImages(olderThanHours = 24): Promise<number> {
  const old = await db
    .select({ id: files.id, key: files.storageKey })
    .from(files)
    .where(
      and(
        sql`${files.kind}::text = 'exam_image'`,
        lt(files.createdAt, new Date(Date.now() - olderThanHours * 3_600_000)),
        isNull(sql`(select 1 from ${examQuestions} q where q.image_file_id = ${files.id} limit 1)`),
      ),
    )
    .limit(500);
  if (!old.length) return 0;
  const gone = await db
    .delete(files)
    .where(
      and(
        inArray(
          files.id,
          old.map((o) => o.id),
        ),
        isNull(sql`(select 1 from ${examQuestions} q where q.image_file_id = ${files.id} limit 1)`),
      ),
    )
    .returning({ key: files.storageKey });
  await Promise.all(gone.map((g) => deleteStored(g.key)));
  return gone.length;
}
