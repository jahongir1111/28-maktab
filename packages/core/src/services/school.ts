import { and, desc, eq, sql } from 'drizzle-orm';
import { asPlatform, currentTenant, db, requireSchoolId } from '../db/index.js';
import { announcements, schools, schoolSettings } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { isLoginStyle, type LoginStyle } from '../lib/text.js';
import { audit } from './audit.js';
import { checkedName, PLATFORM_NAME, schoolLogoUrl } from './branding.js';
import { publishToSchool } from './events.js';

/** The running code's school, or null in platform mode (no school settings apply there). */
function schoolOrNull(): string | null {
  const t = currentTenant();
  return t.platform ? null : t.schoolId;
}

/** How the school makes new logins (its administrator's choice; «familiya.ism» until chosen). */
export async function getLoginStyle(): Promise<LoginStyle> {
  const schoolId = schoolOrNull();
  if (!schoolId) return 'familiya.ism';
  const row = await db.query.schoolSettings.findFirst({ columns: { loginStyle: true }, where: eq(schoolSettings.schoolId, schoolId) });
  const style = row?.loginStyle;
  return isLoginStyle(style) ? style : 'familiya.ism';
}

/**
 * The hash of the school's common first password for students, or null (each new student gets a random
 * temporary password). For setting passwords only — never sent to a client, logged or audited.
 */
export async function getStudentPasswordHash(): Promise<string | null> {
  const schoolId = schoolOrNull();
  if (!schoolId) return null;
  const row = await db.query.schoolSettings.findFirst({ columns: { studentPasswordHash: true }, where: eq(schoolSettings.schoolId, schoolId) });
  return row?.studentPasswordHash ?? null;
}

export type SchoolProfile = {
  name: string;
  officialName: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  telegramChannel: string | null;
  workingHours: string | null;
  about: string | null;
  updatedAt: string | null;
  /** The school's own logo (GET /api/public/schools/:id/logo?v=…) or null — the built-in 3D crest. */
  logoUrl: string | null;
  /** The cabinet's colour (branding.ts SCHOOL_COLORS) or null — the platform's standard. */
  color: string | null;
};

const EMPTY: SchoolProfile = {
  name: PLATFORM_NAME,
  officialName: null,
  address: null,
  phone: null,
  email: null,
  website: null,
  telegramChannel: null,
  workingHours: null,
  about: null,
  updatedAt: null,
  logoUrl: null,
  color: null,
};

/**
 * The school's profile. Fields stay null until an admin fills them in — nothing is invented. The name is the
 * school's own record (schools.name — what the platform's list and people's menus show), never the platform's.
 */
export async function getSchoolProfile(): Promise<SchoolProfile> {
  const schoolId = requireSchoolId();
  const [row, record] = await Promise.all([
    db.query.schoolSettings.findFirst({ where: eq(schoolSettings.schoolId, schoolId) }),
    asPlatform(() => db.query.schools.findFirst({ columns: { name: true }, where: eq(schools.id, schoolId) })),
  ]);
  const name = record?.name?.trim() || row?.name?.trim() || PLATFORM_NAME;
  if (!row) return { ...EMPTY, name };
  return {
    name,
    officialName: row.officialName,
    address: row.address,
    phone: row.phone,
    email: row.email,
    website: row.website,
    telegramChannel: row.telegramChannel,
    workingHours: row.workingHours,
    about: row.about,
    updatedAt: row.updatedAt.toISOString(),
    logoUrl: schoolLogoUrl(schoolId, row.logoUpdatedAt, row.logoKey),
    color: row.brandColor ?? null,
  };
}

export type SchoolPatch = Partial<Omit<SchoolProfile, 'updatedAt' | 'logoUrl' | 'color'>>;

/**
 * The school's administration (the director) edits its own school's profile — never another school's (the
 * school comes from the signed-in session) and never the platform's name. A new name reaches every open page
 * and app of this school at once.
 */
export async function updateSchoolProfile(actorId: string, patch: SchoolPatch): Promise<SchoolProfile> {
  const values = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as SchoolPatch;
  if (values.name !== undefined) values.name = checkedName(values.name);
  const schoolId = requireSchoolId();
  let renamed: { from: string; to: string } | null = null;
  await db.transaction(async (tx) => {
    const record = await asPlatform(() => db.query.schools.findFirst({ columns: { name: true }, where: eq(schools.id, schoolId) }));
    const current = record?.name ?? PLATFORM_NAME;
    await tx
      .insert(schoolSettings)
      .values({ schoolId, ...values, name: values.name ?? current, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { ...values, updatedBy: actorId, updatedAt: sql`now()` } });
    if (values.name && values.name !== current) renamed = { from: current, to: values.name };
    await audit(tx, actorId, 'school.update', 'school', schoolId, { fields: Object.keys(values), ...(renamed ? { renamed } : {}) });
  });
  // The school's own record carries the same name (people's menus, the platform's list of schools).
  if (renamed) {
    const to = (renamed as { to: string }).to;
    await asPlatform(() => db.update(schools).set({ name: to }).where(eq(schools.id, schoolId)));
    await publishToSchool(schoolId, 'brand', { scope: 'school' });
  }
  return getSchoolProfile();
}

/** Announcements an admin chose to publish on the public website. No author names. */
export async function publicNews(limit: number) {
  return db
    .select({ id: announcements.id, title: announcements.title, body: announcements.body, createdAt: announcements.createdAt })
    .from(announcements)
    .where(and(eq(announcements.isPublic, true)))
    .orderBy(desc(announcements.createdAt))
    .limit(limit);
}

/** A test's length when its file does not say: the administrator's choice, 30 minutes until set. */
export const EXAM_MINUTES_FALLBACK = 30;

export async function getExamDefaultMinutes(): Promise<number> {
  const row = await db.query.schoolSettings.findFirst({ columns: { examDefaultMinutes: true }, where: eq(schoolSettings.schoolId, requireSchoolId()) });
  return row?.examDefaultMinutes ?? EXAM_MINUTES_FALLBACK;
}

export async function setExamDefaultMinutes(actorId: string, minutes: number): Promise<number> {
  if (!(Number.isInteger(minutes) && minutes >= 5 && minutes <= 300)) throw badRequest('Standart davomiylik 5–300 daqiqa bo‘lishi kerak', 'bad_minutes');
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { examDefaultMinutes: true }, where: eq(schoolSettings.schoolId, schoolId) });
    await tx
      .insert(schoolSettings)
      .values({ schoolId, examDefaultMinutes: minutes, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { examDefaultMinutes: minutes, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.exam_defaults', 'school', schoolId, { from: before?.examDefaultMinutes ?? EXAM_MINUTES_FALLBACK, to: minutes });
  });
  return minutes;
}

/** How long live-lesson and meeting recordings are kept (days, each 1–365; school settings). */
export async function getRecordingRetention(): Promise<{ lessonDays: number; meetingDays: number }> {
  const row = await db.query.schoolSettings.findFirst({ columns: { lessonRecordingDays: true, meetingRecordingDays: true }, where: eq(schoolSettings.schoolId, requireSchoolId()) });
  return { lessonDays: row?.lessonRecordingDays ?? 90, meetingDays: row?.meetingRecordingDays ?? 60 };
}

/** A new period applies to recordings saved from now on (those already kept keep their own end date). */
export async function setRecordingRetention(actorId: string, input: { lessonDays: number; meetingDays: number }) {
  for (const n of [input.lessonDays, input.meetingDays]) if (!(Number.isInteger(n) && n >= 1 && n <= 365)) throw badRequest('Saqlash muddati 1–365 kun bo‘lishi kerak', 'bad_days');
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { lessonRecordingDays: true, meetingRecordingDays: true }, where: eq(schoolSettings.schoolId, schoolId) });
    const set = { lessonRecordingDays: input.lessonDays, meetingRecordingDays: input.meetingDays };
    await tx
      .insert(schoolSettings)
      .values({ schoolId, ...set, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { ...set, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.recording_retention', 'school', schoolId, {
      from: `${before?.lessonRecordingDays ?? 90}/${before?.meetingRecordingDays ?? 60}`,
      to: `${input.lessonDays}/${input.meetingDays}`,
    });
  });
  return getRecordingRetention();
}
