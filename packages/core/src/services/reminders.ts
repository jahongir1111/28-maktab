import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { homework, homeworkSubmissions, subjects, teachingAssignments } from '../db/schema.js';
import { redactSecrets } from '../lib/env-files.js';
import { addDays, schoolHour, schoolToday } from '../lib/time.js';
import { assignmentAudience } from './records.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

/**
 * Remind students and parents the evening before a homework deadline. Every reminder has a dedupe
 * key, so running this from both the API server and the bot process never sends anything twice.
 */
export async function sendDeadlineReminders(now = new Date()): Promise<number> {
  if (schoolHour(now) < 16) return 0;
  const tomorrow = addDays(schoolToday(now), 1);
  const due = await db
    .select({ id: homework.id, title: homework.title, classId: teachingAssignments.classId, groupId: teachingAssignments.groupId, subjectName: subjects.name })
    .from(homework)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .where(eq(homework.dueDate, tomorrow));

  let created = 0;
  for (const hw of due) {
    // Only the students the homework was given to (a group's homework: its members).
    const { studentIds, parents } = await assignmentAudience(hw);
    // Students who already handed in an answer are not reminded.
    const done = new Set((await db.select({ id: homeworkSubmissions.studentId }).from(homeworkSubmissions).where(eq(homeworkSubmissions.homeworkId, hw.id))).map((r) => r.id));
    const items: NotificationInput[] = [];
    const body = `${hw.subjectName}: ${hw.title} — ertaga topshiriladi`;
    for (const sid of studentIds.filter((id) => !done.has(id))) {
      items.push({ userId: sid, kind: 'homework.deadline', title: 'Uy vazifasi muddati ertaga', body, dedupeKey: `hw-due:${hw.id}:${sid}` });
      for (const pid of parents.get(sid) ?? []) items.push({ userId: pid, kind: 'homework.deadline', title: 'Farzandingiz vazifasi muddati ertaga', body, dedupeKey: `hw-due:${hw.id}:${pid}` });
    }
    const ids = await createNotifications(db, items);
    created += ids.length;
    dispatchNotifications(ids);
  }
  return created;
}

/** What a background job did last — for the director's monitoring page and the bot's /health. */
export type JobState = {
  name: string;
  everyMs: number;
  runs: number;
  running: boolean;
  lastStartAt: string | null;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  /** Cleaned of secrets, short. Kept until a later run succeeds. */
  lastError: string | null;
  lastMs: number | null;
};

const jobs = new Map<string, JobState>();
/** Each job's «run once now» (the AI System Doctor's «retry a failed job»): resolves when that run ends. */
const runners = new Map<string, () => Promise<{ ok: boolean; error: string | null }>>();

/** Runs a background job once now (or waits for the run in progress). Null: no such job in this process. */
export function runJobNow(name: string): Promise<{ ok: boolean; error: string | null }> | null {
  return runners.get(name)?.() ?? null;
}

/** Background jobs of this process (copies). */
export function jobsStatus(): JobState[] {
  return [...jobs.values()].map((j) => ({ ...j }));
}

/**
 * Runs `fn` on an interval, logging (never throwing) failures and recording each run for the health
 * pages. A run is skipped while the previous one is still working, so slow runs never pile up.
 * Returns a stop function.
 */
export function every(name: string, ms: number, fn: () => Promise<unknown>, opts: { now?: boolean } = {}): () => void {
  const state: JobState = { name, everyMs: ms, runs: 0, running: false, lastStartAt: null, lastOkAt: null, lastErrorAt: null, lastError: null, lastMs: null };
  jobs.set(name, state);
  let current: Promise<{ ok: boolean; error: string | null }> | null = null;
  const run = () => {
    if (state.running && current) return current;
    state.running = true;
    const started = Date.now();
    state.lastStartAt = new Date(started).toISOString();
    current = fn()
      .then(() => {
        state.lastOkAt = new Date().toISOString();
        state.lastError = null;
        return { ok: true, error: null };
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        state.lastErrorAt = new Date().toISOString();
        state.lastError = redactSecrets(message).slice(0, 300);
        console.error(`[job:${name}]`, state.lastError);
        return { ok: false, error: state.lastError };
      })
      .finally(() => {
        state.running = false;
        state.runs++;
        state.lastMs = Date.now() - started;
      });
    return current;
  };
  runners.set(name, run);
  if (opts.now) void run();
  const t = setInterval(() => void run(), ms);
  return () => {
    clearInterval(t);
    if (jobs.get(name) === state) jobs.delete(name);
    if (runners.get(name) === run) runners.delete(name);
  };
}
