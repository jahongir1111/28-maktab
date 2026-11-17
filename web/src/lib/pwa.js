import { useEffect, useState } from 'react';

/**
 * Registers the service worker in production builds only (in dev it would cache Vite modules).
 * The worker caches static assets only — never /api responses — so private school data is
 * never stored on the device.
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.warn('Service worker registration failed', err);
    });
  });
}

// The browser may fire `beforeinstallprompt` before any component mounts, so capture it at startup.
let deferred = null;
const listeners = new Set();
const notify = () => {
  for (const l of listeners) l();
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Install-to-home-screen state: native prompt where the browser offers one (Chrome/Edge/Android). */
export function usePwaInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return {
    installed: isStandalone(),
    canPrompt: deferred !== null,
    async prompt() {
      if (!deferred) return 'unavailable';
      const ev = deferred;
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      deferred = null;
      notify();
      return outcome;
    },
  };
}
