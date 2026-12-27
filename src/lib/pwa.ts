import { useEffect, useState } from 'react';

/**
 * Registers the app-shell service worker.
 *
 * Runs only in production builds and only when the browser supports service
 * workers. The worker caches the app shell for offline use; it deliberately
 * ignores cross-origin model downloads (see public/sw.js). A failed
 * registration is not fatal — the app keeps working online.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  // BASE_URL-aware so the worker also works on sub-path hosts (e.g. GitHub
  // Pages project sites). For a root deploy this is exactly '/sw.js' + '/'.
  const baseUrl = import.meta.env.BASE_URL || '/';

  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl }).catch((error: unknown) => {
      console.warn('Service worker registration failed:', error);
    });
  });
}

/** True once the shell has been cached and can be served without a network. */
export function useOfflineReady(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let cancelled = false;

    navigator.serviceWorker.ready
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return ready;
}

/** Live browser connectivity, used to show an honest offline badge. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}