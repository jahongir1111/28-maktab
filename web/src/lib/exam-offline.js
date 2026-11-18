import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from './api';

/**
 * Answers of a running test are written to this device first and then sent: when the connection drops
 * they wait here and go as soon as it is back (or when the page is opened again), and «Topshirish»
 * pressed offline is sent the same way. The server still decides everything — the time, the attempt,
 * the grade; what reaches it after the deadline is not counted.
 */
const PREFIX = 'm28.exam.';
const key = (attemptId) => `${PREFIX}${attemptId}`;

export function loadLocal(attemptId) {
  try {
    const v = JSON.parse(localStorage.getItem(key(attemptId)) ?? 'null');
    return v && typeof v === 'object' && v.answers && typeof v.answers === 'object' ? v : null;
  } catch {
    return null;
  }
}

function saveLocal(attemptId, value) {
  try {
    localStorage.setItem(key(attemptId), JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    /* storage full or blocked: the answers are still sent while online */
  }
}

export function dropLocal(attemptId) {
  try {
    localStorage.removeItem(key(attemptId));
  } catch {
    /* ignore */
  }
}

/** At sign-out nothing of a test stays on a shared computer. */
export function dropAllLocal() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/** Errors worth retrying: no connection, or the server restarting. */
const transient = (e) => e instanceof ApiError && (e.status === 0 || e.code === 'unavailable' || e.status === 429);

/**
 * `answers` / `change` for the take page, and `state`:
 * saved · saving · offline (kept on the device, will be sent) · closed (the attempt is over) · error.
 */
export function useAnswerSync(attemptId, serverAnswers) {
  const [answers, setAnswers] = useState({});
  const [state, setState] = useState('saved');
  const [message, setMessage] = useState('');
  const latest = useRef({});
  const version = useRef(0);
  const sentVersion = useRef(0);
  const timer = useRef(null);
  const retry = useRef(null);
  const backoff = useRef(2000);
  const loaded = useRef(null);
  /** «Topshirish» was pressed: the submit request carries the answers, so nothing is saved separately meanwhile. */
  const held = useRef(false);

  const push = useCallback(async () => {
    if (!attemptId) return;
    clearTimeout(retry.current);
    // A separate save next to the submit would only race it (and get 409 once the submit closed the attempt).
    if (held.current) return;
    const v = version.current;
    if (v === sentVersion.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setState('offline');
      return;
    }
    setState('saving');
    try {
      await api.put(`/api/exam-attempts/${attemptId}/answers`, { answers: latest.current });
      sentVersion.current = Math.max(sentVersion.current, v);
      backoff.current = 2000;
      if (version.current === v) {
        saveLocal(attemptId, { answers: latest.current, dirty: false });
        setState('saved');
      }
    } catch (e) {
      if (transient(e)) {
        setState('offline');
        retry.current = setTimeout(() => void push(), backoff.current);
        backoff.current = Math.min(backoff.current * 2, 30_000);
      } else if (e instanceof ApiError && e.status === 409) {
        setState('closed');
        setMessage(e.message);
      } else {
        setState('error');
        setMessage(e instanceof Error ? e.message : String(e));
      }
    }
  }, [attemptId]);

  // The attempt from the server, plus what this device kept and had not sent yet.
  useEffect(() => {
    if (!attemptId || loaded.current === attemptId) return;
    loaded.current = attemptId;
    const local = loadLocal(attemptId);
    const merged = local?.dirty ? { ...(serverAnswers ?? {}), ...local.answers } : (serverAnswers ?? {});
    latest.current = merged;
    setAnswers(merged);
    if (local?.dirty) {
      version.current += 1;
      setState('offline');
      void push();
    }
  }, [attemptId, serverAnswers, push]);

  useEffect(() => {
    const online = () => {
      backoff.current = 2000;
      void push();
    };
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('online', online);
      clearTimeout(timer.current);
      clearTimeout(retry.current);
    };
  }, [push]);

  const change = useCallback(
    (next) => {
      latest.current = next;
      version.current += 1;
      setAnswers(next);
      saveLocal(attemptId, { answers: next, dirty: true });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void push(), 600);
    },
    [attemptId, push],
  );

  /** «Topshirish» pressed (now or waiting for the internet): stop separate saves until the submit is answered. */
  const hold = useCallback(() => {
    held.current = true;
    clearTimeout(timer.current);
    clearTimeout(retry.current);
  }, []);
  /** The submit was refused for a reason other than the connection: saving goes on as before. */
  const release = useCallback(() => {
    held.current = false;
    void push();
  }, [push]);

  return { answers, latest, change, state, message, flush: push, hold, release };
}
