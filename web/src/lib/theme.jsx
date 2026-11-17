import { useCallback, useEffect, useState } from 'react';

const KEY = 'm28-theme';

function current() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Theme preference: saved choice wins, otherwise follows the OS setting live. */
export function useTheme() {
  const [theme, setThemeState] = useState(current);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      let saved = null;
      try {
        saved = localStorage.getItem(KEY);
      } catch {
        /* storage unavailable */
      }
      if (saved) return;
      const next = mq.matches ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      setThemeState(next);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setTheme = useCallback((t) => {
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* storage unavailable: theme still applies for this visit */
    }
    setThemeState(t);
    window.dispatchEvent(new CustomEvent('m28-theme', { detail: t }));
  }, []);

  useEffect(() => {
    const sync = (e) => setThemeState(e.detail);
    window.addEventListener('m28-theme', sync);
    return () => window.removeEventListener('m28-theme', sync);
  }, []);

  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
