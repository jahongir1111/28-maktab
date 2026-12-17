/**
 * A stored file is readable only through the record that references it: a topic material, a
 * homework submission or a certificate. Each has its own visibility rules.
 */
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { canReadChatFile, canReadGroupPhoto } from './chat.js';
import { canReadExamImage } from './exams.js';
import { canReadLibraryFile } from './library.js';
import { canReadLessonFile } from './online-lessons.js';
import { canReadReceipt } from './payment-requests.js';
import { certificates, files, homeworkSubmissions, submissionFiles, topicMaterials, topics, users } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { canViewCertificatesOf } from './certificates.js';
import { assertCanViewStudentWork, homeworkContext } from './submissions.js';
import { canViewTopicScope } from './topics.js';

export async function readableFile(actor: Actor, fileId: string) {
  const file = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!file) throw notFound('Fayl topilmadi');

  const [material] = await db
    .select({ subjectId: topics.subjectId, gradeLevel: topics.gradeLevel })
    .from(topicMaterials)
    .innerJoin(topics, eq(topics.id, topicMaterials.topicId))
    .where(eq(topicMaterials.fileId, fileId));
  if (material) {
    if (await canViewTopicScope(actor, material)) return file;
    throw forbidden();
  }

  const [submission] = await db
    .select({ homeworkId: homeworkSubmissions.homeworkId, studentId: homeworkSubmissions.studentId })
    .from(submissionFiles)
    .innerJoin(homeworkSubmissions, eq(homeworkSubmissions.id, submissionFiles.submissionId))
    .where(eq(submissionFiles.fileId, fileId));
  if (submission) {
    await assertCanViewStudentWork(actor, submission.studentId, await homeworkContext(submission.homeworkId));
    return file;
  }

  const cert = await db.query.certificates.findFirst({ where: eq(certificates.fileId, fileId), columns: { ownerId: true } });
  if (cert) {
    if (await canViewCertificatesOf(actor, cert.ownerId)) return file;
    throw forbidden();
  }
  // A payment receipt: its payer and administrators only (services/payment-requests.ts).
  const receipt = await canReadReceipt(actor, fileId);
  if (receipt === true) return file;
  if (receipt === false) throw notFound('Fayl topilmadi');
  // A library item: the same visibility as the item itself (services/library.ts).
  const library = await canReadLibraryFile(actor, fileId);
  if (library === true) return file;
  if (library === false) throw notFound('Fayl topilmadi');
  // An online lesson's material or video: those who see the lesson (the video from «Darsga kirish» on).
  const lesson = await canReadLessonFile(actor, fileId);
  if (lesson === true) return file;
  if (lesson === false) throw notFound('Fayl topilmadi');
  // A test question's picture: the test's teacher, its students (once they started it), their parents.
  const examImage = await canReadExamImage(actor, fileId);
  if (examImage === true) return file;
  if (examImage === false) throw notFound('Fayl topilmadi');
  // A chat picture, file, voice message or video: the conversation's people (and a parent's read-only view of their
  // child's conversation with staff) — services/chat.ts; a deleted message's file is closed.
  const chatFile = await canReadChatFile(actor, fileId);
  if (chatFile === true) return file;
  if (chatFile === false) throw notFound('Fayl topilmadi');
  // A group's photo: the group's people (services/chat.ts).
  const groupPhoto = await canReadGroupPhoto(actor, fileId);
  if (groupPhoto === true) return file;
  if (groupPhoto === false) throw notFound('Fayl topilmadi');
  // A profile photo: the people of the same school (row level security already keeps other schools out).
  if (file.kind === 'avatar') {
    const [owner] = await db
      .select({ avatar: users.avatarFileId })
      .from(users)
      .where(eq(users.id, file.ownerId ?? '00000000-0000-0000-0000-000000000000'))
      .limit(1);
    if (owner?.avatar === file.id) return file;
    throw notFound('Fayl topilmadi');
  }
  // Unreferenced file (should not exist): nobody may read it.
  throw notFound('Fayl topilmadi');
}
