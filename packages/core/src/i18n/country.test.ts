import { describe, expect, it } from 'vitest';
import { normalizeIntlPhone, formatIntlPhone } from '../lib/phone.js';
import { COUNTRIES, COUNTRY_BY_CODE, countryFromName, countryName, flagOf, searchCountries } from './country.js';

describe('countries (ISO 3166-1)', () => {
  it('the whole list: every code once, names in three languages, calling codes where they exist', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(249);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
    for (const c of COUNTRIES) {
      expect(c.code).toMatch(/^[A-Z]{2}$/);
      expect(c.uz && c.ru && c.en).toBeTruthy();
      if (c.dial !== null) expect(c.dial).toMatch(/^[1-9]\d{0,3}$/);
    }
    expect(COUNTRY_BY_CODE.get('UZ')).toMatchObject({ dial: '998', uz: 'O‘zbekiston', ru: 'Узбекистан', en: 'Uzbekistan' });
    expect(COUNTRY_BY_CODE.get('KZ')?.dial).toBe('7');
    expect(COUNTRY_BY_CODE.get('AQ')?.dial).toBeNull();
    // The site's Uzbek spelling (U+2018 after o / g), never ʻ or a plain apostrophe.
    expect(COUNTRIES.some((c) => /[ʻ']/.test(c.uz))).toBe(false);
  });

  it('flags, names by language, search in any language / by code / by calling code', () => {
    expect(flagOf('UZ')).toBe('🇺🇿');
    expect(flagOf('x')).toBe('');
    const kz = COUNTRY_BY_CODE.get('KZ')!;
    expect([countryName(kz, 'uz-Latn'), countryName(kz, 'ru'), countryName(kz, 'en'), countryName(kz, 'tr')]).toEqual(['Qozog‘iston', 'Казахстан', 'Kazakhstan', 'Kazakhstan']);
    expect(searchCountries('ozbek')[0]?.code).toBe('UZ');
    expect(searchCountries("O'zbekiston")[0]?.code).toBe('UZ');
    expect(searchCountries('Узбек')[0]?.code).toBe('UZ');
    expect(searchCountries('germ')[0]?.code).toBe('DE');
    expect(searchCountries('+998').map((c) => c.code)).toEqual(['UZ']);
    expect(
      searchCountries('7')
        .slice(0, 2)
        .map((c) => c.code)
        .sort(),
    ).toEqual(['KZ', 'RU']);
    expect(searchCountries('usa')[0]?.code).toBe('US');
    expect(searchCountries('').length).toBe(COUNTRIES.length);
    expect(countryFromName('O‘zbekiston')?.code).toBe('UZ');
    expect(countryFromName("O'zbekiston")?.code).toBe('UZ');
    expect(countryFromName('Россия')?.code).toBe('RU');
    expect(countryFromName('Atlantida')).toBeNull();
  });

  it('phones of any country: the chosen country’s code in front, «+…» as written, Uzbek forms as before', () => {
    expect(normalizeIntlPhone('+998 90 123 45 67', '998')).toBe('998901234567');
    expect(normalizeIntlPhone('90 123 45 67', '998')).toBe('998901234567');
    expect(normalizeIntlPhone('90 123 45 67')).toBe('998901234567');
    expect(normalizeIntlPhone('998 90 123 45 67', '998')).toBe('998901234567'); // typed without the plus
    expect(normalizeIntlPhone('00 7 701 123 4567', '7')).toBe('77011234567');
    expect(normalizeIntlPhone('+998 90 123', '998')).toBeNull();
    expect(normalizeIntlPhone('701 123 4567', '7')).toBe('77011234567');
    expect(normalizeIntlPhone('+7 701 123 45 67', '7')).toBe('77011234567');
    expect(normalizeIntlPhone('0049 30 123456', '49')).toBe('4930123456');
    expect(normalizeIntlPhone('030 123456', '49')).toBe('4930123456');
    // A foreign number for an Uzbek school, written with «+».
    expect(normalizeIntlPhone('+7 912 345 67 89', '998')).toBe('79123456789');
    expect(normalizeIntlPhone('06 1234 5678', '39')).toBe('390612345678');
    expect(normalizeIntlPhone('12', '7')).toBeNull();
    expect(normalizeIntlPhone('+1234567890123456', '1')).toBeNull();
    expect(formatIntlPhone('998901234567')).toBe('+998 90 123 45 67');
    expect(formatIntlPhone('77011234567')).toBe('+77011234567');
  });
});
