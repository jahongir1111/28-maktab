/**
 * «Maktab qo‘shish»: the platform owner adds a school directly (or prepares one created from an application)
 * and sets it up like an existing school — by default 28-Global maktab, the platform's own school. Only the
 * school's setup is copied, never people or their records:
 *
 * - subjects (names); the bell schedule of both shifts;
 * - settings: a test's default length, how long recordings are kept, how new logins look, interface
 *   languages, the hours and weekdays of the school area (not its place — that is each school's own);
 * - Ziyo AI rules (who may ask, daily limits, the named monthly price — not a trial or its people);
 * - optionally the list of classes (name, grade, shift — no homeroom teacher, no room).
 *
 * Never copied: the payment card, the logo, the students' common first password, the school's own texts
 * (about, phone, channel), the area's centre. Copying only adds — what the school already has (a subject or
 * class of the same name, a lesson number's time) stays as it is; settings and AI rules are copied only into
 * a school that has not been activated yet (afterwards its own administration decides them).
 *
 * Refused while the database cannot keep schools apart (role m28_app, docs/MULTI_SCHOOL.md): without row
 * level security another school's subjects would show up in this school's lists.
 */
import { and, eq, ne } from 'drizzle-orm';
import { asPlatform, db, schoolsIsolated, withSchool } from '../db/index.js';
import { aiPolicies, classes, DEFAULT_SCHOOL_ID, lessonTimes, schoolSettings, schools, subjects } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { audit } from './audit.js';
import { activateSchool, getSchool, SCHOOL_STATUS_UZ, type ActivateInput } from './schools.js';

export const COPY_PARTS = ['subjects', 'bells', 'settings', 'ai', 'classes'] as const;
export type CopyPart = (typeof COPY_PARTS)[number];
/** What a new school gets unless the owner unticks it (classes are each school's own — off by default). */
export const DEFAULT_COPY: CopyPart[] = ['subjects', 'bells', 'settings', 'ai'];

export const COPY_PART_UZ: Record<CopyPart, string> = {
  subjects: 'Fanlar ro‘yxati',
  bells: 'Qo‘ng‘iroq jadvali',
  settings: 'Sozlamalar (test vaqti, yozuvlar muddati, login ko‘rinishi, tillar, hudud soatlari)',
  ai: 'Ziyo AI qoidalari (kim so‘ray oladi, kunlik limit)',
  classes: 'Sinflar ro‘yxati (nomi, sinf, smena — o‘quvchisiz)',
};

export type CopyResult = {
  from: { id: string; name: string };
  subjects: number;
  bells: number;
  classes: number;
  settings: boolean;
  ai: boolean;
  /** Parts asked for but left out, with the reason (shown to the owner as is). */
  skipped: string[];
};

const clean = (s: string | null | undefined, max: number) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

async function assertIsolated() {
  if (!(await schoolsIsolated())) {
    throw conflict('Maktablar orasida nusxa ko‘chirish uchun baza maktablarni ajrata olishi kerak. Hozir bitta maktab rejimi — docs/MULTI_SCHOOL.md.', 'tenant_isolation_off');
  }
}

/** Copies the chosen parts of one school's setup into another (only adds; see the file comment). */
export async function copySchoolSetup(ownerId: string, targetId: string, input: { from?: string | null; parts: readonly CopyPart[] }): Promise<CopyResult> {
  const parts = new Set(input.parts.filter((p) => (COPY_PARTS as readonly string[]).includes(p)));
  if (!parts.size) throw badRequest('Nimani nusxalashni tanlang', 'nothing_to_copy');
  await assertIsolated();
  const sourceId = input.from || DEFAULT_SCHOOL_ID;
  if (sourceId === targetId) throw badRequest('Maktab o‘zidan nusxa ololmaydi', 'same_school');
  const [source, target] = await asPlatform(() => Promise.all([db.query.schools.findFirst({ where: eq(schools.id, sourceId) }), db.query.schools.findFirst({ where: eq(schools.id, targetId) })]));
  if (!target) throw notFound('Maktab topilmadi');
  if (!source) throw notFound('Nusxa olinadigan maktab topilmadi');
  if (source.status !== 'active') throw conflict('Nusxa faqat faol maktabdan olinadi', 'source_not_active');
  if (target.status !== 'approved' && target.status !== 'active') throw conflict(`Maktab «${SCHOOL_STATUS_UZ[target.status]}» holatida — unga nusxa ko‘chirib bo‘lmaydi`, 'bad_school_status');
  const fresh = target.status === 'approved';

  // What the source school has — read in its own context, each query also filtered by its id.
  const src = await withSchool(source.id, async () => {
    const [subjectRows, bellRows, classRows, settingsRow, aiRow] = await Promise.all([
      parts.has('subjects') ? db.select({ name: subjects.name }).from(subjects).where(eq(subjects.schoolId, source.id)) : [],
      parts.has('bells')
        ? db
            .select({ shift: lessonTimes.shift, lessonNumber: lessonTimes.lessonNumber, startsAt: lessonTimes.startsAt, endsAt: lessonTimes.endsAt })
            .from(lessonTimes)
            .where(eq(lessonTimes.schoolId, source.id))
        : [],
      parts.has('classes') ? db.select({ name: classes.name, gradeLevel: classes.gradeLevel, shift: classes.shift }).from(classes).where(eq(classes.schoolId, source.id)) : [],
      parts.has('settings') ? db.query.schoolSettings.findFirst({ where: eq(schoolSettings.schoolId, source.id) }) : undefined,
      parts.has('ai') ? db.query.aiPolicies.findFirst({ where: eq(aiPolicies.schoolId, source.id) }) : undefined,
    ]);
    return { subjectRows, bellRows, classRows, settingsRow, aiRow };
  });

  const skipped: string[] = [];
  const result = await withSchool(target.id, () =>
    db.transaction(async (tx) => {
      const out = { subjects: 0, bells: 0, classes: 0, settings: false, ai: false };
      if (src.subjectRows.length) {
        const added = await tx
          .insert(subjects)
          .values(src.subjectRows.map((s) => ({ schoolId: target.id, name: s.name })))
          .onConflictDoNothing()
          .returning({ id: subjects.id });
        out.subjects = added.length;
      }
      if (src.bellRows.length) {
        const added = await tx
          .insert(lessonTimes)
          .values(src.bellRows.map((b) => ({ schoolId: target.id, ...b })))
          .onConflictDoNothing()
          .returning({ n: lessonTimes.lessonNumber });
        out.bells = added.length;
      }
      if (src.classRows.length) {
        const added = await tx
          .insert(classes)
          .values(src.classRows.map((c) => ({ schoolId: target.id, name: c.name, gradeLevel: c.gradeLevel, shift: c.shift })))
          .onConflictDoNothing()
          .returning({ id: classes.id });
        out.classes = added.length;
      }
      if (parts.has('settings')) {
        if (!fresh) skipped.push('Sozlamalar — maktab allaqachon faol, ularni o‘z ma’muriyati boshqaradi');
        else {
          const s = src.settingsRow;
          const copied = {
            examDefaultMinutes: s?.examDefaultMinutes ?? 30,
            lessonRecordingDays: s?.lessonRecordingDays ?? 90,
            meetingRecordingDays: s?.meetingRecordingDays ?? 60,
            loginStyle: s?.loginStyle ?? 'familiya.ism',
            languages: s?.languages?.length ? s.languages : ['uz-Latn'],
            zoneFromMin: s?.zoneFromMin ?? 480,
            zoneToMin: s?.zoneToMin ?? 900,
            zoneDays: s?.zoneDays ?? 63,
          };
          await tx
            .insert(schoolSettings)
            // The site's name is the new school's own; the address is public (the contact person's phone is not).
            .values({ schoolId: target.id, name: target.name, address: target.address, ...copied, updatedBy: ownerId, updatedAt: new Date() })
            .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { ...copied, updatedBy: ownerId, updatedAt: new Date() } });
          out.settings = true;
        }
      }
      if (parts.has('ai')) {
        if (!fresh) skipped.push('Ziyo AI qoidalari — maktab allaqachon faol, ularni o‘z ma’muriyati boshqaradi');
        else if (!src.aiRow) skipped.push('Ziyo AI qoidalari — manba maktabda saqlanmagan (standart qoidalar ishlaydi)');
        else {
          const rules = { enabled: src.aiRow.enabled, roles: src.aiRow.roles, studentPriceTiyin: src.aiRow.studentPriceTiyin, updatedBy: ownerId, updatedAt: new Date() };
          await tx
            .insert(aiPolicies)
            .values({ schoolId: target.id, ...rules })
            .onConflictDoUpdate({ target: aiPolicies.schoolId, set: rules });
          out.ai = true;
        }
      }
      return out;
    }),
  );
  if (parts.has('subjects') && !src.subjectRows.length) skipped.push('Fanlar — manba maktabda fan yo‘q');
  if (parts.has('bells') && !src.bellRows.length) skipped.push('Qo‘ng‘iroq jadvali — manba maktabda kiritilmagan');
  if (parts.has('classes') && !src.classRows.length) skipped.push('Sinflar — manba maktabda sinf yo‘q');
  // A platform decision: in the platform's audit log, not in either school's.
  await asPlatform(() => audit(db, ownerId, 'school.copy_setup', 'school', target.id, { from: source.id, fromName: source.name, school: target.name, ...result }));
  return { from: { id: source.id, name: source.name }, ...result, skipped };
}

export type NewSchoolInput = {
  name: string;
  region: string;
  country?: string | null;
  schoolNumber?: string | null;
  district?: string | null;
  address?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
};

/**
 * A school added by the owner directly (a phone call, a meeting — no form on the site). Like an approved
 * application: status «approved», no one can sign in until it is activated with its first administrator.
 */
export async function createSchool(ownerId: string, input: NewSchoolInput) {
  const name = clean(input.name, 200);
  const region = clean(input.region, 100);
  const district = clean(input.district, 100) || null;
  if (name.length < 3) throw badRequest('Maktab nomini to‘liq yozing');
  if (region.length < 2) throw badRequest('Viloyat yoki shaharni yozing');
  const contactName = clean(input.contactName, 120) || null;
  if (contactName !== null && contactName.length < 3) throw badRequest('Mas’ul shaxsning ism-familiyasini to‘liq yozing');
  const rawPhone = clean(input.contactPhone, 30);
  const contactPhone = rawPhone ? normalizeUzPhone(rawPhone) : null;
  if (rawPhone && !contactPhone) throw badRequest('Telefon raqami noto‘g‘ri (masalan, +998 90 123 45 67)');
  const contactEmail = clean(input.contactEmail, 160) || null;
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw badRequest('Email noto‘g‘ri');
  const id = await asPlatform(() =>
    db.transaction(async (tx) => {
      // The same school twice (a double click, a second form) — refused; a rejected one may be added again.
      const same = await tx
        .select({ district: schools.district })
        .from(schools)
        .where(and(eq(schools.name, name), eq(schools.region, region), ne(schools.status, 'rejected')));
      if (same.some((s) => (s.district ?? null) === district)) {
        throw conflict(`«${name}» (${region}${district ? `, ${district}` : ''}) allaqachon ro‘yxatda bor`, 'school_exists');
      }
      const [row] = await tx
        .insert(schools)
        .values({
          name,
          region,
          district,
          country: clean(input.country, 60) || 'O‘zbekiston',
          schoolNumber: clean(input.schoolNumber, 20) || null,
          address: clean(input.address, 300) || null,
          contactName,
          contactPhone,
          contactEmail,
          status: 'approved',
        })
        .returning({ id: schools.id });
      await audit(tx, ownerId, 'school.create', 'school', row!.id, { name, region, district });
      return row!.id;
    }),
  );
  return getSchool(id);
}

export type PrepareInput = { copyFrom?: string | null; parts?: readonly CopyPart[] | null; activate?: ActivateInput | null };

/**
 * Sets a school up and (optionally) activates it in one go: copies the chosen parts, then creates the first
 * administrator. Copying only adds, so running it again after an interrupted activation is safe.
 */
export async function prepareSchool(ownerId: string, id: string, input: PrepareInput) {
  const parts = input.parts ?? [];
  const copied = parts.length ? await copySchoolSetup(ownerId, id, { from: input.copyFrom, parts }) : null;
  const activated = input.activate ? await activateSchool(ownerId, id, input.activate) : null;
  return { school: activated?.school ?? (await getSchool(id)), copied, admin: activated?.admin ?? null };
}
