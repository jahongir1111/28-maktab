import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam, parse } from '@m28/core/lib/validate.js';
import {
  answerLocationRequest,
  consentStats,
  decideZoneExitAsTeacher,
  issueSharePushToken,
  parentLocationView,
  pauseLocationAsParent,
  recordPosition,
  recordPushedPosition,
  requestLocation,
  resumeLocationAsParent,
  revokeLocationAsStudent,
  revokeSharePushToken,
  SHARE_MAX_MINUTES,
  SHARE_MIN_MINUTES,
  startLocationSharing,
  stopLocationAsParent,
  stopLocationSharing,
  studentLocationStatus,
  teacherZoneExits,
} from '@m28/core/services/location.js';
import { requireRole } from '../auth/session.js';

/** The phone's own battery reading sent with a position (never estimated). */
const battery = z
  .object({ levelPct: z.number().min(0).max(100), charging: z.boolean().nullable().optional() })
  .nullable()
  .optional();

/**
 * Live location: the parent asks, the child accepts (sharing starts by itself), only a linked parent pauses
 * or resumes it (consent 2026-12). Live coordinates are returned by exactly one route — to the child's own
 * parent with an accepted request; the homeroom teacher gets only the exit point of a reported exit.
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
  // Only a linked parent stops («To‘xtatish») or resumes («Qayta yoqish») the sharing — the child cannot.
  app.post('/api/parent/children/:id/location/pause', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    return pauseLocationAsParent(me, id);
  });
  app.post('/api/parent/children/:id/location/resume', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    return resumeLocationAsParent(me, id);
  });

  // ---- Homeroom teacher: reported exits of their class's children (the exit point only) and HA / YO‘Q ----
  app.get('/api/teacher/zone-exits', async (request) => {
    const me = requireRole(request, 'teacher');
    return teacherZoneExits(me);
  });
  app.post('/api/teacher/zone-exits/:id', { config: { rateLimit: { max: 60, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ approved: z.boolean() }), request.body);
    await decideZoneExitAsTeacher(me, id, body.approved);
    return teacherZoneExits(me);
  });

  // ---- Student (their own consents and position) ----
  app.get('/api/me/location', async (request) => {
    const me = requireRole(request, 'student');
    return studentLocationStatus(me.id);
  });
  // Accepting starts the sharing at once from the device that accepted (`source`).
  app.post('/api/me/location/consents/:id/:answer', async (request) => {
    const me = requireRole(request, 'student');
    const { id, answer } = parse(idParam.extend({ answer: z.enum(['accept', 'decline']) }), request.params);
    const body = parse(
      z
        .object({ source: z.enum(['app', 'web']).optional() })
        .nullable()
        .optional(),
      request.body,
    );
    return answerLocationRequest(me, id, answer === 'accept', body?.source ?? 'app');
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
  // (Re)starting from the app or the website: under parent control always without an end (never over a
  // parent's pause); under an earlier consent for 15 minutes – 12 hours or «persistent». Stopping by the child:
  // only under an earlier consent (parent_controls otherwise).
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
        battery,
      }),
      request.body,
    );
    return recordPosition(me.id, { lat: body.lat, lng: body.lng, accuracyM: body.accuracy ?? null, source: body.source ?? 'app', livePeriodSec: null, battery: body.battery ?? null });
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
        battery,
      }),
      request.body,
    );
    return recordPushedPosition(typeof token === 'string' ? token : '', { lat: body.lat, lng: body.lng, accuracyM: body.accuracy ?? null, battery: body.battery ?? null });
  });

  // ---- Director: consent records only, never coordinates ----
  app.get('/api/admin/location', async (request) => {
    requireRole(request, 'admin');
    return consentStats();
  });
}
