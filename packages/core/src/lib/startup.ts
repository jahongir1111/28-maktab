/**
 * Short, actionable explanations (in Uzbek) for the problems people hit when they first start the
 * website or the bots on their own computer — PostgreSQL not running, a wrong password, a missing
 * database, a busy port. Shown under the original error message; never contains the password
 * from DATABASE_URL.
 */

type ErrorLike = { code?: unknown; errors?: unknown; syscall?: unknown; message?: unknown };

/** The error code, also from inside an AggregateError (Node tries ::1 and 127.0.0.1 for "localhost"). */
export function errorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as ErrorLike;
  if (typeof e.code === 'string') return e.code;
  if (Array.isArray(e.errors)) return errorCode(e.errors[0]);
  return undefined;
}

/** Where DATABASE_URL points — host:port/database and the user name, never the password. */
export function databaseTarget(url: string): { where: string; user: string; database: string } | null {
  try {
    const u = new URL(url);
    const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
    return { where: `${u.hostname || 'localhost'}:${u.port || '5432'}/${database}`, user: decodeURIComponent(u.username), database };
  } catch {
    return null;
  }
}

export type StartupContext = {
  /** DATABASE_URL in use (only host, port, database and user are shown). */
  databaseUrl?: string;
  /** Port the program tried to listen on, and the variable that sets it. */
  port?: number;
  portVar?: string;
};

const URL_EXAMPLE = 'postgres://postgres:PAROL@localhost:5432/maktab28';

export function describeStartupError(err: unknown, ctx: StartupContext = {}): string | null {
  const code = errorCode(err);
  const message = err instanceof Error ? err.message : String(err);
  const db = ctx.databaseUrl ? databaseTarget(ctx.databaseUrl) : null;
  const at = db ? ` (${db.where})` : '';
  const user = db?.user ? `«${db.user}»` : 'ko‘rsatilmagan';
  const listen = (err as ErrorLike | null)?.syscall === 'listen';
  const port = ctx.port ?? '';
  const portVar = ctx.portVar ?? 'PORT';

  if (listen && code === 'EADDRINUSE') {
    return (
      `${port}-port band: sayt (yoki boshqa dastur) allaqachon ishlab turibdi. Avvalgisini o‘sha terminalda Ctrl+C bilan to‘xtating ` +
      `yoki .env dagi ${portVar} ni o‘zgartiring. Windows’da portni kim band qilganini ko‘rish: netstat -ano | findstr :${port} ` +
      `→ taskkill //PID <PID> //F (Git Bash’da ikkita /).`
    );
  }
  if (listen && code === 'EACCES') {
    return (
      `${port}-portni ochishga ruxsat berilmadi. Windows’da bu port Hyper-V/WSL/Docker band qilgan oraliqda bo‘lishi mumkin ` +
      `(ko‘rish: netsh interface ipv4 show excludedportrange protocol=tcp). .env dagi ${portVar} ni boshqasiga, masalan 4080 ga o‘zgartiring.`
    );
  }
  switch (code) {
    case 'ECONNREFUSED':
      return `PostgreSQL’ga ulanib bo‘lmadi${at}: server ishlamayapti yoki port noto‘g‘ri. Windows: Win+R → services.msc → «postgresql-x64-…» → Start. Standart port — 5432.`;
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return `PostgreSQL serverining manzili topilmadi${at}. DATABASE_URL dagi host’ni tekshiring (o‘z kompyuteringizda: localhost).`;
    case 'ETIMEDOUT':
    case 'ECONNRESET':
      return `PostgreSQL javob bermadi${at}: manzil, port yoki firewall’ni tekshiring.`;
    case '28P01':
      return `PostgreSQL paroli noto‘g‘ri (foydalanuvchi ${user}). DATABASE_URL dagi parolni tekshiring yoki ./sayt.sh --setup bilan qaytadan kiriting.`;
    case '28000':
      return `PostgreSQL ${user} foydalanuvchisiga ulanishga ruxsat bermadi (bunday foydalanuvchi yo‘q yoki pg_hba.conf ruxsat bermaydi).`;
    case '3D000':
      return `Baza topilmadi: «${db?.database ?? '?'}». Yaratish: npm run db:migrate (bazani o‘zi yaratadi) yoki pgAdmin → Databases → Create.`;
    case '42501':
      return `PostgreSQL foydalanuvchisi ${user} uchun ruxsat yetarli emas (baza yoki jadval yaratish). Bazani pgAdmin’da yarating yoki postgres foydalanuvchisini ishlating.`;
    case 'ERR_INVALID_URL':
      return `DATABASE_URL noto‘g‘ri yozilgan. Namuna: ${URL_EXAMPLE}. Paroldagi @ : / # ? % belgilarini URL-kodlang (masalan # → %23) yoki ./sayt.sh --setup bilan qaytadan kiriting.`;
  }
  if (/client password must be a string/i.test(message)) {
    return `DATABASE_URL da parol yo‘q, PostgreSQL esa parol so‘rayapti. Namuna: ${URL_EXAMPLE}`;
  }
  if (/does not support SSL|SSL off|self[- ]signed certificate/i.test(message)) {
    return 'SSL sozlamasi mos emas: lokal PostgreSQL uchun DATABASE_URL oxiridagi ?sslmode=... ni olib tashlang; bulutdagi baza uchun ?sslmode=require qo‘shing.';
  }
  return null;
}

/** Prints "[tag] message" and, when known, an explanation of what to do. */
export function reportStartupError(tag: string, err: unknown, ctx: StartupContext = {}): void {
  console.error(`[${tag}]`, err instanceof Error ? err.message : err);
  const hint = describeStartupError(err, ctx);
  if (hint) console.error(`  → ${hint}`);
}
