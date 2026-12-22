# 3. Hand-written service worker instead of Workbox

- **Status:** Accepted
- **Date:** 2026-12

## Context

The app should keep working offline. The usual tool is `vite-plugin-pwa`
(Workbox), which precaches the bundle and manages updates. But this is a
privacy-first app where the caching policy should be obvious to a reader, and
Workbox would add three peer dependencies (workbox-build, workbox-window, an
assets generator) plus generated code that is hard to audit.

There is also a hard requirement: the worker must **not** interfere with model
downloads, which are cross-origin and managed by the model runtime's own Cache
API usage.

## Options considered

1. `vite-plugin-pwa` / Workbox — robust precaching, but heavier and less transparent.
2. Hand-written service worker — a few dozen lines, fully auditable.
3. No offline support.

## Decision

Option 2 (`public/sw.js`). The policy is small and explicit:

- **Navigations:** network first, cached shell fallback (a fresh deploy is picked
  up when online; offline still works).
- **Static assets:** stale-while-revalidate (hashed filenames are immutable, so a
  cached copy is safe while a fresh one refreshes).
- **Cross-origin requests:** ignored entirely, so model downloads pass straight
  through to the runtime's Cache API.

## Consequences

- **Positive:** the caching behaviour can be read and verified in one file; no
  generated Workbox bundle.
- **Positive:** zero extra dependencies; the privacy boundary (same-origin only)
  is enforced in one place.
- **Negative:** no automatic precache manifest, so the very first offline visit
  (before anything is cached) is not supported — acceptable, because the first
  visit is online by necessity.
- **Negative:** update handling is manual (versioned cache names), which is fine
  for a static portfolio app.