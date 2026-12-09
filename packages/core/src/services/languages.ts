/**
 * Interface languages: the school's administrator turns them on, each person picks one in their profile
 * (website «Profil», the app's «Til» screen, the bots' «🌐 Til» button). See lib/languages.ts.
 */
import { eq, sql } from 'drizzle-orm';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { schoolSettings, users } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { CYRILLIC_LANGUAGE, DEFAULT_LANGUAGE, effectiveLanguage, isLanguage, type LanguageCode, languageLabel, MAX_SCHOOL_LANGUAGES, schoolLanguages } from '../lib/languages.js';
import { audit } from './audit.js';
import { type CatalogLanguage, languageCatalog, translatedLocales } from './translations.js';

export type LanguageSettings = {
  /** Turned on in this school (O‘zbekcha (lotin) always, first). */
  enabled: LanguageCode[];
  /** The turned-on languages with how much of each is translated and its status. */
  languages: CatalogLanguage[];
};

/** Languages with at least one translation, and the two Uzbek scripts: what the platform owner can switch to. */
export async function translatedLanguages(): Promise<LanguageCode[]> {
  return [DEFAULT_LANGUAGE, CYRILLIC_LANGUAGE, ...(await translatedLocales()).sort()];
}

/** The languages a school offers (platform mode: any school by id; null — the platform owner: every translated one). */
export async function offeredLanguages(schoolId: string | null): Promise<LanguageCode[]> {
  if (!schoolId) return translatedLanguages();
  const row = await asPlatform(() => db.query.schoolSettings.findFirst({ columns: { languages: true }, where: eq(schoolSettings.schoolId, schoolId) }));
  return schoolLanguages(row?.languages);
}

async function settingsOf(enabled: LanguageCode[]): Promise<LanguageSettings> {
  const catalog = new Map((await languageCatalog()).map((l) => [l.tag, l]));
  return { enabled, languages: enabled.map((t) => catalog.get(t)).filter((l): l is CatalogLanguage => Boolean(l)) };
}

export async function getLanguageSettings(): Promise<LanguageSettings> {
  const schoolId = requireSchoolId();
  const row = await db.query.schoolSettings.findFirst({ columns: { languages: true }, where: eq(schoolSettings.schoolId, schoolId) });
  return settingsOf(schoolLanguages(row?.languages));
}

/**
 * The administrator's choice — any language of the catalog. One not fully translated can be turned on too: its
 * status («to‘liq emas», how many per cent) is shown before and after, and texts not translated yet are shown in
 * O‘zbekcha (lotin) — nothing is hidden or made up.
 */
export async function setSchoolLanguages(actorId: string, wanted: string[]): Promise<LanguageSettings> {
  const unknown = wanted.filter((l) => !isLanguage(l));
  if (unknown.length) throw badRequest(`Noma’lum til: ${unknown.slice(0, 5).join(', ')}`, 'unknown_language');
  if (new Set(wanted).size > MAX_SCHOOL_LANGUAGES) throw badRequest(`Bir maktabda ko‘pi bilan ${MAX_SCHOOL_LANGUAGES} ta til yoqiladi`, 'too_many_languages');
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
  if (!offered.includes(language)) throw badRequest(`${languageLabel(language)} maktabingizda yoqilmagan — ma’muriyat «Maktab va sozlamalar» → «Tillar» da yoqadi`, 'language_off');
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
