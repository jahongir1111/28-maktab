import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { env, isProd } from './config.js';
import { AppError } from '@m28/core/lib/errors.js';
import { serviceHealth } from '@m28/core/services/health.js';
import { registerSessionHooks } from './auth/session.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin.js';
import { premiumManageRoutes } from './routes/premium-manage.js';
import { teacherRoutes } from './routes/teacher.js';
import { commonRoutes } from './routes/common.js';
import { publicRoutes } from './routes/public.js';
import { aiRoutes, aiTeacherRoutes } from './routes/ai.js';
import { aiAdminRoutes } from './routes/ai-admin.js';
import { appReleaseRoutes } from './routes/app-release.js';
import { verificationRoutes } from './routes/verification.js';
import { paymentRoutes } from './routes/payments.js';
import { locationRoutes } from './routes/location.js';
import { monitoringRoutes } from './routes/monitoring.js';
import { realtimeRoutes } from './realtime.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { quietClientAborts } from './logging.js';
import { requestMetrics } from './metrics.js';
import { installAiMonitor } from '@m28/core/services/ai-monitor.js';
import { contentRoutes } from './routes/content.js';
import { importRoutes } from './routes/imports.js';
import { reportRoutes } from './routes/reports.js';
import { setupRoutes } from './routes/setup.js';
import { seoRoutes } from './routes/seo.js';
import { examRoutes } from './routes/exams.js';
import { libraryRoutes } from './routes/library.js';
import { requestRoutes } from './routes/requests.js';
import { chatRoutes } from './routes/chat.js';
import { supportRoutes } from './routes/support.js';
import { i18nRoutes } from './routes/i18n.js';
import { lessonRoutes } from './routes/lessons.js';
import { platformRoutes } from './routes/platform.js';
import { liveRoutes } from './routes/live.js';
import { MAX_UPLOAD_BYTES } from '@m28/core/lib/storage.js';

const WEB_DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');

/** wss:// and https:// (or ws:// and http:// in development) of the configured LiveKit server. */
export function liveOrigins(url = env.LIVEKIT_URL): string[] {
  if (!url) return [];
  try {
    const u = new URL(url);
    const secure = u.protocol === 'wss:' || u.protocol === 'https:';
    return [`${secure ? 'wss' : 'ws'}://${u.host}`, `${secure ? 'https' : 'http'}://${u.host}`];
  } catch {
    return [];
  }
}

/**
 * Fastify's trustProxy for `hops` proxies in front of the site: only those hops are believed, so the client's
 * address is the one the outermost of our own proxies saw. 0: no proxy — the socket's address, always.
 */
export function trustProxySetting(hops: number): false | ((address: string, hop: number) => boolean) {
  return hops > 0 ? (_address: string, hop: number) => hop < hops : false;
}

/** Every route of an app (method and URL pattern), recorded as it is registered: the security test walks them all. */
export const ROUTES = new WeakMap<FastifyInstance, { method: string; url: string }[]>();

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  // AI answers follow the admin panel's provider order and every attempt is logged.
  installAiMonitor();
  const app = Fastify({
    logger: opts.logger
      ? {
          level: env.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),
          // Never log cookies, auth headers or request bodies (passwords, codes).
          redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-telegram-bot-api-secret-token"]'],
          hooks: { logMethod: quietClientAborts },
        }
      : false,
    // Behind Caddy (docker-compose.yml: TRUST_PROXY=1) the client's address is the one Caddy saw. Without a proxy
    // (TRUST_PROXY=0, e.g. a production build opened to phones on the school Wi-Fi) the connection's own address
    // is used: an X-Forwarded-For written by the client can never choose the address of the per-address limits.
    trustProxy: trustProxySetting(env.TRUST_PROXY),
    bodyLimit: 256 * 1024,
  });
  const routes: { method: string; url: string }[] = [];
  ROUTES.set(app, routes);
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) if (method !== 'HEAD') routes.push({ method, url: r.url });
  });

  // Force HTTPS in production: a plain-HTTP request (the reverse proxy reports it in X-Forwarded-Proto,
  // believed only when TRUST_PROXY ≥ 1) is sent to the same URL over https. Belt-and-braces with HSTS.
  // Only where the site's own address is https (PUBLIC_ORIGIN): a school computer or a Wi-Fi server runs
  // plain http on purpose (./sayt.sh writes http://localhost:…) — a redirect there made the site unreachable.
  if (isProd && env.PUBLIC_ORIGIN.startsWith('https://')) {
    app.addHook('onRequest', async (request, reply) => {
      if (request.protocol === 'http') {
        const host = request.host.replace(/:\d+$/, '');
        // Fastify v5: redirect(url, code).
        return reply.redirect(`https://${host}${request.url}`, 301);
      }
    });
  }

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // OpenStreetMap tiles for the parent's live-location map.
        imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'],
        fontSrc: ["'self'", 'data:'],
        // The live-video server (LiveKit: its WebSocket and its HTTPS API), when configured (docs/LIVE.md).
        connectSrc: ["'self'", ...liveOrigins()],
        // Online lessons: the platform's own video player (blob: for buffering) and embedded YouTube videos.
        mediaSrc: ["'self'", 'blob:', 'https:'],
        frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    // helmet's default is no-referrer, but OpenStreetMap's tile servers refuse tiles without a Referer
    // («Access blocked», tile usage policy). Only the site's origin is sent to other sites — never a path.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
  // Powerful browser features only for the site itself: camera and microphone (live lessons), location (a child's
  // consented sharing), screen sharing and fullscreen (live rooms); none for embedded pages; no payments API.
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('permissions-policy', 'camera=(self), microphone=(self), geolocation=(self), display-capture=(self), fullscreen=(self), payment=()');
    // API answers hold personal data: never kept by the browser or any cache unless a route says otherwise
    // (the public catalog and translations, the school's logo).
    if (request.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    return payload;
  });
  // Smaller answers on slow mobile internet: JSON, HTML, JS and CSS are compressed (br/gzip).
  await app.register(compress, { global: true, threshold: 1024, encodings: ['br', 'gzip'] });
  await app.register(cookie);
  // File uploads (homework answers, PDF materials, certificates, imports). Sizes are also checked per route.
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 5, fields: 20, fieldSize: 64 * 1024 } });
  // Signed-in traffic is limited per session, anonymous traffic per IP. A whole school often
  // shares one public IP (school Wi-Fi / NAT), so a per-IP limit would throttle everyone at once.
  // Only a session the server has CHECKED counts (request.sessionId, set by the session hook, which runs
  // before this per-route limit): a made-up token or cookie must never buy a fresh allowance — before the
  // penetration test of 2026-11-26 every random «Bearer …» header had its own bucket, so anonymous limits
  // (sign-in, applications, error reports) could be skipped entirely. Website files are not limited.
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_PER_MIN,
    timeWindow: '1 minute',
    allowList: (req) => !req.url.startsWith('/api/') && !req.url.startsWith('/hooks/'),
    keyGenerator: (req) => (req.sessionId ? `s:${req.sessionId.slice(0, 32)}` : `ip:${req.ip}`),
  });

  registerSessionHooks(app);

  // Real API answer times for «Tizim monitoringi» (route pattern, time, status — nothing else).
  // Website files are not counted (they are cached by the browser); nor is the live stream.
  app.addHook('onResponse', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    const route = request.routeOptions?.url;
    if (route === '/api/events') return;
    requestMetrics.record(route ? `${request.method} ${route}` : `${request.method} (noma’lum yo‘l)`, reply.elapsedTime, reply.statusCode);
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: { ...err.details, code: err.code, message: err.message } });
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 429) {
      return reply.code(429).send({ error: { code: 'rate_limited', message: 'Juda ko‘p urinish. Birozdan so‘ng qayta urinib ko‘ring.' } });
    }
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: { code: e.code ?? 'bad_request', message: 'So‘rov noto‘g‘ri' } });
    }
    request.log.error({ err }, 'unhandled error');
    if (!opts.logger) console.error('[api] unhandled:', err);
    // The director sees it in «Tizim monitoringi» (grouped, cleaned of secrets).
    void recordError('server', err, { path: `${request.method} ${request.routeOptions?.url ?? request.url}` });
    return reply.code(500).send({ error: { code: 'internal', message: 'Serverda kutilmagan xatolik' } });
  });

  // Public, secret-free health (uptime monitors, Docker/hosting health checks, the launchers): HTTP 503
  // only when the database is down; AI and Telegram are optional and only make `status` "degraded".
  const health = async (_request: FastifyRequest, reply: FastifyReply) => {
    const h = await serviceHealth();
    return reply
      .code(h.ok ? 200 : 503)
      .header('cache-control', 'no-store')
      .send(h);
  };
  app.get('/api/health', health);
  app.get('/health', health);

  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(premiumManageRoutes);
  await app.register(teacherRoutes);
  await app.register(commonRoutes);
  await app.register(publicRoutes);
  await app.register(aiRoutes);
  await app.register(aiTeacherRoutes);
  await app.register(aiAdminRoutes);
  await app.register(appReleaseRoutes);
  await app.register(verificationRoutes);
  await app.register(paymentRoutes);
  await app.register(locationRoutes);
  await app.register(monitoringRoutes);
  await app.register(realtimeRoutes);
  await app.register(contentRoutes);
  await app.register(importRoutes);
  await app.register(reportRoutes);
  await app.register(setupRoutes);
  await app.register(seoRoutes);
  await app.register(examRoutes);
  await app.register(libraryRoutes);
  await app.register(requestRoutes);
  await app.register(chatRoutes);
  await app.register(supportRoutes);
  await app.register(i18nRoutes);
  await app.register(lessonRoutes);
  await app.register(platformRoutes);
  await app.register(liveRoutes);

  // Serve the built web app (single-origin deployment) with SPA fallback.
  if (existsSync(WEB_DIST)) {
    await app.register(fastifyStatic, {
      root: WEB_DIST,
      wildcard: false,
      maxAge: isProd ? '1h' : 0,
      // Built files have a content hash in their name: browsers keep them for a year.
      setHeaders: (reply, path) => {
        if (isProd && /[\\/]assets[\\/]/.test(path)) reply.header('cache-control', 'public, max-age=31536000, immutable');
      },
    });
    app.setNotFoundHandler((request, reply) => {
      // Missing API routes and missing static files (e.g. an old hashed bundle) must 404 —
      // answering them with index.html would make browsers try to run HTML as JavaScript.
      const path = request.url.split('?')[0] ?? '';
      if (path.startsWith('/api/') || path.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(path) || request.method !== 'GET') {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Topilmadi' } });
      }
      return reply.type('text/html').sendFile('index.html', { maxAge: 0 });
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Topilmadi' } }));
  }

  return app;
}
