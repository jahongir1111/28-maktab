import { z } from 'zod';
import { badRequest } from './errors.js';

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const res = schema.safeParse(data);
  if (!res.success) {
    const first = res.error.issues[0];
    const where = first?.path.length ? `${first.path.join('.')}: ` : '';
    throw badRequest(`${where}${first?.message ?? 'Noto‘g‘ri ma’lumot'}`, 'validation');
  }
  return res.data;
}

export const uuid = z.string().uuid('Noto‘g‘ri identifikator');
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana YYYY-MM-DD ko‘rinishida bo‘lsin')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Noto‘g‘ri sana');
export const text = (min: number, max: number) => z.string().trim().min(min, `Kamida ${min} belgi`).max(max, `Ko‘pi bilan ${max} belgi`);
export const paging = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export const idParam = z.object({ id: uuid });
