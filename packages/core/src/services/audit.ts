import { and, count, desc, eq, gte, like, lte, sql, type Column, type SQL } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import { auditLogs, users } from '../db/schema.js';

/** Record a sensitive action. Never put secrets (passwords, codes, tokens) into `meta`. */
export async function audit(tx: Tx, actorId: string | null, action: string, entity: string, entityId?: string | null, meta?: Record<string, unknown>): Promise<void> {
  await tx.insert(auditLogs).values({ actorId, action, entity, entityId: entityId ?? null, meta: meta ?? null });
}

/**
 * The same, in a given school's audit log — for platform-mode code that acts on one school's account
 * (null: a platform event). Under row level security a school connection can only write its own school.
 */
export async function auditFor(tx: Tx, schoolId: string | null, actorId: string | null, action: string, entity: string, entityId?: string | null, meta?: Record<string, unknown>): Promise<void> {
  await tx.insert(auditLogs).values({ schoolId, actorId, action, entity, entityId: entityId ?? null, meta: meta ?? null });
}

/** Human-readable Uzbek names of audited actions (used by the activity history and audit log). */
export const ACTION_LABELS: Record<string, string> = {
  'user.create': 'Foydalanuvchi yaratildi',
  'chat.report': 'Chat xabari ustidan shikoyat qilindi',
  'recording.update': 'Dars yozuvi o‘zgartirildi (nomi, asosiy material yoki guruhi)',
  'translation.update': 'Tarjima yozildi yoki tekshirildi',
  'translation.clear': 'Tarjima tahriri olib tashlandi',
  'translation.ai': 'Tarjimalar AI bilan to‘ldirildi (avtomatik)',
  'ai.settings': 'AI sozlamalari o‘zgartirildi',
  'user.update': 'Foydalanuvchi ma’lumotlari o‘zgartirildi',
  'user.activate': 'Hisob faollashtirildi',
  'user.deactivate': 'Hisob o‘chirildi',
  'user.password_reset': 'Parol tiklandi',
  'user.password_change': 'Parol almashtirildi',
  'auth.login': 'Tizimga kirildi',
  'auth.login_failed': 'Kirishda noto‘g‘ri parol yoki o‘chirilgan hisob',
  'auth.2fa_enabled': 'Ikki bosqichli himoya yoqildi',
  'auth.2fa_disabled': 'Ikki bosqichli himoya o‘chirildi',
  'auth.2fa_failed': 'Ikki bosqichli himoyada noto‘g‘ri kod',
  'auth.2fa_recovery_used': 'Zaxira kod bilan kirildi',
  'auth.2fa_recovery_new': 'Yangi zaxira kodlar olindi',
  'auth.2fa_reset': 'Ma’muriyat ikki bosqichli himoyani o‘chirdi',
  'setup.first_admin': 'Birinchi administrator yaratildi',
  'director.created': 'Direktor hisobi server sozlamalaridan yaratildi',
  'director.password_set': 'Direktor paroli server sozlamalaridan o‘rnatildi',
  'class.create': 'Sinf yaratildi',
  'class.update': 'Sinf o‘zgartirildi',
  'class.delete': 'Sinf o‘chirildi',
  'class.homeroom': 'Sinf rahbari tayinlandi yoki olib tashlandi',
  'subject.create': 'Fan qo‘shildi',
  'subject.rename': 'Fan nomi o‘zgartirildi',
  'subject.delete': 'Fan o‘chirildi',
  'assignment.create': 'O‘qituvchi sinf va fanga biriktirildi',
  'assignment.delete': 'Biriktiruv olib tashlandi',
  'schedule.set': 'Dars jadvaliga dars qo‘yildi',
  'schedule.delete': 'Dars jadvalidan dars olib tashlandi',
  'lesson_times.set': 'Qo‘ng‘iroqlar jadvali o‘zgartirildi',
  'homework.create': 'Uy vazifasi berildi',
  'homework.update': 'Uy vazifasi o‘zgartirildi',
  'homework.delete': 'Uy vazifasi o‘chirildi',
  'grade.create': 'Baho qo‘yildi',
  'grade.update': 'Baho o‘zgartirildi',
  'grade.delete': 'Baho o‘chirildi',
  'attendance.record': 'Davomat yozildi',
  'announcement.create': 'E’lon yuborildi',
  'parent_code.issue': 'Ota-ona uchun bog‘lash kodi berildi',
  'parent_link.create': 'Farzand bog‘landi',
  'parent_link.delete': 'Ota-ona bog‘lanishi uzildi',
  'telegram.link': 'Telegram ulandi',
  'telegram.unlink': 'Telegram uzildi',
  'school.update': 'Maktab ma’lumotlari o‘zgartirildi',
  'school.create': 'Platforma egasi maktab qo‘shdi',
  'school.copy_setup': 'Maktabga boshqa maktab sozlamalari nusxalandi (fanlar, qo‘ng‘iroqlar, sozlamalar)',
  'school.activate': 'Maktab faollashtirildi',
  'school.suspend': 'Maktab to‘xtatildi',
  'school.resume': 'Maktab qayta yoqildi',
  'school.reject': 'Maktab rad etildi',
  'school.archive': 'Maktab arxivlandi (ma’lumotlar saqlanadi)',
  'school.unarchive': 'Maktab arxivdan qaytarildi',
  'school.director': 'Maktab direktori belgilandi',
  'school.invite': 'Direktorga taklif havolasi yaratildi',
  'school.invite_revoked': 'Direktor taklifi bekor qilindi',
  'school.invite_accepted': 'Direktor taklifni qabul qildi (hisob yaratildi)',
  'school.subscription': 'Maktab obunasi belgilandi',
  'school.subscription_cancelled': 'Maktab obunasi bekor qilindi',
  'school_application.create': 'Yangi maktab arizasi keldi',
  'school_application.under_review': 'Ariza ko‘rib chiqishga olindi',
  'school_application.needs_info': 'Ariza beruvchidan qo‘shimcha ma’lumot so‘raldi',
  'school_application.info_reply': 'Ariza beruvchi qo‘shimcha ma’lumot yubordi',
  'school_application.approved': 'Ariza tasdiqlandi — maktab yaratildi',
  'school_application.rejected': 'Ariza rad etildi',
  'platform.fix_proposed': 'AI System Doctor tuzatish taklif qildi',
  'platform.fix_tested': 'Tuzatish sinovdan o‘tkazildi (tranzaksiya bekor qilindi)',
  'platform.fix_applied': 'Tuzatish egasi tasdig‘i bilan qo‘llandi',
  'platform.fix_verified': 'Tuzatish qayta tekshirildi — muammo yo‘qoldi',
  'platform.fix_failed': 'Tuzatish yordam bermadi',
  'platform.fix_rejected': 'Tuzatish rad etildi',
  'platform.sessions_purged': 'Muddati o‘tgan sessiyalar tozalandi',
  'platform.relay_swept': 'Eski jonli efir xonalari tozalandi',
  'platform.job_retried': 'Fon ishi qayta ishga tushirildi',
  'platform.tenant_rls': 'Jadvallarga maktablar ajratilishi (RLS) yoqildi',
  'platform.sessions_closed': 'Platforma egasi hisobning barcha sessiyalarini yopdi',
  'platform.errors_resolved': 'Platforma egasi eski xatolarni hal qilindi deb belgiladi',
  'platform.brand_name': 'Platforma (asosiy sayt) nomi o‘zgartirildi',
  'platform.brand_logo': 'Platforma (asosiy sayt) logotipi yuklandi',
  'platform.brand_logo_removed': 'Platforma logotipi standart 3D logotipga qaytarildi',
  'school.logo': 'Maktab logotipi yuklandi',
  'school.color': 'Maktab rangi o‘zgartirildi',
  'school.logo_removed': 'Maktab logotipi standartga qaytarildi',
  'topic.create': 'Mavzu qo‘shildi',
  'topic.update': 'Mavzu o‘zgartirildi',
  'topic.delete': 'Mavzu o‘chirildi',
  'material.create': 'Dars materiali yuklandi',
  'material.delete': 'Dars materiali o‘chirildi',
  'submission.create': 'Vazifa topshirildi',
  'submission.update': 'Vazifa qayta topshirildi',
  'submission.review': 'Topshiriq tekshirildi',
  'submission.return': 'Topshiriq qayta ishlashga qaytarildi',
  'certificate.upload': 'Sertifikat yuklandi',
  'certificate.verify': 'Sertifikat tasdiqlandi',
  'certificate.reject': 'Sertifikat rad etildi',
  'certificate.delete': 'Sertifikat o‘chirildi',
  'import.upload': 'Import fayli tekshirildi',
  'import.commit': 'Import ma’lumotlari saqlandi',
  'import.cancel': 'Import bekor qilindi',
  'import.passwords_regenerated': 'Import hisoblari uchun yangi parollar yaratildi',
  'user.phone_verified': 'Akkaunt SMS kod bilan tasdiqlandi',
  'user.verification_revoked': 'Akkaunt tasdig‘i bekor qilindi',
  'plan.update': 'Tarif o‘zgartirildi',
  'school.exam_defaults': 'Testning standart davomiyligi o‘zgartirildi',
  'school.login_style': 'Yangi loginlar ko‘rinishi o‘zgartirildi',
  'school.languages': 'Interfeys tillari o‘zgartirildi',
  'school.student_password_set': 'O‘quvchilar uchun umumiy boshlang‘ich parol o‘rnatildi',
  'school.student_password_cleared': 'O‘quvchilar uchun umumiy boshlang‘ich parol o‘chirildi',
  'school.students_applied': 'Hali kirmagan o‘quvchilarga login/parol qoidasi qo‘llandi',
  'user.login_change': 'Login o‘zgartirildi',
  'premium.grant': 'Premium bepul berildi (ADMIN_GRANTED)',
  'premium.extend': 'Premium muddati uzaytirildi',
  'premium.change': 'Premium tugash sanasi o‘zgartirildi',
  'premium.cancel': 'Premium bekor qilindi',
  'payment_request.create': 'Premium buyurtmasi ochildi',
  'payment_request.receipt': 'To‘lov cheki yuborildi',
  'payment_request.review': 'To‘lov cheki ko‘rib chiqilmoqda',
  'payment_request.approve': 'To‘lov tasdiqlandi — Premium yoqildi',
  'payment_request.reject': 'To‘lov rad etildi',
  'payment_request.refund': 'To‘lov qaytarildi (karta orqali)',
  'payment_request.cancel': 'Premium buyurtmasi bekor qilindi',
  'payment_request.expire': 'Premium buyurtmasi muddati o‘tdi',
  'payment_settings.update': 'To‘lov kartasi ma’lumotlari o‘zgartirildi',
  'payment.order': 'Premium uchun buyurtma ochildi',
  'payment.paid': 'To‘lov tizimi to‘lovni tasdiqladi',
  'payment.cancelled': 'To‘lov tizimi tranzaksiyani bekor qildi',
  'payment.refunded': 'To‘lov qaytarildi',
  'location.request': 'Ota-ona joylashuvni ko‘rish uchun rozilik so‘radi',
  'location.accept': 'O‘quvchi joylashuvni ulashishga rozi bo‘ldi',
  'location.decline': 'O‘quvchi joylashuv so‘rovini rad etdi',
  'location.revoke': 'Joylashuvni ulashish to‘xtatildi',
  'backup.manual': 'Direktor zaxira nusxa olishni boshladi',
  'import.rollback': 'Import orqaga qaytarildi',
  'import.edit_row': 'Import qatori oldindan ko‘rishda tuzatildi',
  'user.delete': 'Ishlatilmagan hisob o‘chirildi',
  'students.export': 'O‘quvchilar ro‘yxati PDF’ga eksport qilindi',
  'group.create': 'Guruh yaratildi',
  'group.rename': 'Guruh nomi o‘zgartirildi',
  'group.delete': 'Guruh o‘chirildi',
  'group.members': 'Guruh a’zolari o‘zgartirildi',
  'group.split': 'Sinf guruhlarga bo‘lindi',
  'group.division': 'Guruh boshqa bo‘linishga o‘tkazildi',
  'group.division_rename': 'Bo‘linish nomi o‘zgartirildi',
  'assignment.teacher': 'Fan o‘qituvchisi almashtirildi',
  'exam.create': 'Test tuzildi',
  'exam.update': 'Test o‘zgartirildi',
  'exam.schedule': 'Test fayldan tuzildi va rejalashtirildi',
  'exam.reschedule': 'Test vaqti o‘zgartirildi',
  'exam.publish': 'Test e’lon qilindi',
  'exam.close': 'Test yopildi',
  'exam.auto_close': 'Test vaqti tugab, o‘zi yopildi',
  'exam.delete': 'Test o‘chirildi',
  'exam.start': 'Test boshlandi',
  'exam.submit': 'Test topshirildi',
  'exam.auto_submit': 'Vaqt tugab, test o‘zi topshirildi',
  'exam.grade': 'Test javobi qo‘lda baholandi',
};
export const describeAction = (action: string) => ACTION_LABELS[action] ?? action;

/** How a school's pages name the platform owner, whose account belongs to no school. */
export const PLATFORM_ACTOR = 'Platforma egasi';

/**
 * The name of whoever did something. In a school's pages the only account that cannot be seen is the
 * platform owner's (it belongs to no school; another school's people never act in this school), so a
 * set actor without a visible name is shown as the platform owner.
 */
export function actorName(actorId: Column, fullName: Column): SQL<string | null> {
  return sql<string | null>`coalesce(${fullName}, case when ${actorId} is not null then ${PLATFORM_ACTOR} end)`;
}

export type AuditFilter = { group?: string; actorId?: string; from?: string; to?: string };

function filterConds(f: AuditFilter): SQL | undefined {
  const conds: SQL[] = [];
  if (f.group) conds.push(like(auditLogs.action, `${f.group.replace(/[%_\\]/g, '')}.%`));
  if (f.actorId) conds.push(eq(auditLogs.actorId, f.actorId));
  if (f.from) conds.push(gte(auditLogs.createdAt, new Date(`${f.from}T00:00:00Z`)));
  if (f.to) conds.push(lte(auditLogs.createdAt, new Date(`${f.to}T23:59:59Z`)));
  return conds.length ? and(...conds) : undefined;
}

export async function listAudit(limit: number, offset: number, filter: AuditFilter = {}) {
  const where = filterConds(filter);
  const [items, totals] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entity: auditLogs.entity,
        entityId: auditLogs.entityId,
        meta: auditLogs.meta,
        createdAt: auditLogs.createdAt,
        actorName: actorName(auditLogs.actorId, users.fullName),
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(auditLogs).where(where),
  ]);
  return { items: items.map((i) => ({ ...i, label: describeAction(i.action) })), total: totals[0]?.n ?? 0 };
}

/** A user's own recent actions ("Faollik tarixi") — labels and times only, no internal details. */
export async function myActivity(userId: string, limit: number, offset: number) {
  const rows = await db
    .select({ id: auditLogs.id, action: auditLogs.action, createdAt: auditLogs.createdAt })
    .from(auditLogs)
    .where(eq(auditLogs.actorId, userId))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(limit)
    .offset(offset);
  return rows.map((r) => ({ id: r.id, action: r.action, label: describeAction(r.action), createdAt: r.createdAt }));
}
