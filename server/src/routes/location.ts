import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam, parse, uuid } from '@m28/core/lib/validate.js';
import {
  answerLocationRequest,
  answerZoneExitAsParent,
  consentStats,
  issueSharePushToken,
  parentLocationView,
  recordPosition,
  recordPushedPosition,
  requestLocation,
  revokeLocationAsStudent,
  revokeSharePushToken,
  SHARE_MAX_MINUTES,
  SHARE_MIN_MINUTES,
  startLocationSharing,
  stopLocationAsParent,
  stopLocationSharing,
  studentLocationStatus,
} from '@m28/core/services/location.js';
import { requireRole } from '../auth/session.js';

/**
 * Live location: the parent asks, the child accepts and shares, either stops it. Coordinates are
 * returned by exactly one route — to the child's own parent with an accepted request.
 */
export async function locationRoutes(app: FastifyInstance) {
  // ---- Parent (their own linked child only) ----
  app.get('/api/parent/children/:id/location', async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    return parentLocationView(me, id);
  });
  app.post('/api/parent/children/:id/location', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    await requestLocation(me, id);
    return parentLocationView(me, id);
  });
  app.delete('/api/parent/children/:id/location', async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    await stopLocationAsParent(me, id);
    return parentLocationView(me, id);
  });
  // The child left the school's area: «Ruxsat beraman» / «Ruxsat bermayman» (only a parent who sees the location).
  app.post('/api/parent/children/:id/location/exits/:exitId', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const { id, exitId } = parse(idParam.extend({ exitId: uuid }), request.params);
    const body = parse(z.object({ allow: z.boolean() }), request.body);
    await answerZoneExitAsParent(me, exitId, body.allow, id);
    return parentLocationView(me, id);
  });

  // ---- Student (their own consents and position) ----
  app.get('/api/me/location', async (request) => {
    const me = requireRole(request, 'student');
    return studentLocationStatus(me.id);
  });
  app.post('/api/me/location/consents/:id/:answer', async (request) => {
    const me = requireRole(request, 'student');
    const { id, answer } = parse(idParam.extend({ answer: z.enum(['accept', 'decline']) }), request.params);
    return answerLocationRequest(me, id, answer === 'accept');
  });
  app.delete('/api/me/location/consents/:id', async (request) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    return revokeLocationAsStudent(me, id);
  });
  app.delete('/api/me/location', async (request) => {
    const me = requireRole(request, 'student');
    return revokeLocationAsStudent(me, null);
  });
  // A sharing session the child starts (15 minutes – 12 hours) and may stop at any time; positions from
  // the app or the website are accepted only inside it.
  // «persistent»: «o‘zim to‘xtatmagunimcha» — until the child stops it (the parents are told when it stops).
  app.post('/api/me/location/share', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'student');
    const body = parse(
      z
        .object({ minutes: z.number().int().min(SHARE_MIN_MINUTES).max(SHARE_MAX_MINUTES).optional(), persistent: z.boolean().optional(), source: z.enum(['app', 'web']).default('app') })
        .refine((b) => b.persistent === true || b.minutes !== undefined, 'Ulashish muddatini tanlang'),
      request.body,
    );
    return startLocationSharing(me, body);
  });
  app.delete('/api/me/location/share', async (request) => {
    const me = requireRole(request, 'student');
    return stopLocationSharing(me);
  });
  // From the app or the website while sharing (when the position changes, at most every few seconds).
  app.post('/api/me/location', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'student');
    const body = parse(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100_000).nullable().optional(),
        source: z.enum(['app', 'web']).optional(),
      }),
      request.body,
    );
    return recordPosition(me.id, { lat: body.lat, lng: body.lng, accuracyM: body.accuracy ?? null, source: body.source ?? 'app', livePeriodSec: null });
  });

  // «Ilova yopiq bo‘lsa ham yuborish» (the phone app, only when the child turns it on): a token that can only
  // send positions of the current app session, until it ends (docs/LIVE.md §7).
  app.post('/api/me/location/share/background', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'student');
    return issueSharePushToken(me);
  });
  app.delete('/api/me/location/share/background', async (request) => {
    const me = requireRole(request, 'student');
    await revokeSharePushToken(me);
    return { ok: true };
  });
  // The phone in the background: no sign-in — the session's token in `x-m28-share-token`.
  app.post('/api/location/push', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const token = request.headers['x-m28-share-token'];
    const body = parse(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100_000).nullable().optional(),
      }),
      request.body,
    );
    return recordPushedPosition(typeof token === 'string' ? token : '', { lat: body.lat, lng: body.lng, accuracyM: body.accuracy ?? null });
  });

  // ---- Director: consent records only, never coordinates ----
  app.get('/api/admin/location', async (request) => {
    requireRole(request, 'admin');
    return consentStats();
  });
}
