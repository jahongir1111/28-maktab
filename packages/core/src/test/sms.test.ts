import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { formatPhone, maskPhone, normalizeUzPhone } from '../lib/phone.js';
import { EskizSms, SmsError } from '../sms/provider.js';
import { type FakeSms, startFakeSms } from '../testing/fake-sms.js';

let fake: FakeSms;
beforeAll(async () => {
  fake = await startFakeSms();
});
afterAll(() => fake.close());
beforeEach(() => {
  fake.mode = 'ok';
  fake.messages = [];
});

const eskiz = (password = fake.password) => new EskizSms({ email: fake.email, password, from: '4546', baseUrl: fake.url, timeoutMs: 5000 });

describe('Uzbekistan phone numbers', () => {
  it('accepts the usual ways of writing a number and rejects the rest', () => {
    for (const written of ['+998 90 123 45 67', '998901234567', '90 123-45-67', '(90) 1234567', '8 90 123 45 67', '+998(90)123-45-67']) {
      expect(normalizeUzPhone(written)).toBe('998901234567');
    }
    for (const bad of ['', '12345', '+7 912 345 67 89', '99890123456', 'abc']) expect(normalizeUzPhone(bad)).toBeNull();
    expect(maskPhone('+998901234567')).toBe('+998 90 ••• •• 67');
    expect(formatPhone('998901234567')).toBe('+998 90 123 45 67');
  });
});

describe('Eskiz.uz SMS provider (local stand-in of its API)', () => {
  it('signs in once, sends the text from the approved sender name, reads the balance', async () => {
    const p = eskiz();
    await p.send('998901234567', 'Kod 123456');
    await p.send('998901234567', 'Kod 654321');
    expect(fake.logins).toBeGreaterThanOrEqual(1);
    const logins = fake.logins;
    expect(fake.messages.map((m) => [m.phone, m.text, m.from])).toEqual([
      ['998901234567', 'Kod 123456', '4546'],
      ['998901234567', 'Kod 654321', '4546'],
    ]);
    expect(await p.check()).toEqual({ balance: 50_000 });
    expect(fake.logins).toBe(logins);
  });

  it('classifies a wrong password, an unmoderated text, no balance and an outage; secrets never appear', async () => {
    const wrong = await eskiz('test-only-wrong-password')
      .send('998901234567', 'x')
      .catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(SmsError);
    expect((wrong as SmsError).kind).toBe('auth');
    expect((wrong as SmsError).detail).not.toContain('test-only-wrong-password');
    const p = eskiz();
    for (const [mode, kind] of [
      ['template', 'template'],
      ['balance', 'balance'],
      ['server', 'server'],
    ] as const) {
      fake.mode = mode;
      const e = (await p.send('998901234567', 'x').catch((err: unknown) => err)) as SmsError;
      expect([mode, e.kind]).toEqual([mode, kind]);
      // People get a plain message; the provider's words are for the director.
      expect(e.message).not.toMatch(/moderation|balance|503/i);
    }
  });

  it('an unreachable service is a network problem, not a wrong password', async () => {
    const p = new EskizSms({ email: 'x', password: 'y', from: '4546', baseUrl: 'http://127.0.0.1:9/api', timeoutMs: 3000 });
    const e = (await p.send('998901234567', 'x').catch((err: unknown) => err)) as SmsError;
    expect(e.kind).toBe('network');
  });
});
