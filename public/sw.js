/*
 * LocalFlow AI Studio service worker.
 *
 * Purpose: keep the app shell available offline. It caches the page and its
 * static assets after they are first fetched, so a later visit works without a
 * network.
 *
 * Deliberate boundary: this worker only handles same-origin GET requests.
 * Model files are downloaded cross-origin (huggingface.co) and are managed by
 * the model runtime's own Cache API usage, so they are left completely
 * untouched here. Nothing is ever sent off the device by this file.
 */

const VERSION = 'v1';
const SHELL_CACHE = `localflow-shell-${VERSION}`;
const ASSET_CACHE = `localflow-assets-${VERSION}`;

// Derive every shell URL from the service worker's own scope so precaching and
// offline navigation work both at '/' and on a sub-path host such as GitHub
// Pages (/Frontend-Project-LOCALFLOW-AI-STUDIO/).
const BASE = new URL('./', self.registration.scope);
const absolute = (path) => new URL(path, BASE).href;
const SHELL_KEY = absolute('index.html');

// The smallest set of files that lets the shell boot even before any hashed
// asset has been cached. A single missing file must never block installation.
const SHELL_URLS = ['', 'index.html', 'manifest.webmanifest', 'icons/favicon.svg'].map(absolute);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.all(
          SHELL_URLS.map((url) =>
            cache.add(url).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Only same-origin GETs are ours to handle. Model downloads and any other
  // cross-origin traffic pass straight through, unmodified.
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Navigations: network first so a fresh deploy is picked up when online,
  // falling back to the cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          event.waitUntil(
            caches.open(SHELL_CACHE).then((cache) => cache.put(SHELL_KEY, copy)),
          );
          return response;
        })
        .catch(() =>
          caches.match(SHELL_KEY).then((cached) => cached ?? Response.error()),
        ),
    );
    return;
  }

  // Static assets (hashed JS/CSS, fonts, icons): stale-while-revalidate.
  // Hashed filenames are immutable, so a cached copy is safe to serve while a
  // fresh one is refreshed in the background.
  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      const cached = await cache.match(request);

      if (cached) {
        event.waitUntil(
          fetch(request)
            .then((response) => {
              if (response.ok) return cache.put(request, response.clone());
              return undefined;
            })
            .catch(() => undefined),
        );
        return cached;
      }

      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch {
        return new Response('Offline', { status: 504, statusText: 'Offline' });
      }
    })(),
  );
});