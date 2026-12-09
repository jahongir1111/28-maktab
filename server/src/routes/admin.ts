import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { env } from '../config.js';
import { pool, db } from '@m28/core/db/index.js';
import { ROLES } from '@m28/core/db/schema.js';
import { adminStats } from '@m28/core/services/stats.js';
import { idParam, paging, parse, text, uuid } from '@m28/core/lib/validate.js';
import { requireRole } from '../auth/session.js';
import { badRequest } from '@m28/core/lib/errors.js';
import { readMultipart, sendDownload } from '../http/multipart.js';
import { clearSchoolLogo, LOGO_MAX_BYTES, SCHOOL_COLORS, setSchoolColor, setSchoolLogo } from '@m28/core/services/branding.js';
import * as academic from '@m28/core/services/academic.js';
import { assignHomeroom, teacherHomeroom, unassignHomeroom } from '@m28/core/services/homeroom.js';
import * as groups from '@m28/core/services/groups.js';
import { listAudit } from '@m28/core/services/audit.js';
import { issueParentCode, parentsOf, unlinkParent } from '@m28/core/services/linking.js';
import { classAudience } from '@m28/core/services/records.js';
import { createNotifications, dispatchNotifications } from '@m28/core/services/notifications.js';
import { createUser, deleteUnusedUser, listUsers, resetPassword, suggestLogin, updateUser } from '@m28/core/services/users.js';
import { DEFAULT_EXPORT_COLUMNS, type ExportColumn, exportStudentList, isExportColumn } from '@m28/core/services/student-export.js';
import { aiEnabled } from '@m28/core/ai/provider.js';
import { extractionAvailable } from '@m28/core/ai/extract.js';
import { readBotStatus } from '@m28/core/services/bots.js';
import { aiOverview } from '@m28/core/services/ai-monitor.js';
import { getExamDefaultMinutes, getRecordingRetention, getSchoolProfile, setExamDefaultMinutes, setRecordingRetention, updateSchoolProfile } from '@m28/core/services/school.js';
import { applyToWaitingStudents, clearStudentPassword, getStudentAccountSettings, setLoginStyle, setStudentPassword } from '@m28/core/services/student-accounts.js';
import { getLanguageSettings, setSchoolLanguages } from '@m28/core/services/languages.js';
import { LOGIN_STYLES } from '@m28/core/lib/text.js';
import { liveHealth } from '@m28/core/services/live.js';
import { ffmpegAvailable } from '@m28/core/services/live-recordings.js';
import { getSchoolZone, setSchoolZone, ZONE_MAX_RADIUS_M, ZONE_MIN_RADIUS_M, zoneHistory } from '@m28/core/services/school-zone.js';
import { mySchoolSubscription } from '@m28/core/services/school-subscriptions.js';
import { WEEKDAYS_UZ } from '@m28/core/lib/time.js';

const role = z.enum(ROLES);
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
/** Empty strings from cleared form fields become null. */
const blankToNull = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), schema);

const SchoolBody = z.object({
  name: text(2, 80).optional(),
  officialName: blankToNull(z.string().trim().max(200).nullable()).optional(),
  address: blankToNull(z.string().trim().max(300).nullable()).optional(),
  phone: blankToNull(
    z
      .string()
      .trim()
      .max(40)
      .regex(/^[+0-9()\-\s]{5,}$/, 'Telefon raqami noto‘g‘ri')
      .nullable(),
  ).optional(),
  email: blankToNull(z.string().trim().max(120).email('Email manzili noto‘g‘ri').nullable()).optional(),
  website: blankToNull(
    z
      .string()
      .trim()
      .max(200)
      .regex(/^https?:\/\/[^\s]+$/i, 'Sayt manzili http:// yoki https:// bilan boshlansin')
      .nullable(),
  ).optional(),
  telegramChannel: blankToNull(
    z
      .string()
      .trim()
      .max(100)
      .transform((v) => v.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@/, ''))
      .refine((v) => /^[A-Za-z0-9_]{4,32}$/.test(v), 'Telegram kanal: @username yoki https://t.me/username ko‘rinishida kiriting')
      .transform((v) => `https://t.me/${v}`)
      .nullable(),
  ).optional(),
  workingHours: blankToNull(z.string().trim().max(120).nullable()).optional(),
  about: blankToNull(z.string().trim().max(1200).nullable()).optional(),
});

export async function adminRoutes(app: FastifyInstance) {
  // ---- Overview (real counts only) ----
  app.get('/api/admin/stats', async (request) => {
    requireRole(request, 'admin');
    return adminStats();
  });

  app.get('/api/admin/system', async (request) => {
    requireRole(request, 'admin');
    const started = Date.now();
    let dbOk = false;
    try {
      await db.execute(sql`select 1`);
      dbOk = true;
    } catch {
      dbOk = false;
    }
    return {
      database: { ok: dbOk, latencyMs: Date.now() - started, pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } },
      bots: await readBotStatus(),
      // What the AI can do on this server (no key material is ever returned).
      ai: {
        assistant: aiEnabled(),
        importReading: extractionAvailable(),
        // Real state from answers and checks; the AI page has the details.
        providers: (await aiOverview()).providers.map((p) => ({
          name: p.name,
          label: p.label,
          configured: p.configured,
          role: p.role,
          model: p.model,
          lastOkAt: p.status?.lastOkAt ?? null,
          lastErrorAt: p.status?.lastErrorAt ?? null,
          lastErrorHint: p.status?.lastErrorHint ?? null,
          lastCheckOk: p.status?.lastCheckOk ?? null,
          lastCheckAt: p.status?.lastCheckAt ?? null,
        })),
      },
      storage: { maxUploadMb: env.MAX_UPLOAD_MB },
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
    };
  });

  // ---- School profile (shown on the public website) ----
  // ---- The site's logo (the name is the school profile's «Qisqa nom»): website, app and public pages ----
  app.post('/api/admin/school/logo', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: LOGO_MAX_BYTES });
    if (!files[0]) throw badRequest('Logotip fayli yuborilmadi', 'no_file');
    return setSchoolLogo(me.id, files[0]);
  });
  app.delete('/api/admin/school/logo', async (request) => {
    const me = requireRole(request, 'admin');
    return clearSchoolLogo(me.id);
  });
  // ---- The cabinet's colour for everyone of this school (one of the offered colours, or the standard) ----
  app.get('/api/admin/school/colors', async (request) => {
    requireRole(request, 'admin');
    return { items: SCHOOL_COLORS };
  });
  app.put('/api/admin/school/color', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ color: z.string().trim().max(9).nullable() }), request.body);
    return setSchoolColor(me.id, body.color);
  });

  app.get('/api/admin/school', async (request) => {
    requireRole(request, 'admin');
    return { school: await getSchoolProfile() };
  });
  app.put('/api/admin/school', async (request) => {
    const me = requireRole(request, 'admin');
    return { school: await updateSchoolProfile(me.id, parse(SchoolBody, request.body)) };
  });
  // The school's own tariff on the platform (set by the platform owner; row level security: only its own).
  app.get('/api/admin/school/subscription', async (request) => {
    requireRole(request, 'admin');
    return { subscription: await mySchoolSubscription() };
  });

  // ---- Tests: the length used when a test file does not say ----
  app.get('/api/admin/settings/exams', async (request) => {
    requireRole(request, 'admin');
    return { examDefaultMinutes: await getExamDefaultMinutes() };
  });
  app.put('/api/admin/settings/exams', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ examDefaultMinutes: z.number().int().min(5, 'Kamida 5 daqiqa').max(300, 'Ko‘pi bilan 300 daqiqa') }), request.body);
    return { examDefaultMinutes: await setExamDefaultMinutes(me.id, body.examDefaultMinutes) };
  });

  // ---- Live lessons and meetings: how long recordings are kept, and whether live video works here ----
  app.get('/api/admin/settings/recordings', async (request) => {
    requireRole(request, 'admin');
    const [retention, health, converts] = await Promise.all([getRecordingRetention(), liveHealth(), ffmpegAvailable()]);
    return { ...retention, live: health, converts, maxMb: env.RECORDING_MAX_MB };
  });
  app.put('/api/admin/settings/recordings', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ lessonDays: z.number().int().min(1).max(365), meetingDays: z.number().int().min(1).max(365) }), request.body);
    return setRecordingRetention(me.id, body);
  });

  // ---- The school's area: centre, radius, hours (the school's own place — never a person's position) ----
  app.get('/api/admin/settings/zone', async (request) => {
    requireRole(request, 'admin');
    return getSchoolZone();
  });
  // Who changed the area and when (from the audit log).
  app.get('/api/admin/settings/zone/history', async (request) => {
    requireRole(request, 'admin');
    return zoneHistory();
  });
  app.put('/api/admin/settings/zone', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(
      z.object({
        lat: z.number().min(-90).max(90).nullable(),
        lng: z.number().min(-180).max(180).nullable(),
        radiusM: z.number().int().min(ZONE_MIN_RADIUS_M).max(ZONE_MAX_RADIUS_M).nullable(),
        fromMin: z.number().int().min(0).max(1439),
        toMin: z.number().int().min(1).max(1440),
        days: z.number().int().min(1).max(127),
      }),
      request.body,
    );
    return setSchoolZone(me.id, body);
  });

  // ---- Interface languages: which ones the school offers (each person picks one in their profile) ----
  app.get('/api/admin/settings/languages', async (request) => {
    requireRole(request, 'admin');
    return getLanguageSettings();
  });
  app.put('/api/admin/settings/languages', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ languages: z.array(z.string().max(16)).max(10) }), request.body);
    return setSchoolLanguages(me.id, body.languages);
  });

  // ---- Students' accounts: the login style of new accounts, a common first password, applying them ----
  app.get('/api/admin/settings/student-accounts', async (request) => {
    requireRole(request, 'admin');
    return getStudentAccountSettings();
  });
  app.put('/api/admin/settings/student-accounts/login-style', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ loginStyle: z.enum(LOGIN_STYLES) }), request.body);
    return setLoginStyle(me.id, body.loginStyle);
  });
  // The password is hashed at once; it is never stored, logged, audited or sent back.
  app.put('/api/admin/settings/student-accounts/password', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ password: z.string().min(1, 'Parolni kiriting').max(128) }), request.body);
    return setStudentPassword(me.id, body.password);
  });
  app.delete('/api/admin/settings/student-accounts/password', async (request) => {
    const me = requireRole(request, 'admin');
    return clearStudentPassword(me.id);
  });
  app.post('/api/admin/settings/student-accounts/apply', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ password: z.boolean(), logins: z.boolean() }), request.body);
    return applyToWaitingStudents(me.id, body);
  });

  // ---- Users ----
  app.get('/api/admin/users', async (request) => {
    requireRole(request, 'admin');
    const q = parse(paging.extend({ role: role.optional(), q: z.string().trim().max(60).optional(), classId: uuid.optional() }), request.query);
    return listUsers({ ...q, q: q.q || undefined });
  });

  // The login the form shows before saving (the next free one in the school's style — «familiya.ism» or
  // «ism.familiya»); creating without a login uses the same rule.
  app.get('/api/admin/users/login-suggestion', async (request) => {
    requireRole(request, 'admin');
    const { fullName } = parse(z.object({ fullName: text(3, 120) }), request.query);
    return { login: await suggestLogin(fullName) };
  });

  app.post('/api/admin/users', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ role, login: z.string().trim().max(40).nullable().optional(), fullName: text(3, 120), phone: nullableText(30), classId: uuid.nullable().optional() }), request.body);
    const res = await createUser(me.id, body);
    reply.code(201);
    return res;
  });

  app.patch('/api/admin/users/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ fullName: text(3, 120).optional(), phone: nullableText(30), isActive: z.boolean().optional(), classId: uuid.nullable().optional() }), request.body);
    return { user: await updateUser(me.id, id, body) };
  });

  /** Student list as PDF: all, a class, a group or a search; chosen columns; never passwords. */
  app.get('/api/admin/students/export.pdf', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin');
    const q = parse(
      z.object({
        classId: uuid.optional(),
        groupId: uuid.optional(),
        q: z.string().trim().max(100).optional(),
        inactive: z.enum(['0', '1']).optional(),
        columns: z
          .string()
          .max(300)
          .optional()
          .transform((v, ctx) => {
            if (!v) return DEFAULT_EXPORT_COLUMNS;
            const list = v
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean);
            const bad = list.filter((c) => !isExportColumn(c));
            if (bad.length || list.length === 0) {
              ctx.addIssue({ code: 'custom', message: `Noma’lum ustun: ${bad.join(', ') || '—'}` });
              return z.NEVER;
            }
            return list as ExportColumn[];
          }),
      }),
      request.query,
    );
    const { pdf, fileName } = await exportStudentList(me, { classId: q.classId, groupId: q.groupId, q: q.q, includeInactive: q.inactive === '1' }, q.columns);
    return sendDownload(reply, pdf, 'application/pdf', fileName);
  });
  /** Only an unused account can be deleted (otherwise 409 account_in_use: deactivate it instead). */
  app.delete('/api/admin/users/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return await deleteUnusedUser(me.id, id);
  });
  app.post('/api/admin/users/:id/reset-password', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return resetPassword(me.id, id);
  });

  app.post('/api/admin/students/:id/parent-code', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return issueParentCode(me.id, id);
  });

  app.get('/api/admin/students/:id/parents', async (request) => {
    requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { items: await parentsOf(id) };
  });

  app.delete('/api/admin/students/:id/parents/:parentId', async (request) => {
    const me = requireRole(request, 'admin');
    const p = parse(z.object({ id: uuid, parentId: uuid }), request.params);
    await unlinkParent(me.id, p.parentId, p.id);
    return { ok: true };
  });

  // ---- Classes ----
  app.get('/api/admin/classes', async (request) => {
    requireRole(request, 'admin');
    return { items: await academic.listClasses() };
  });
  const classBody = z.object({
    name: text(1, 20),
    gradeLevel: z.number().int().min(1).max(11),
    room: nullableText(30),
    homeroomTeacherId: uuid.nullable().optional(),
    shift: z.union([z.literal(1), z.literal(2)]).optional(),
  });
  app.post('/api/admin/classes', async (request, reply) => {
    const me = requireRole(request, 'admin');
    reply.code(201);
    return { item: await academic.createClass(me.id, parse(classBody, request.body)) };
  });
  app.patch('/api/admin/classes/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { item: await academic.updateClass(me.id, id, parse(classBody.partial(), request.body)) };
  });
  app.delete('/api/admin/classes/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await academic.deleteClass(me.id, id);
    return { ok: true };
  });

  // ---- The homeroom teacher («sinf rahbari») from the teacher's card: the classes they lead, assign, release ----
  app.get('/api/admin/teachers/:id/homeroom', async (request) => {
    requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return teacherHomeroom(id);
  });
  /** 409 `homeroom_taken` (with who leads it now) unless `replace: true` — taking a class over is never silent. */
  app.post('/api/admin/teachers/:id/homeroom', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ classId: uuid, replace: z.boolean().optional() }), request.body);
    return assignHomeroom(me.id, id, body.classId, { replace: body.replace });
  });
  app.delete('/api/admin/teachers/:id/homeroom/:classId', async (request) => {
    const me = requireRole(request, 'admin');
    const p = parse(z.object({ id: uuid, classId: uuid }), request.params);
    return unassignHomeroom(me.id, p.id, p.classId);
  });

  // ---- Class groups («1-guruh», «2-guruh»…) in divisions («Asosiy», «Texnologiya»…) ----
  app.get('/api/admin/classes/:id/groups', async (request) => {
    requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const [items, students] = await Promise.all([groups.listGroups(id), groups.classRoster(id)]);
    return { items, divisions: groups.divisionsOf(items), students };
  });
  app.post('/api/admin/classes/:id/groups', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ name: text(1, 60), division: text(1, 40).nullish() }), request.body);
    reply.code(201);
    return { item: await groups.createGroup(me.id, id, body.name, body.division) };
  });
  /** Divide a class (one division of it) into 2–4 groups by the alphabetical list (then adjust by hand). */
  app.post('/api/admin/classes/:id/groups/split', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ parts: z.number().int().min(2).max(4), division: text(1, 40).nullish() }), request.body);
    return { items: await groups.splitClass(me.id, id, body.parts, body.division) };
  });
  /** Rename a division (all its groups); two divisions are never merged. */
  app.patch('/api/admin/classes/:id/divisions', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ from: text(1, 40), to: text(1, 40) }), request.body);
    return await groups.renameDivision(me.id, id, body.from, body.to);
  });
  /** Rename a group and/or move it to another division (checked: members and lesson times). */
  app.patch('/api/admin/groups/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({ name: text(1, 60).optional(), division: text(1, 40).optional() }).refine((b) => b.name !== undefined || b.division !== undefined, 'Nom yoki bo‘linish kerak'),
      request.body,
    );
    let item = body.name !== undefined ? await groups.renameGroup(me.id, id, body.name) : null;
    if (body.division !== undefined) item = await groups.moveGroupToDivision(me.id, id, body.division);
    return { item };
  });
  app.delete('/api/admin/groups/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await groups.deleteGroup(me.id, id);
    return { ok: true };
  });
  /** Members of a group. A student of another group is moved only with move: true (never silently). */
  app.put('/api/admin/groups/:id/members', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ studentIds: z.array(uuid).max(200), move: z.boolean().optional() }), request.body);
    return { change: await groups.setGroupMembers(me.id, id, body.studentIds, { move: body.move }) };
  });

  // ---- Subjects ----
  app.get('/api/admin/subjects', async (request) => {
    requireRole(request, 'admin');
    return { items: await academic.listSubjects() };
  });
  app.post('/api/admin/subjects', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ name: text(2, 60) }), request.body);
    reply.code(201);
    return { item: await academic.createSubject(me.id, body.name) };
  });
  app.patch('/api/admin/subjects/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ name: text(2, 60) }), request.body);
    return { item: await academic.renameSubject(me.id, id, body.name) };
  });
  app.delete('/api/admin/subjects/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await academic.deleteSubject(me.id, id);
    return { ok: true };
  });

  // ---- Teaching assignments ----
  app.get('/api/admin/assignments', async (request) => {
    requireRole(request, 'admin');
    const q = parse(z.object({ teacherId: uuid.optional(), classId: uuid.optional() }), request.query);
    return { items: await academic.listAssignments(q) };
  });
  app.post('/api/admin/assignments', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ teacherId: uuid, classId: uuid, subjectId: uuid, groupId: uuid.nullable().optional() }), request.body);
    reply.code(201);
    return { item: await academic.createAssignment(me.id, body) };
  });
  /** Another teacher takes over the assignment (its grades, homework and attendance stay). */
  app.patch('/api/admin/assignments/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ teacherId: uuid }), request.body);
    return { item: await academic.changeAssignmentTeacher(me.id, id, body.teacherId) };
  });
  app.delete('/api/admin/assignments/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await academic.deleteAssignment(me.id, id);
    return { ok: true };
  });

  // ---- Schedule ----
  app.put('/api/admin/schedule', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(
      z.object({ assignmentId: uuid, weekday: z.number().int().min(1).max(6), lessonNumber: z.number().int().min(1).max(10), room: nullableText(30), replaceId: uuid.nullish() }),
      request.body,
    );
    const { row, classId } = await academic.setScheduleSlot(me.id, body);
    await notifyScheduleChange(classId, `${WEEKDAYS_UZ[body.weekday]}, ${body.lessonNumber}-dars o‘zgardi`);
    return { item: row };
  });
  app.delete('/api/admin/schedule/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const removed = await academic.deleteScheduleSlot(me.id, id);
    await notifyScheduleChange(removed.classId, `${WEEKDAYS_UZ[removed.weekday]}, ${removed.lessonNumber}-dars olib tashlandi`);
    return { ok: true };
  });

  // ---- Audit ----
  app.get('/api/admin/audit', async (request) => {
    requireRole(request, 'admin');
    const q = parse(
      paging.extend({
        group: z
          .string()
          .regex(/^[a-z_]{2,20}$/)
          .optional(),
        actorId: uuid.optional(),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
      request.query,
    );
    return listAudit(q.limit, q.offset, { group: q.group, actorId: q.actorId, from: q.from, to: q.to });
  });
}

async function notifyScheduleChange(classId: string, body: string) {
  const { studentIds, parents } = await classAudience(classId);
  const recipients = [...new Set([...studentIds, ...[...parents.values()].flat()])];
  if (recipients.length === 0) return;
  const ids = await createNotifications(
    db,
    recipients.map((uid) => ({ userId: uid, kind: 'schedule', title: 'Dars jadvali o‘zgardi', body })),
  );
  dispatchNotifications(ids);
}
