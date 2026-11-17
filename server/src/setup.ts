/**
 * This process's one-time code for creating the first administrator in the browser (/setup; the
 * rules are in @m28/core/services/setup.ts). It is printed in the website's own console the first
 * time it is needed and forgotten once the administrator exists.
 */
import { newSetupCode } from '@m28/core/services/setup.js';
import { env } from './config.js';

let code: string | null = null;

export function setupCode(): string {
  if (!code) {
    code = env.M28_SETUP_CODE ?? newSetupCode();
    console.log(`[setup] Administrator hali yo‘q — saytni brauzerda sozlang: ${env.PUBLIC_ORIGIN}/setup`);
    console.log(`[setup] Sozlash kodi: ${code}  (bir martalik; birinchi administrator yaratilgach bekor bo‘ladi)`);
  }
  return code;
}

export function forgetSetupCode(): void {
  code = null;
}
