import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { onlineManager } from '@tanstack/react-query';
import { ApiError, api, errorText } from './api';
import { useOnline } from './net';
import type { ExamAnswer, ExamStart } from './types';

/**
 * A running test lives on the phone first, then on the server: every answer is written to the app's
 * private folder and sent; when the internet drops the answers wait here and go as soon as it is back
 * (or when the test is opened again). «Testni yakunlash» pressed offline is kept the same way. The
 * questions of the running attempt are kept too, so the test reopens after a restart without internet.
 * The server still decides everything — the time, the attempt, the grade: what reaches it after the
 * deadline is not counted. Nothing stays after the test is submitted or the user signs out.
 */
type Saved = { attemptId: string; answers: Record<string, ExamAnswer>; dirty: boolean; submit: boolean; at: number };

const isWeb = Platform.OS === 'web';
const DIR = 'exam-answers';
const PREFIX = 'm28.exam.';

const fileOf = (name: string) => new File(Paths.document, DIR, name);

function read(name: string): string | null {
  try {
    if (isWeb) return globalThis.localStorage?.getItem(PREFIX + name) ?? null;
    const f = fileOf(name);
    return f.exists ? f.textSync() : null;
  } catch {
    return null;
  }
}

function write(name: string, text: string) {
  try {
    if (isWeb) {
      globalThis.localStorage?.setItem(PREFIX + name, text);
      return;
    }
    const f = fileOf(name);
    if (!f.exists) f.create({ intermediates: true });
    f.write(text);
  } catch {
    /* storage full or unavailable: the answers are still sent while online */
  }
}

function remove(name: string) {
  try {
    if (isWeb) globalThis.localStorage?.removeItem(PREFIX + name);
    else {
      const f = fileOf(name);
      if (f.exists) f.delete();
    }
  } catch {
    /* ignore */
  }
}

const answersName = (examId: string) => `${examId}.json`;
const startName = (examId: string) => `${examId}.start.json`;

function parse<T>(text: string | null, ok: (v: unknown) => v is T): T | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}

const isSaved = (v: unknown): v is Saved =>
  typeof v === 'object' && v !== null && typeof (v as Saved).attemptId === 'string' && typeof (v as Saved).answers === 'object' && (v as Saved).answers !== null;

const isStart = (v: unknown): v is ExamStart => typeof v === 'object' && v !== null && typeof (v as ExamStart).attempt?.id === 'string' && Array.isArray((v as ExamStart).questions);

function loadSaved(examId: string, attemptId: string): Saved | null {
  const s = parse(read(answersName(examId)), isSaved);
  return s && s.attemptId === attemptId ? s : null;
}

/** The questions of a running attempt kept on the phone — only while its time is not over. */
export function loadStart(examId: string): ExamStart | null {
  const s = parse(read(startName(examId)), isStart);
  if (!s) return null;
  if (s.attempt.deadlineAt && new Date(s.attempt.deadlineAt).getTime() < Date.now()) return null;
  return s;
}

export function keepStart(examId: string, start: ExamStart) {
  write(startName(examId), JSON.stringify(start));
}

/** After «Testni yakunlash» reached the server: nothing of the test stays on the phone. */
export function dropExam(examId: string) {
  remove(answersName(examId));
  remove(startName(examId));
}

/** At sign-out nothing of any test stays on the phone. */
export function dropAllExams() {
  try {
    if (isWeb) {
      const ls = globalThis.localStorage;
      if (!ls) return;
      for (let i = ls.length - 1; i >= 0; i--) {
        const k = ls.key(i);
        if (k?.startsWith(PREFIX)) ls.removeItem(k);
      }
      return;
    }
    const d = new Directory(Paths.document, DIR);
    if (d.exists) d.delete();
  } catch {
    /* ignore */
  }
}

/** Errors worth retrying: no connection, the server restarting, too many requests. */
export const isTransient = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.code === 'unavailable' || e.status === 429 || e.status === 502 || e.status === 503 || e.status === 504);

export type SyncState = 'saved' | 'saving' | 'offline' | 'closed' | 'error';

/**
 * `answers` / `change` for the take screen, `state` (saved · saving · offline — kept on the phone, will
 * be sent · closed — the attempt is over · error), and the «submit when the internet is back» flag.
 */
export function useAnswerSync(examId: string, start: ExamStart) {
  const attemptId = start.attempt.id;
  const online = useOnline();
  const boot = useRef<{ answers: Record<string, ExamAnswer>; dirty: boolean; submit: boolean } | null>(null);
  if (boot.current === null) {
    const mine = loadSaved(examId, attemptId);
    const server = start.attempt.answers ?? {};
    boot.current = { answers: mine?.dirty ? { ...server, ...mine.answers } : { ...server }, dirty: Boolean(mine?.dirty), submit: Boolean(mine?.submit) };
  }
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>(boot.current.answers);
  const [state, setState] = useState<SyncState>(boot.current.dirty ? 'offline' : 'saved');
  const [message, setMessage] = useState('');
  const [pendingSubmit, setPendingSubmitState] = useState(boot.current.submit);
  const latest = useRef(boot.current.answers);
  const version = useRef(boot.current.dirty ? 1 : 0);
  const sent = useRef(0);
  const submitFlag = useRef(boot.current.submit);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoff = useRef(2000);
  /** The attempt is submitted: nothing more is kept or sent from this screen. */
  const finished = useRef(false);
  /** «Testni yakunlash» was pressed (also before a restart): the submit carries the answers, nothing is saved separately. */
  const held = useRef(boot.current.submit);

  const persist = useCallback(() => {
    if (finished.current) return;
    write(answersName(examId), JSON.stringify({ attemptId, answers: latest.current, dirty: version.current !== sent.current, submit: submitFlag.current, at: Date.now() } satisfies Saved));
  }, [examId, attemptId]);

  const push = useCallback(async (): Promise<void> => {
    if (retry.current) clearTimeout(retry.current);
    // A separate save next to the submit would only race it (and get 409 once the submit closed the attempt).
    if (finished.current || held.current) return;
    const v = version.current;
    if (v === sent.current) return;
    if (!onlineManager.isOnline()) {
      setState('offline');
      return;
    }
    setState('saving');
    try {
      await api.put(`/api/exam-attempts/${attemptId}/answers`, { answers: latest.current });
      sent.current = Math.max(sent.current, v);
      backoff.current = 2000;
      if (version.current === v) {
        persist();
        setState('saved');
      }
    } catch (e) {
      if (isTransient(e)) {
        setState('offline');
        retry.current = setTimeout(() => void push(), backoff.current);
        backoff.current = Math.min(backoff.current * 2, 30_000);
      } else if (e instanceof ApiError && e.status === 409) {
        setState('closed');
        setMessage(e.message);
      } else {
        setState('error');
        setMessage(errorText(e));
      }
    }
  }, [attemptId, persist]);

  // Keep the questions for a restart without internet.
  useEffect(() => {
    if (!finished.current) keepStart(examId, start);
  }, [examId, start]);

  // Online (at the start too — what this phone had not sent yet), the internet is back, or the app is
  // in front again: send right away.
  useEffect(() => {
    if (!online) return;
    backoff.current = 2000;
    void push();
  }, [online, push]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void push();
    });
    return () => {
      sub.remove();
      if (timer.current) clearTimeout(timer.current);
      if (retry.current) clearTimeout(retry.current);
    };
  }, [push]);

  const change = useCallback(
    (qid: string, value: ExamAnswer) => {
      const next = { ...latest.current, [qid]: value };
      latest.current = next;
      version.current += 1;
      setAnswers(next);
      persist();
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void push(), 600);
    },
    [persist, push],
  );

  const setPendingSubmit = useCallback(
    (on: boolean) => {
      submitFlag.current = on;
      setPendingSubmitState(on);
      persist();
    },
    [persist],
  );

  /** After «Testni yakunlash» reached the server: stop, and drop everything of this test from the phone. */
  const finish = useCallback(() => {
    finished.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (retry.current) clearTimeout(retry.current);
    submitFlag.current = false;
    setPendingSubmitState(false);
    dropExam(examId);
  }, [examId]);

  /** «Testni yakunlash» pressed (now or waiting for the internet): stop separate saves until the submit is answered. */
  const hold = useCallback(() => {
    held.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (retry.current) clearTimeout(retry.current);
  }, []);
  /** The submit was refused for a reason other than the connection: saving goes on as before. */
  const release = useCallback(() => {
    held.current = false;
    void push();
  }, [push]);

  return { answers, latest, change, state, message, flush: push, pendingSubmit, setPendingSubmit, finish, hold, release, online };
}
