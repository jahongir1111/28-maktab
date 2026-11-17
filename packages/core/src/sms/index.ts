/** The configured SMS provider (Eskiz.uz), or null when none is configured. */
import { env } from '../config.js';
import { EskizSms, type SmsProvider } from './provider.js';

export * from './provider.js';

let override: SmsProvider | null | undefined;
let cached: SmsProvider | null | undefined;

/** Tests: use this provider (null = none configured; undefined = back to the settings). */
export function setSmsProviderForTests(provider: SmsProvider | null | undefined) {
  override = provider;
  cached = undefined;
}

export function getSmsProvider(): SmsProvider | null {
  if (override !== undefined) return override;
  if (cached !== undefined) return cached;
  cached = env.ESKIZ_EMAIL && env.ESKIZ_PASSWORD ? new EskizSms({ email: env.ESKIZ_EMAIL, password: env.ESKIZ_PASSWORD, from: env.ESKIZ_FROM, baseUrl: env.ESKIZ_BASE_URL }) : null;
  return cached;
}

/** The verification SMS text for a code. */
export function codeText(code: string): string {
  return env.SMS_CODE_TEXT.replaceAll('{code}', code);
}
