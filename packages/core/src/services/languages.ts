/**
 * Interface languages: the school's administrator turns them on, each person picks one in their profile
 * (website «Profil», the app's «Til» screen, the bots' «🌐 Til» button). See lib/languages.ts.
 */
import { eq, sql } from 'drizzle-orm';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { schoolSettings, users } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { DEFAULT_LANGUAGE, effectiveLanguage, isLanguage, isReady, LANGUAGE_CODES, LANGUAGE_LABELS, type LanguageCode, READY_LANGUAGES, schoolLanguages } from '../lib/languages.js';
import { audit } from './audit.js';

export type LanguageSettings = {
  /** Turned on in this school (O‘zbekcha (lotin) always). */
  enabled: LanguageCode[];
  /** Every language with whether it can be turned on yet. */
  available: { code: LanguageCode; label: string; ready: boolean }[];
};

const available = () => LANGUAGE_CODES.map((code) => ({ code, label: LANGUAGE_LABELS[code], ready: READY_LANGUAGES.includes(code) }));

/** The languages a school offers (platform mode: any school by id; null — the platform owner: every ready one). */
export async function offeredLanguages(schoolId: string | null): Promise<LanguageCode[]> {
  if (!schoolId) return [...READY_LANGUAGES];
  const row = await asPlatform(() => db.query.schoolSettings.findFirst({ columns: { languages: true }, where: eq(schoolSettings.schoolId, schoolId) }));
  return schoolLanguages(row?.languages);
}

export async function getLanguageSettings(): Promise<LanguageSettings> {
  const schoolId = requireSchoolId();
  const row = await db.query.schoolSettings.findFirst({ columns: { languages: true }, where: eq(schoolSettings.schoolId, schoolId) });
  return { enabled: schoolLanguages(row?.languages), available: available() };
}

/** The administrator's choice. A language that is not ready is refused rather than shown half-translated. */
export async function setSchoolLanguages(actorId: string, wanted: string[]): Promise<LanguageSettings> {
  const unknown = wanted.filter((l) => !isLanguage(l));
  if (unknown.length) throw badRequest(`Noma’lum til: ${unknown.join(', ')}`, 'unknown_language');
  const notReady = wanted.filter((l) => !isReady(l));
  if (notReady.length) throw badRequest(`${notReady.map((l) => LANGUAGE_LABELS[l as LanguageCode]).join(', ')}: tarjima hali tayyor emas — bu tilni hozircha yoqib bo‘lmaydi`, 'language_not_ready');
  const languages = schoolLanguages(wanted);
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { languages: true }, where: eq(schoolSettings.schoolId, schoolId) });
    await tx
      .insert(schoolSettings)
      .values({ schoolId, languages, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { languages, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.languages', 'school', schoolId, { from: schoolLanguages(before?.languages), to: languages });
  });
  return getLanguageSettings();
}

/** Someone's own choice, from the languages their school offers. Returns the language now in use. */
export async function setUserLanguage(actor: { id: string; schoolId: string | null }, language: string): Promise<LanguageCode> {
  if (!isLanguage(language)) throw badRequest('Noma’lum til', 'unknown_language');
  const offered = await offeredLanguages(actor.schoolId);
  if (!offered.includes(language)) throw badRequest(`${LANGUAGE_LABELS[language]} maktabingizda yoqilmagan — ma’muriyat «Maktab va sozlamalar» → «Tillar» da yoqadi`, 'language_off');
  await db
    .update(users)
    .set({ language: language === DEFAULT_LANGUAGE ? null : language, updatedAt: new Date() })
    .where(eq(users.id, actor.id));
  return effectiveLanguage(language, offered);
}

/** The language in use and the ones offered, for someone's stored choice (session payloads, the AI's prompt). */
export async function languageChoice(chosen: string | null, schoolId: string | null): Promise<{ language: LanguageCode; languages: LanguageCode[] }> {
  const languages = await offeredLanguages(schoolId);
  return { language: effectiveLanguage(chosen, languages), languages };
}

/** The language a user sees now (their choice while the school offers it). */
export async function languageOf(userId: string): Promise<LanguageCode> {
  const row = await asPlatform(() => db.query.users.findFirst({ columns: { language: true, schoolId: true }, where: eq(users.id, userId) }));
  if (!row) return DEFAULT_LANGUAGE;
  return effectiveLanguage(row.language, await offeredLanguages(row.schoolId));
}
