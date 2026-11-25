import { checkPassword } from '../../../packages/core/src/shared/password-rules.ts';

/**
 * Why the server would refuse this new password, or null — the server's own rule and words
 * (packages/core/src/shared/password-rules.ts), so a form says it while the person types.
 * `login`: the account's login; a password made of it is refused.
 */
export function passwordProblem(password, login) {
  return checkPassword(password, login)?.message ?? null;
}
