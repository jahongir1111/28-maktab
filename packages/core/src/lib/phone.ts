/**
 * Uzbekistan phone numbers. Stored and sent to the SMS provider as 12 digits: 998 + operator code +
 * number ("998901234567"). Pure module.
 */

/** "+998 90 123-45-67", "998901234567", "90 123 45 67", "(90) 1234567" → "998901234567"; null if not a number. */
export function normalizeUzPhone(input: string | null | undefined): string | null {
  const digits = (input ?? '').replace(/[^\d]/g, '');
  if (/^998\d{9}$/.test(digits)) return digits;
  if (/^\d{9}$/.test(digits)) return `998${digits}`;
  // Written with a trunk zero or the old 8 prefix: "8 90 123 45 67", "0 90 …".
  if (/^[08]\d{9}$/.test(digits)) return `998${digits.slice(1)}`;
  return null;
}

/** "998901234567" → "+998 90 ••• •• 67": enough to recognise, not enough to call. */
export function maskPhone(phone: string | null | undefined): string | null {
  const n = normalizeUzPhone(phone);
  if (!n) return null;
  return `+998 ${n.slice(3, 5)} ••• •• ${n.slice(10)}`;
}

/** "998901234567" → "+998 90 123 45 67". */
export function formatPhone(phone: string | null | undefined): string | null {
  const n = normalizeUzPhone(phone);
  if (!n) return null;
  return `+998 ${n.slice(3, 5)} ${n.slice(5, 8)} ${n.slice(8, 10)} ${n.slice(10)}`;
}
