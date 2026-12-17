import { purgeExpiredSessions } from './auth/session.js';
import { purgeSecurityPhotos } from '@m28/core/services/chat-security.js';
import { expireImports } from '@m28/core/services/imports.js';
import { every, sendDeadlineReminders } from '@m28/core/services/reminders.js';
import { pruneAiRequests } from '@m28/core/services/ai-monitor.js';
import { expireStaleOrders, sendSubscriptionReminders } from '@m28/core/services/subscriptions.js';
import { notifySilentShares, notifyUnansweredZoneExits, purgeStalePositions } from '@m28/core/services/location.js';
import { pruneErrors } from '@m28/core/services/monitoring.js';
import { runScheduledBackup } from '@m28/core/services/backup.js';
import { announceOverdueLessons, sendLiveLessonsStartingSoon } from '@m28/core/services/online-lessons.js';
import { closeDueExams, sendExamNotices } from '@m28/core/services/exams.js';
import { cleanupExamImages } from '@m28/core/services/exam-import.js';
import { asPlatform } from '@m28/core/db/index.js';
import { forEachSchool } from '@m28/core/services/schools.js';
import { runRecordingJobs } from '@m28/core/services/live-recordings.js';
import { runMeetingJobs, sendMeetingsStartingSoon } from '@m28/core/services/meetings.js';
import { closeForgottenBroadcasts } from '@m28/core/services/broadcasts.js';
import { relaySweep } from '@m28/core/services/live-relay.js';

/** Jobs that write a school's records run once per active school, in that school (docs/MULTI_SCHOOL.md). */
const perSchool = (fn: () => Promise<unknown>) => () => forEachSchool(fn);
/** Retention and expiry (only updates and deletes by age) cover every school, suspended ones too. */
const platformWide = (fn: () => Promise<unknown>) => () => asPlatform(fn);

/**
 * Background jobs of the API server. Telegram delivery is done by the bot process (bot/); the
 * reminders created here reach it through the database (see core services/notifications.ts).
 */
export function startJobs(): () => void {
  const stops = [
    every(
      'deadline',
      30 * 60_000,
      perSchool(() => sendDeadlineReminders()),
    ),
    // Premium: warnings 3 days / 1 day before the end and when it ended; unpaid orders are closed.
    every(
      'subscriptions',
      30 * 60_000,
      async () => {
        await platformWide(() => expireStaleOrders())();
        await perSchool(() => sendSubscriptionReminders())();
        // Live location: positions nobody updated for a day are deleted.
        await platformWide(() => purgeStalePositions())();
      },
      { now: true },
    ),
    // Live location: the homeroom teacher did not answer an exit in 20 minutes — the parents are told the plain
    // fact; a session from which nothing has come for 30 minutes — the parents are told (no fake «live»).
    every(
      'location-alerts',
      2 * 60_000,
      perSchool(async () => {
        await notifyUnansweredZoneExits();
        await notifySilentShares();
      }),
    ),
    // Online lessons whose teacher's video upload never finished are announced to the class anyway.
    every(
      'lessons',
      5 * 60_000,
      perSchool(() => announceOverdueLessons()),
    ),
    // Live recordings: saved ones are made playable (ffmpeg), abandoned uploads closed, expired ones deleted.
    every('recordings', 60_000, () => runRecordingJobs()),
    // Parents' meetings: forgotten open rooms closed; absent parents get the recording, then a daily reminder until watched.
    every(
      'meetings',
      5 * 60_000,
      perSchool(async () => {
        await runMeetingJobs();
        // The administration's broadcasts left open for hours (a closed browser) close themselves.
        await closeForgottenBroadcasts();
      }),
    ),
    // «Majlis 15 daqiqadan keyin» and «Jonli dars 10 daqiqadan keyin»: one reminder each, before the start.
    every(
      'live-soon',
      60_000,
      perSchool(async () => {
        await sendMeetingsStartingSoon();
        await sendLiveLessonsStartingSoon();
      }),
    ),
    // Tests whose time is over close themselves: open attempts are graded with what was saved.
    every(
      'exams',
      60_000,
      perSchool(() => closeDueExams()),
    ),
    // «Test boshlandi» when a scheduled test opens; «tugashiga N daqiqa qoldi» to those who have not handed it in.
    every(
      'exam-notices',
      60_000,
      perSchool(() => sendExamNotices()),
    ),
    // Question pictures of test files that were never saved as a test.
    every(
      'exam-images',
      6 * 3_600_000,
      platformWide(() => cleanupExamImages()),
    ),
    // Backup of the database and the files at BACKUP_HOUR, each one checked by a restore test.
    every('backup', 10 * 60_000, () => runScheduledBackup()),
    every('security-photos', 60 * 60_000, () => purgeSecurityPhotos()),
    every(
      'cleanup',
      3_600_000,
      async () => {
        await purgeExpiredSessions();
        // Live pieces of rooms nobody has sent to for hours (services/live-relay.ts).
        await relaySweep();
        await platformWide(() => expireImports())();
        await platformWide(() => pruneAiRequests())();
        await pruneErrors();
      },
      { now: true },
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
