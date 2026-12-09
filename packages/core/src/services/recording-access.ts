/**
 * Who may watch a recording, in which quality, and save it (docs/LIVE.md) — decided on the server for
 * every request (the player, the download, the app's ticket).
 *
 * A live lesson's recording follows the lesson's audience: its teacher and the administrator always (both
 * qualities, saving, deleting); its students and their parents with Premium (or the 3-day trial) in high
 * quality and may save it, for as long as it is kept; without Premium in standard quality (360p) for
 * FREE_HISTORY_DAYS days after the lesson. A recording the teacher marked «Asosiy material» stays open without
 * Premium in standard quality for as long as it is kept (no barrier to what everyone must learn). Where the
 * server makes no 360p copy (no ffmpeg), the free days play the original file. One narrowed
 * to some of the lesson's classes or groups is only for them (recording-manage.ts). A parents' meeting's
 * recording is open to the class's parents without Premium (high quality, watching only) and to the meeting's hosts;
 * an administration broadcast's recording to the broadcast's audience the same way, managed by the administrators.
 */
import type { Actor } from './access.js';
import type { Recording } from './live-recordings.js';
import { lessonForRecording } from './online-lessons.js';
import { meetingForRecording } from './meetings.js';
import { broadcastForRecording } from './broadcasts.js';
import { inRecordingAudience, recordingAudienceIds } from './recording-manage.js';
import { FREE_HISTORY_DAYS, hasPremium } from './subscriptions.js';
import { notFound } from '../lib/errors.js';

export type Quality = 'hq' | 'sd';
export type RecordingAccess = {
  /** Qualities this person may play, best first (empty: may not play now — `reason` says why). */
  qualities: Quality[];
  download: boolean;
  manage: boolean;
  premiumNeeded: boolean;
  /** Without Premium: free watching ends then. */
  freeUntil: Date | null;
  reason: string | null;
};

const both = (r: Recording): Quality[] => (r.sdFileId ? ['hq', 'sd'] : ['hq']);

export async function recordingAccess(actor: Actor, r: Recording, now = new Date()): Promise<RecordingAccess> {
  if (r.kind === 'meeting' || r.kind === 'broadcast') {
    const m = r.kind === 'meeting' ? await meetingForRecording(actor, r.refId) : await broadcastForRecording(actor, r.refId);
    if (!m) throw notFound('Yozuv topilmadi');
    if (r.status !== 'ready' && !m.staff) throw notFound('Yozuv topilmadi');
    return {
      qualities: r.status === 'ready' ? both(r) : [],
      download: m.staff,
      manage: m.staff,
      premiumNeeded: false,
      freeUntil: null,
      reason: r.status === 'ready' ? null : 'Yozuv hali tayyor emas',
    };
  }
  const { staff, endsAt } = await lessonForRecording(actor, r.refId);
  if (staff)
    return { qualities: r.status === 'ready' ? both(r) : [], download: true, manage: true, premiumNeeded: false, freeUntil: null, reason: r.status === 'ready' ? null : 'Yozuv hali tayyor emas' };
  if (r.status !== 'ready') throw notFound('Yozuv topilmadi');
  // Narrowed to some classes or groups: the others do not see it at all (same answer as a missing one).
  const narrowed = await recordingAudienceIds(r.id);
  if (narrowed.length && !(await inRecordingAudience(actor, narrowed))) throw notFound('Yozuv topilmadi');
  if (await hasPremium(actor.id)) return { qualities: both(r), download: true, manage: false, premiumNeeded: false, freeUntil: null, reason: null };
  // «Asosiy material»: open to every pupil of the lesson (and their parents) for as long as it is kept.
  if (r.essential) return { qualities: r.sdFileId ? ['sd'] : ['hq'], download: false, manage: false, premiumNeeded: false, freeUntil: null, reason: null };
  const freeUntil = new Date(Math.max(endsAt.getTime(), r.endedAt?.getTime() ?? 0) + FREE_HISTORY_DAYS * 86_400_000);
  if (now >= freeUntil) {
    return {
      qualities: [],
      download: false,
      manage: false,
      premiumNeeded: true,
      freeUntil,
      reason: `Bepul ko‘rish muddati (${FREE_HISTORY_DAYS} kun) tugagan. Premium bilan yozuvni yuqori sifatda ko‘rish va saqlab olish mumkin.`,
    };
  }
  // No 360p copy (the server has no ffmpeg, e.g. shared hosting): the free days play the only file there is —
  // otherwise nobody without Premium could watch a lesson's recording at all.
  if (!r.sdFileId) return { qualities: ['hq'], download: false, manage: false, premiumNeeded: false, freeUntil, reason: null };
  return { qualities: ['sd'], download: false, manage: false, premiumNeeded: false, freeUntil, reason: null };
}
