import { z } from 'zod';
import { env as core, isProd, optionalString, parseEnvOrExit } from '@m28/core/config.js';

/** Settings of the API server (website + mobile app API) on top of the shared ones in @m28/core. */
const ServerEnv = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(4000),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  /** Requests per minute per signed-in session (or per IP when signed out). */
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(30).max(10_000).default(600),
  /**
   * How many reverse proxies stand in front of the site (docker-compose.yml: 1 — Caddy). 0 (default): the site
   * is reached directly and the client's own address is used — an X-Forwarded-For header written by the client
   * is then never believed (it would choose the address every per-address limit is counted for).
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /** Request log level; default info in production, debug otherwise. ./sayt.sh uses warn (quiet terminal). */
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  /**
   * First-run setup code (`npm run dev` passes one so it can open the setup page); otherwise random.
   * Empty (`M28_SETUP_CODE=` in .env, or passed empty by docker-compose.yml) means not set.
   */
  M28_SETUP_CODE: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .regex(/^\d{4}-?\d{4}$/, 'sakkiz raqam, masalan 4821-7365')
      .optional(),
  ),
  /**
   * The director (chief administrator), applied at every start: created when missing, password set
   * when DIRECTOR_PASSWORD has a new value (@m28/core/services/director.ts). Unset = /setup as before.
   */
  DIRECTOR_LOGIN: optionalString,
  DIRECTOR_PASSWORD: optionalString,
  DIRECTOR_NAME: optionalString,
  /**
   * The platform owner (SUPER_ADMIN), applied at every start like the director
   * (@m28/core/services/platform-owner.ts). Unset = no platform owner account.
   */
  SUPER_ADMIN_LOGIN: optionalString,
  SUPER_ADMIN_PASSWORD: optionalString,
  SUPER_ADMIN_NAME: optionalString,
  /**
   * Online-lesson videos uploaded to the platform: the largest one (MB) and the space all of them may
   * take together (GB). Uploads stream to disk; one that would pass the limit — or leave the disk with
   * less than 1 GB free — is refused before it is stored.
   */
  VIDEO_MAX_MB: z.coerce.number().int().min(10).max(2000).default(500),
  VIDEO_STORAGE_GB: z.coerce.number().min(1).max(10_000).default(20),
});

export const env = { ...core, ...parseEnvOrExit(ServerEnv) };
export type Env = typeof env;
export { isProd };
