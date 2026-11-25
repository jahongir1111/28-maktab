/**
 * Builds the assistant's system prompt for the signed-in user's VERIFIED role.
 *
 * Privacy: personal school records are added only when the user explicitly opts in for a
 * message, only from data that user may already see, and with data minimisation — no names,
 * logins, phone numbers or other students' records are ever sent to the AI provider.
 */
import type { SchoolUser } from '../services/access.js';
import type { Role } from '../db/schema.js';
import { listAssignments, listSchedule } from '../services/academic.js';
import { childrenOf } from '../services/linking.js';
import { homeworkForTeacher, studentOverview } from '../services/records.js';
// The assistant sees only what the person may see themselves: 1 month, or 3 with Premium.
import { resolveHistory, type ResolvedHistory } from '../services/subscriptions.js';
import { getSchoolProfile } from '../services/school.js';
import { adminStats } from '../services/stats.js';
import { addDays, schoolToday, schoolWeekday, WEEKDAYS_UZ } from '../lib/time.js';
import { forbidden } from '../lib/errors.js';
import { type LanguageCode, localeInfo } from '../lib/languages.js';

const ROLE_UZ = { admin: 'maktab ma’muriyati vakili', teacher: 'o‘qituvchi', student: 'o‘quvchi', parent: 'ota-ona' } as const;

/** The answer's language follows the interface language the person chose (lib/languages.ts). */
const LANGUAGE_RULE: Record<string, string> = {
  'uz-Latn': 'Javoblarni o‘zbek tilida (lotin yozuvida) yoz. Foydalanuvchi boshqa tilda yozsa, o‘sha tilda javob ber.',
  'uz-Cyrl':
    'Javoblarni o‘zbek tilida kirill yozuvida yoz (masalan: «Салом! Сизга қандай ёрдам бера оламан?»). Foydalanuvchi boshqa tilda yoki lotin yozuvida yozsa, o‘sha tilda va yozuvda javob ber.',
  ru: 'Javoblarni rus tilida yoz. Foydalanuvchi boshqa tilda yozsa, o‘sha tilda javob ber.',
  en: 'Javoblarni ingliz tilida yoz. Foydalanuvchi boshqa tilda yozsa, o‘sha tilda javob ber.',
};

/** Any other language of the catalog: answer in it (its English name and tag — the model knows both). */
function languageRule(tag: LanguageCode): string {
  const rule = LANGUAGE_RULE[tag];
  if (rule) return rule;
  const info = localeInfo(tag);
  return info
    ? `Javoblarni foydalanuvchi tanlagan tilda yoz: ${info.name} (${tag}${info.autonym ? `, «${info.autonym}»` : ''}). Foydalanuvchi boshqa tilda yozsa, o‘sha tilda javob ber.`
    : (LANGUAGE_RULE['uz-Latn'] ?? '');
}

const BASE_RULES = [
  'Qisqa, aniq va tushunarli yoz. Kerak bo‘lsa ro‘yxat, qadamlar va oddiy Markdown (qalin matn, ro‘yxat) ishlat.',
  'Ta’lim, o‘qish va maktab hayotiga oid savollarga yordam ber. Mavzudan tashqari yoki xavfli so‘rovlarni muloyimlik bilan rad et.',
  'Bilmagan narsangni o‘ylab topma. Maktab qoidalari, jadval, baho yoki davomat haqida faqat senga berilgan ma’lumotga tayan; ma’lumot bo‘lmasa, buni ochiq ayt va maktab ma’muriyatiga murojaat qilishni maslahat ber.',
  'Foydalanuvchidan parol, telefon raqami, manzil kabi shaxsiy ma’lumotlarni so‘rama.',
  'Sen platformada amal bajara olmaysan (baho qo‘yish, e’lon yuborish, jadvalni o‘zgartirish). Faqat tushuntirish, maslahat va matn tayyorlab berasan.',
];

const ROLE_RULES: Record<Role, string[]> = {
  student: [
    'Foydalanuvchi — o‘quvchi, u bola yoki o‘smir bo‘lishi mumkin. Yoshiga mos, do‘stona va xavfsiz til ishlat.',
    'Uy vazifasini uning o‘rniga to‘liq yechib berma: mavzuni tushuntir, yo‘naltiruvchi savollar ber, o‘xshash misol keltir va o‘zi yechishiga yordam ber. Javobini tekshirishni so‘rasa, xatosini tushuntir.',
    'Agar o‘quvchi xavfli holat, zo‘ravonlik yoki qattiq ruhiy siqilish haqida yozsa, xotirjam qo‘llab-quvvatla va ishonchli kattalarga (ota-ona, sinf rahbari, maktab psixologi) murojaat qilishni maslahat ber.',
  ],
  parent: ['Foydalanuvchi — ota-ona. Farzandining o‘qishini qo‘llab-quvvatlash, uy vazifasiga yordam berish, o‘qituvchi bilan muloqot va kun tartibi bo‘yicha amaliy maslahat ber.'],
  teacher: [
    'Foydalanuvchi — o‘qituvchi. Dars rejasi, topshiriq va test savollari, baholash mezonlari, ota-onalarga xabar matnlarini tayyorlashda yordam ber.',
    'Dars materiallarini O‘zbekiston umumta’lim maktabi dasturi va sinf darajasiga mos tuz.',
  ],
  admin: ['Foydalanuvchi — maktab ma’muriyati vakili. E’lonlar, rasmiy xatlar, tadbir rejalari, hisobot tuzilmasi va platformadan foydalanish bo‘yicha yordam ber.'],
};

/**
 * `childId` (a parent asking about one child, e.g. «explain my child's results»): only that linked
 * child's records go into the context — never the others'.
 */
export async function buildSystemPrompt(user: SchoolUser, includeMyData: boolean, opts: { childId?: string | null } = {}): Promise<string> {
  const school = await getSchoolProfile();
  const today = schoolToday();
  const wd = schoolWeekday();
  const parts = [
    `Sen — ${school.name} raqamli maktab platformasining AI yordamchisi «Ziyo»san.`,
    `Foydalanuvchi roli: ${ROLE_UZ[user.role]}. Bugun: ${WEEKDAYS_UZ[wd]}, ${today} (Toshkent vaqti).`,
    '',
    'Qoidalar:',
    ...[languageRule(user.language), ...BASE_RULES, ...ROLE_RULES[user.role]].map((r) => `- ${r}`),
  ];
  if (includeMyData) {
    const context = await buildContext(user, opts.childId ?? null);
    parts.push(
      '',
      'Foydalanuvchi o‘z kabinetidagi ma’lumotlardan foydalanishga ruxsat berdi. Quyidagilar faqat unga ko‘rinadigan ma’lumotlar; kerak bo‘lsa javobda foydalan, lekin keraksiz takrorlama:',
      '<kabinet_malumotlari>',
      context || 'Hozircha ma’lumot kiritilmagan.',
      '</kabinet_malumotlari>',
    );
  }
  return parts.join('\n');
}

async function buildContext(user: SchoolUser, childId: string | null): Promise<string> {
  switch (user.role) {
    case 'student':
      return studentContext(user.id, await resolveHistory(user));
    case 'parent': {
      const linked = await childrenOf(user.id);
      // Never another family's child: the id must be one of this parent's links.
      if (childId && !linked.some((k) => k.id === childId)) throw forbidden('Bu farzand sizga bog‘lanmagan.');
      const kids = childId ? linked.filter((k) => k.id === childId) : linked;
      if (kids.length === 0) return 'Farzand hali bog‘lanmagan.';
      const history = await resolveHistory(user);
      const blocks = await Promise.all(kids.slice(0, 5).map(async (k, i) => `${i + 1}-farzand:\n${await studentContext(k.id, history)}`));
      return blocks.join('\n\n');
    }
    case 'teacher':
      return teacherContext(user.id);
    case 'admin':
      return adminContext();
  }
}

async function studentContext(studentId: string, history: ResolvedHistory | null): Promise<string> {
  const o = await studentOverview(studentId, { history });
  const wd = schoolWeekday();
  const today = schoolToday();
  const lines: string[] = [];
  lines.push(`Sinf: ${o.profile.className ?? 'belgilanmagan'}`);
  const todayLessons = o.schedule.filter((l) => l.weekday === wd);
  lines.push(`Bugungi darslar: ${todayLessons.length ? todayLessons.map((l) => `${l.lessonNumber}. ${l.subjectName}`).join(', ') : 'yo‘q'}`);
  const soon = o.homework.filter((h) => h.dueDate >= today && h.dueDate <= addDays(today, 7)).slice(0, 8);
  lines.push(soon.length ? `Yaqin 7 kundagi uy vazifalari:\n${soon.map((h) => `  - ${h.subjectName}: ${h.title} (muddat ${h.dueDate})`).join('\n')}` : 'Yaqin 7 kunda uy vazifasi yo‘q.');
  if (o.history) {
    lines.push(`Baholar va davomat: oxirgi ${o.history.label} (${o.history.from} dan)${history?.premium ? '' : '. Bepul rejimda faqat shu davr ko‘rinadi; 3 oylik ma’lumotlar Premium obunada.'}`);
  }
  if (o.averages.length) lines.push(`Fanlar bo‘yicha o‘rtacha baho: ${o.averages.map((a) => `${a.subject} ${a.average} (${a.count} ta)`).join('; ')}`);
  const recent = o.grades.slice(0, 6);
  if (recent.length) lines.push(`Oxirgi baholar: ${recent.map((g) => `${g.subjectName} — ${g.value} (${g.gradedOn})`).join('; ')}`);
  const s = o.attendance.summary;
  lines.push(`Davomat (${o.attendance.from} — ${o.attendance.to}): keldi ${s.present}, kelmadi ${s.absent}, kechikdi ${s.late}, erta ketdi ${s.left_early}, sababli ${s.excused}`);
  return lines.join('\n');
}

async function teacherContext(teacherId: string): Promise<string> {
  const wd = schoolWeekday();
  const today = schoolToday();
  const [assignments, schedule, hw] = await Promise.all([listAssignments({ teacherId }), listSchedule({ teacherId }), homeworkForTeacher(teacherId)]);
  const lines: string[] = [];
  lines.push(assignments.length ? `Dars beradigan sinf va fanlar: ${assignments.map((a) => `${a.className} — ${a.subjectName}`).join('; ')}` : 'Hali sinf biriktirilmagan.');
  const todayLessons = schedule.filter((l) => l.weekday === wd);
  lines.push(`Bugungi darslar: ${todayLessons.length ? todayLessons.map((l) => `${l.lessonNumber}. ${l.className ?? ''} ${l.subjectName}`.trim()).join(', ') : 'yo‘q'}`);
  const soon = hw
    .filter((h) => h.dueDate >= today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 8);
  if (soon.length) lines.push(`Muddati kelmagan, siz bergan vazifalar:\n${soon.map((h) => `  - ${h.className} ${h.subjectName}: ${h.title} (muddat ${h.dueDate})`).join('\n')}`);
  return lines.join('\n');
}

async function adminContext(): Promise<string> {
  const s = await adminStats();
  return [
    `Faol foydalanuvchilar: o‘quvchilar ${s.users.student}, ota-onalar ${s.users.parent}, o‘qituvchilar ${s.users.teacher}, ma’muriyat ${s.users.admin}`,
    `Sinflar: ${s.classes}, fanlar: ${s.subjects}, uy vazifalari: ${s.homework}, qo‘yilgan baholar: ${s.grades}, e’lonlar: ${s.announcements}`,
  ].join('\n');
}
