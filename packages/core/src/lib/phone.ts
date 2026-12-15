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

/**
 * A phone number of any country, stored like the Uzbek ones: digits only, with the calling code, no «+»
 * ("77011234567" for Kazakhstan). Rules:
 *  - written with «+» or «00» — taken as a full international number;
 *  - otherwise it is the chosen country's own number: its calling code is put in front (a leading trunk «0» dropped);
 *  - for Uzbekistan the old forms («90 123 45 67», «8 90 …») work as before;
 *  - 8–15 digits in all (ITU E.164).
 * `dial`: the chosen country's calling code («7», «998»); null — no country (Uzbekistan, as before).
 */
/** Calling codes whose numbers keep their leading «0» after the code (+39 06 …). */
export const KEEPS_ZERO = new Set(['39', '378']);

export function normalizeIntlPhone(input: string | null | undefined, dial: string | null = '998'): string | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  if (!dial || dial === '998') {
    const uz = normalizeUzPhone(raw);
    if (uz) return uz;
  }
  const digits = raw.replace(/[^\d]/g, '');
  let full: string;
  if (raw.startsWith('+')) full = digits;
  else if (raw.startsWith('00')) full = digits.slice(2);
  // The national «0» in front is dropped after the calling code — except where it belongs to the number (Italy,
  // the Vatican, San Marino).
  else if (dial) full = dial + (KEEPS_ZERO.has(dial) ? digits : digits.replace(/^0+/, ''));
  else return null;
  if (!/^[1-9]\d{7,14}$/.test(full)) return null;
  // Uzbekistan's numbers keep their exact rule, whichever way they were written.
  if (full.startsWith('998') && !/^998\d{9}$/.test(full)) return null;
  return full;
}

/** Digits as stored → as people read them: «+998 90 123 45 67», any other country «+77011234567». */
export function formatIntlPhone(stored: string | null | undefined): string {
  const d = (stored ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (/^998\d{9}$/.test(d)) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  return `+${d}`;
}
