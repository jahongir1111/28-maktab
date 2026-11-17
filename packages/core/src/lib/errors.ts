/** Errors that are safe to show to clients. Anything else becomes a generic 500. */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    /** Extra fields for the client (safe to show), e.g. the piece number an upload must continue from. */
    public readonly details?: Record<string, string | number | boolean | null>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, code = 'bad_request') => new AppError(400, code, message);
export const unauthorized = (message = 'Tizimga kiring', code = 'unauthorized') => new AppError(401, code, message);
export const forbidden = (message = 'Bu amal uchun ruxsat yo‘q', code = 'forbidden') => new AppError(403, code, message);
export const notFound = (message = 'Topilmadi', code = 'not_found') => new AppError(404, code, message);
export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message);

/** Postgres unique violation */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}
/** Postgres foreign key violation */
export function isFkViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23503' || e?.cause?.code === '23503';
}
