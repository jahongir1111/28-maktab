import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, conflict, forbidden } from '@m28/core/lib/errors.js';
import { FailureThrottle } from '@m28/core/lib/throttle.js';
import { parse } from '@m28/core/lib/validate.js';
import { createFirstAdmin, hasActiveAdmin, setupCodeMatches } from '@m28/core/services/setup.js';
import { createSession } from '../auth/session.js';
import { forgetSetupCode, setupCode } from '../setup.js';

const SetupBody = z.object({
  code: z.string().trim().min(1).max(40),
  login: z.string().trim().min(1).max(60),
  fullName: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
});

// Wrong codes: 10 per IP per 15 minutes, and after 50 in total this process stops accepting codes
// until it is restarted (a restart prints a new code). 10^8 codes make guessing hopeless anyway.
const throttle = new FailureThrottle(10, 15 * 60_000);
const MAX_TOTAL_FAILURES = 50;
let totalFailures = 0;

/** First administrator in the browser — only while there is none, only with the console's setup code. */
export async function setupRoutes(app: FastifyInstance) {
  app.get('/api/setup', async () => {
    const needed = !(await hasActiveAdmin());
    if (needed) setupCode(); // the code is in the console by the time the page asks for it
    return { needed };
  });

  app.post('/api/setup', async (request, reply) => {
    const body = parse(SetupBody, request.body);
    if (await hasActiveAdmin()) throw conflict('Tizim allaqachon sozlangan — kirish sahifasidan kiring.', 'already_set_up');
    if (totalFailures >= MAX_TOTAL_FAILURES) {
      throw new AppError(429, 'rate_limited', 'Juda ko‘p noto‘g‘ri kod kiritildi. Saytni qayta ishga tushiring — yangi kod chiqadi.');
    }
    const wait = throttle.retryAfter(request.ip);
    if (wait > 0) throw new AppError(429, 'rate_limited', `Juda ko‘p noto‘g‘ri urinish. ${Math.ceil(wait / 60_000)} daqiqadan so‘ng qayta urinib ko‘ring.`);
    if (!setupCodeMatches(body.code, setupCode())) {
      throttle.fail(request.ip);
      totalFailures++;
      throw forbidden('Sozlash kodi noto‘g‘ri. U sayt ishlayotgan oynada yozilgan (Docker’da: docker compose logs site).', 'invalid_setup_code');
    }
    const user = await createFirstAdmin(body);
    forgetSetupCode();
    await createSession(reply, user.id, request.headers['user-agent'], 'cookie');
    return { user: { id: user.id, role: user.role, login: user.login, fullName: user.fullName, mustChangePassword: false } };
  });
}
