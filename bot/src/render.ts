/** Text renderers for bot messages (Telegram HTML, ≤ 4096 characters). */
import type { Role } from '@m28/core/db/schema.js';
import { AI_PROVIDER_SHORT } from '@m28/core/lib/env-files.js';
import { WEEKDAYS_UZ } from '@m28/core/lib/time.js';
import { listAnnouncements } from '@m28/core/services/announcements.js';
import { listNotifications, markRead } from '@m28/core/services/notifications.js';
import type * as records from '@m28/core/services/records.js';
import type { AssignmentReport, ClassReport, SchoolReport, StudentReport } from '@m28/core/services/reports.js';
import type { homeworkWithStatus } from '@m28/core/services/submissions.js';
import type { TimetableDay } from '@m28/core/services/timetable.js';
import { fmtNum, fmtPct } from '@m28/core/services/pdf.js';
import { clip, esc, STATUS_UZ } from './format.js';
import { CERT_ICON, CERT_UZ, fmtDate, SUBMISSION_ICON, SUBMISSION_UZ } from './ui.js';

type Me = { id: string; role: Role };
type Overview = Awaited<ReturnType<typeof records.studentOverview>>;

const time = (l: { startsAt: string | null; endsAt: string | null }) => (l.startsAt ? ` <i>${l.startsAt}–${l.endsAt}</i>` : '');

/** One day of a class or teacher timetable with times, teachers and rooms. */
/** « (1-guruh)» after a group's lesson. */
const grp = (l: { groupName?: string | null }) => (l.groupName ? ` (${l.groupName})` : '');

export function renderDay(day: TimetableDay | undefined, title: string, mode: 'class' | 'teacher'): string {
  if (!day || day.lessons.length === 0) return `<b>${esc(title)}</b>\nDarslar yo‘q.`;
  return (
    `<b>${esc(title)}</b>\n` +
    day.lessons
      .map(
        (l) =>
          `${l.lessonNumber}.${time(l)} <b>${esc(mode === 'teacher' ? `${l.className}${grp(l)} — ${l.subjectName}` : `${l.subjectName}${grp(l)}`)}</b>${l.room ? ` · ${esc(l.room)}-xona` : ''}` +
          (mode === 'class' ? `\n    ${esc(l.teacherName)}` : ''),
      )
      .join('\n')
  );
}

export function renderWeek(days: TimetableDay[], mode: 'class' | 'teacher'): string {
  const filled = days.filter((d) => d.lessons.length);
  if (filled.length === 0) return 'Dars jadvali hali kiritilmagan.';
  return clip(
    filled
      .map(
        (d) =>
          `<b>${WEEKDAYS_UZ[d.weekday]}</b>\n` +
          d.lessons
            .map(
              (l) =>
                `${l.lessonNumber}.${l.startsAt ? ` ${l.startsAt}` : ''} ${esc(mode === 'teacher' ? `${l.className}${grp(l)} — ${l.subjectName}` : `${l.subjectName}${grp(l)}`)}${l.room ? ` (${esc(l.room)})` : ''}`,
            )
            .join('\n'),
      )
      .join('\n\n'),
  );
}

type HwItem = Awaited<ReturnType<typeof homeworkWithStatus>>[number];

export function homeworkStatusLine(h: HwItem): string {
  if (h.status) return `${SUBMISSION_ICON[h.status]} ${SUBMISSION_UZ[h.status]}${h.gradeValue ? `, baho: <b>${h.gradeValue}</b>` : ''}`;
  return h.overdue ? '⚠️ topshirilmagan, muddati o‘tgan' : '⏳ topshirilmagan';
}

export function renderHomeworkList(items: HwItem[], who?: string): string {
  if (items.length === 0) return 'Yaqin kunlarga uy vazifasi yo‘q.';
  return clip(
    `<b>Uy vazifalari${who ? ` — ${esc(who)}` : ''}</b>\n\n` +
      items.map((h) => `📌 <b>${esc(h.subjectName)}</b>: ${esc(h.title)}\n🗓 Muddat: ${fmtDate(h.dueDate)}${h.topicTitle ? ` · 📚 ${esc(h.topicTitle)}` : ''}\n${homeworkStatusLine(h)}`).join('\n\n') +
      '\n\nBatafsil ko‘rish va topshirish uchun pastdagi tugmani bosing.',
  );
}

export function renderHomeworkDetail(
  hw: { title: string; description: string; dueDate: string; subjectName: string; className?: string; topicTitle: string | null },
  sub: { status: string; text: string; isLate: boolean; feedback: string | null; gradeValue: number | null; files: unknown[]; version: number } | null,
  materials: number,
): string {
  const lines = [`📝 <b>${esc(hw.subjectName)}: ${esc(hw.title)}</b>`, `🗓 Muddat: ${fmtDate(hw.dueDate)}`];
  if (hw.topicTitle) lines.push(`📚 Mavzu: ${esc(hw.topicTitle)}${materials ? ` (${materials} ta material)` : ''}`);
  if (hw.description) lines.push('', esc(hw.description));
  lines.push('');
  if (!sub) lines.push('Holat: ⏳ hali topshirilmagan');
  else {
    lines.push(`Holat: ${SUBMISSION_ICON[sub.status]} ${SUBMISSION_UZ[sub.status]}${sub.isLate ? ' (muddatidan keyin)' : ''}`);
    if (sub.text) lines.push(`Javob: ${esc(sub.text.length > 300 ? `${sub.text.slice(0, 300)}…` : sub.text)}`);
    if (sub.files.length) lines.push(`Fayllar: ${sub.files.length} ta`);
    if (sub.gradeValue) lines.push(`Baho: <b>${sub.gradeValue}</b>`);
    if (sub.feedback) lines.push(`💬 O‘qituvchi izohi: ${esc(sub.feedback)}`);
  }
  return clip(lines.join('\n'));
}

/** "oxirgi 3 kun" / "oxirgi 3 oy" (or the staff view's 60 days) and, without Premium, how to see more. */
function periodOf(o: Overview): { label: string; more: string } {
  if (!o.history) return { label: 'so‘nggi 60 kun', more: '' };
  return {
    label: `oxirgi ${o.history.label}`,
    more: o.history.key === '3d' ? '\n\n⭐ 3 oygacha bo‘lgan baholar va davomat — Premium obunada (saytda yoki ilovada «Premium» bo‘limi).' : '',
  };
}

export function renderGrades(o: Overview): string {
  const p = periodOf(o);
  if (o.grades.length === 0) return `Baholar yo‘q (${p.label}).${p.more}`;
  const avg = o.averages.map((a) => `• ${esc(a.subject)}: <b>${a.average}</b> (${a.count} ta)`).join('\n');
  const last = o.grades
    .slice(0, 10)
    .map((g) => `${fmtDate(g.gradedOn)} — ${esc(g.subjectName)}: <b>${g.value}</b>${g.comment ? ` (${esc(g.comment)})` : ''}`)
    .join('\n');
  return clip(`<b>O‘rtacha baholar</b> (${p.label})\n${avg}\n\n<b>So‘nggi baholar</b>\n${last}${p.more}`);
}

export function renderAttendance(o: Overview): string {
  const p = periodOf(o);
  const s = o.attendance.summary;
  const total = s.present + s.absent + s.late + s.excused;
  if (total === 0) return `Davomat yozuvlari yo‘q (${p.label}).${p.more}`;
  const recent = o.attendance.items
    .filter((i) => i.status !== 'present')
    .slice(0, 10)
    .map((i) => `${fmtDate(i.date)} — ${esc(i.subjectName)}: ${STATUS_UZ[i.status]}`)
    .join('\n');
  return clip(`<b>Davomat (${p.label})</b>\n✅ ${s.present}  ❌ ${s.absent}  ⏰ ${s.late}  📄 ${s.excused}${recent ? `\n\n${recent}` : ''}${p.more}`);
}

export async function renderAnnouncements(me: Me): Promise<string> {
  const items = await listAnnouncements(me, 5);
  if (items.length === 0) return 'E’lonlar yo‘q.';
  return clip(items.map((a) => `📢 <b>${esc(a.title)}</b>\n${esc(a.body)}\n<i>${esc(a.authorName ?? '')} · ${fmtDate(a.createdAt.toISOString().slice(0, 10))}</i>`).join('\n\n'));
}

export async function renderNotifications(me: Me): Promise<string> {
  const { items } = await listNotifications(me.id, 10, 0);
  if (items.length === 0) return 'Bildirishnomalar yo‘q.';
  const unread = items.filter((i) => !i.readAt).map((i) => i.id);
  if (unread.length) await markRead(me.id, unread);
  return clip(items.map((n) => `${n.readAt ? '▫️' : '🔹'} <b>${esc(n.title)}</b>\n${esc(n.body)}`).join('\n\n'));
}

export function renderCertificates(items: { title: string; issuer: string | null; issuedOn: string | null; status: string; reviewNote: string | null }[], who?: string): string {
  if (items.length === 0) return `${who ? `<b>${esc(who)}</b>\n` : ''}Sertifikatlar hali yuklanmagan.`;
  return clip(
    `<b>Sertifikatlar${who ? ` — ${esc(who)}` : ''}</b>\n\n` +
      items
        .map(
          (c) =>
            `${CERT_ICON[c.status]} <b>${esc(c.title)}</b>${c.issuer ? ` — ${esc(c.issuer)}` : ''}${c.issuedOn ? ` (${fmtDate(c.issuedOn)})` : ''}\n${CERT_UZ[c.status]}${c.reviewNote ? `: ${esc(c.reviewNote)}` : ''}`,
        )
        .join('\n\n'),
  );
}

export function renderStudentReport(r: StudentReport): string {
  const subjects = r.subjects.length ? r.subjects.map((s) => `• ${esc(s.subject)}: <b>${fmtNum(s.average)}</b> (${s.count} ta)`).join('\n') : 'Baholar yo‘q';
  return clip(
    [
      `📄 <b>${esc(r.student.fullName)}</b>${r.student.className ? ` — ${esc(r.student.className)}` : ''}`,
      `Davr: ${fmtDate(r.period.from)} — ${fmtDate(r.period.to)}`,
      '',
      `Umumiy o‘rtacha: <b>${fmtNum(r.overallAverage)}</b>`,
      `Davomat: <b>${fmtPct(r.attendance.rate)}</b> (kelmadi: ${r.attendance.absent}, kechikdi: ${r.attendance.late})`,
      `Vazifalar: ${r.homework.submitted} / ${r.homework.assigned} topshirilgan${r.homework.missing ? `, ${r.homework.missing} ta topshirilmagan` : ''}`,
      '',
      subjects,
    ].join('\n'),
  );
}

export function renderAssignmentReport(r: AssignmentReport): string {
  const weak = r.students.filter((s) => s.average !== null && s.average < 3.5).map((s) => `• ${esc(s.fullName)}: ${fmtNum(s.average)}`);
  return clip(
    [
      `📊 <b>${esc(r.assignment.className)} — ${esc(r.assignment.subjectName)}</b>`,
      `Davr: ${fmtDate(r.period.from)} — ${fmtDate(r.period.to)}`,
      '',
      `O‘quvchilar: ${r.summary.students}`,
      `O‘rtacha baho: <b>${fmtNum(r.summary.average)}</b> (${r.summary.gradesCount} ta baho)`,
      `Davomat: <b>${fmtPct(r.summary.attendanceRate)}</b>`,
      `Vazifalar bajarilishi: <b>${fmtPct(r.summary.homeworkRate)}</b> (${r.summary.homeworkCount} ta vazifa)`,
      ...(weak.length ? ['', 'O‘rtachasi 3,5 dan past:', ...weak.slice(0, 15)] : []),
    ].join('\n'),
  );
}

export function renderClassReport(r: ClassReport): string {
  return clip(
    [
      `📈 <b>${esc(r.class.name)} sinf</b> — ${fmtDate(r.period.from)} — ${fmtDate(r.period.to)}`,
      `O‘quvchilar: ${r.summary.students} · O‘rtacha: <b>${fmtNum(r.summary.average)}</b> · Davomat: <b>${fmtPct(r.summary.attendanceRate)}</b> · Vazifalar: <b>${fmtPct(r.summary.homeworkRate)}</b>`,
      '',
      ...(r.subjects.length ? r.subjects.map((s) => `• ${esc(s.subjectName)}: ${fmtNum(s.average)} (${s.gradesCount} ta) — ${esc(s.teacherName)}`) : ['Sinfga fanlar biriktirilmagan']),
    ].join('\n'),
  );
}

export function renderSchoolReport(r: SchoolReport): string {
  if (r.classes.length === 0) return 'Sinflar hali kiritilmagan.';
  return clip(
    `📈 <b>Maktab hisoboti</b> (${fmtDate(r.period.from)} — ${fmtDate(r.period.to)})\n\n` +
      r.classes.map((c) => `<b>${esc(c.className)}</b>: ${c.students} o‘q. · o‘rt. ${fmtNum(c.average)} · dav. ${fmtPct(c.attendanceRate)} · vaz. ${fmtPct(c.homeworkRate)}`).join('\n'),
  );
}

type ImportReportLike = {
  totals: { rows: number; create: number; update: number; skip: number; error: number; warnings: number };
  issues: { row: number; column?: string; message: string; level: string }[];
  extras: Record<string, unknown>;
  format?: string;
  duplicateOf?: { committedAt: string | Date | null } | null;
  ai?: { notes?: string; provider?: string; failed?: { provider: string; message: string }[] };
};

const AI_NAME: Record<string, string> = AI_PROVIDER_SHORT;
const sentence = (s: string) => s.replace(/[.\s]+$/, '');

export function renderImportReport(kindLabel: string, fileName: string, r: ImportReportLike): string {
  const t = r.totals;
  const lines = [
    `📥 <b>${esc(kindLabel)}</b> — ${esc(fileName)}`,
    r.format === 'ai' ? `🤖 PDF/rasm AI orqali o‘qildi${r.ai?.provider ? ` (${AI_NAME[r.ai.provider] ?? esc(r.ai.provider)})` : ''} — har bir qatorni asl hujjat bilan solishtiring.` : '',
    r.ai?.failed?.length ? `Avval urinilgan: ${r.ai.failed.map((f) => `${AI_NAME[f.provider] ?? esc(f.provider)} — ${esc(sentence(f.message))}`).join('; ')}.` : '',
    `Qatorlar: ${t.rows}`,
    `✅ Yangi: ${t.create}  ♻️ Yangilanadi: ${t.update}  ⏭ O‘tkaziladi: ${t.skip}  ❌ Xato: ${t.error}${t.warnings ? `  ⚠️ Ogohlantirish: ${t.warnings}` : ''}`,
  ].filter(Boolean);
  const ex = r.extras as { newClasses?: string[]; newSubjects?: string[]; newAccounts?: Record<string, number>; classesReplaced?: { name: string; before: number; after: number }[] };
  if (ex.newClasses?.length) lines.push(`Yangi sinflar: ${esc(ex.newClasses.join(', '))}`);
  if (ex.newSubjects?.length) lines.push(`Yangi fanlar: ${esc(ex.newSubjects.join(', '))}`);
  const acc = ex.newAccounts;
  if (acc && (acc.students || acc.teachers || acc.parents)) lines.push(`Yangi hisoblar: o‘quvchi ${acc.students ?? 0}, o‘qituvchi ${acc.teachers ?? 0}, ota-ona ${acc.parents ?? 0}`);
  if (ex.classesReplaced?.length) lines.push(`Jadvali yangilanadigan sinflar: ${ex.classesReplaced.map((c) => `${esc(c.name)} (${c.before}→${c.after})`).join(', ')}`);
  if (r.duplicateOf) lines.push('⚠️ Bu fayl avval ham import qilingan.');
  if (r.ai?.notes) lines.push(`AI izohi: ${esc(r.ai.notes)}`);
  const errors = r.issues.filter((i) => i.level === 'error').slice(0, 8);
  if (errors.length) lines.push('', '<b>Xatolar (birinchilari):</b>', ...errors.map((i) => `• ${i.row}-qator${i.column ? `, ${esc(i.column)}` : ''}: ${esc(i.message)}`));
  if (t.create + t.update === 0) lines.push('', 'Saqlanadigan ma’lumot yo‘q.');
  else lines.push('', 'Xato qatorlar saqlanmaydi. Tasdiqlaysizmi?');
  return clip(lines.join('\n'));
}
