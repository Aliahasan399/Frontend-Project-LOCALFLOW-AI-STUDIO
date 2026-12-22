# Development Progress

A running log of what was built, in what order, and what was verified at each
step. "Verified" always means a command was run and its output observed — never
an assumption.

## Phase 0 — Scaffold and foundations

- Repository scaffolded: React 19, TypeScript (strict), Vite 8, Tailwind CSS 4,
  ESLint 10 flat config, Vitest, Playwright, axe-core.
- Design system: semantic colour tokens (light + dark), spacing/radius scales,
  typography, UI primitives (Button, Card, Badge, Dialog, Field, ProgressBar,
  EmptyState, Toast, skeletons, error boundaries).
- App shell: sidebar navigation, command palette (⌘K), theme toggle, skip link.
- Landing page with an honest network-boundary section.
- **Verified:** `tsc -b` clean, `eslint .` clean, first Vitest suite green,
  `vite build` succeeds.

## Phase 1 — Document pipeline (vertical slice)

- Document worker (PDF.js 6, Mammoth, PapaParse) with page-preserving
  extraction and a typed protocol + crash-recovering bridge.
- AI worker (Transformers.js) with WebGPU→WASM fallback, token streaming,
  cancellation, tokenizer-based counting, embeddings.
- Summarisation: token-aware chunk planning, hierarchical reduce, ten styles.
- IndexedDB (Dexie) with versioned schema and Zod-validated repositories.
- Consent store + dialog; model runtime store with real Cache-API inspection.
- Screens: Dashboard, Documents, Document workspace, Models, Performance,
  Privacy, Settings.
- **Verified:** local commit `67e0e1d`. `tsc` 0 errors, `eslint` 0 errors,
  **52/52** unit tests, production build green.

## Phase 2 — Remaining modules and screens

Built and wired (no placeholders remain; the `ComingSoonPage` was deleted):

- **Writing studio** — eight presets, live streaming, local draft history.
- **Document chat** — real embeddings (`all-MiniLM-L6-v2`) + lexical fallback,
  page citations, `embedded:false` surfaced in the UI.
- **Compare** — deterministic word-level LCS diff with a 4M-cell cap.
- **Meeting notes** — strict line-format parser, defensive fallback, owners and
  deadlines `null` when absent.
- **Templates** — ten built-ins + user templates, favourites, duplication.
- **Redaction** — pattern detection with review-before-apply.
- **Task queue** — real serialised queue persisted in IndexedDB; `recover()`
  marks interrupted jobs failed.
- Router rewired to all real screens.
- **Verified:** `tsc` 0, `eslint` 0, **106/106** unit tests, build green.

New unit tests added this phase: comparison (7), redaction (11), meeting
extraction (17), RAG retrieval scoring (11), job queue (7).

## Phase 3 — PWA / offline

- `public/manifest.webmanifest`, SVG icons, hand-written `public/sw.js`
  (network-first navigations, stale-while-revalidate assets, cross-origin
  ignored so model downloads pass through untouched).
- Service-worker registration (`src/lib/pwa.ts`, production only) + an honest
  "Offline · cached shell active" badge in the shell.
- **Verified:** build emits `sw.js`, manifest and icons; `tsc`/`eslint` clean.

## Phase 4 — End-to-end tests

- Playwright configured against the production build on a dedicated port (the
  default 4173 was occupied by an unrelated project on this machine).
- Smoke suite: landing page, **every app route renders a real screen with no
  "Coming Soon"**, route fallbacks, command-palette navigation.
- Accessibility suite (axe-core): five routes audited for serious/critical
  violations. The first run **caught real bugs**, all fixed:
  - `aria-prohibited-attr` — an `aria-label` on the generic toast container div.
  - `color-contrast` — light-theme `--color-ink-muted` was ~4.36:1; darkened to
    clear 4.5:1 on every paper surface.
  - `label-content-name-mismatch` / `label` — the logo link and the sr-only file
    input now agree with their visible/accessible names.
  - `nested-interactive` — the landing page and dashboard wrapped `<Link>` in
    `<Button>`; replaced with `LinkButton` (a real `<a>` styled as a button).
- **Verified:** **22/22** E2E tests pass against `vite preview` (17 smoke +
  5 accessibility).

## Phase 5 — Real-inference verification

- Scripted run against the real app (`scripts/verify-inference.mjs`): drives the
  Writing Studio in headless Chromium, downloads the default model, runs
  inference, and records the network boundary and the app's own throughput.
- **The first run failed** with `[webgpu] Error: Failed to get GPU adapter` —
  a real bug: a browser can expose `navigator.gpu` while `requestAdapter()`
  returns null (headless/VM/GPU-disabled). Fixed by probing for a real adapter
  in the AI worker and downgrading to WASM when none exists.
- **After the fix, inference succeeded.** Measured (headless WASM, no GPU):
  **0.22–0.28 tok/s**, a genuine fact-preserving rewrite, and — on warm cache —
  **zero external network requests**. The cold run downloaded ~278 MB from
  `huggingface.co` and its CDN only. Full detail in [`PERFORMANCE.md`](PERFORMANCE.md).

## Phase 6 — Documentation

- README, ARCHITECTURE, SECURITY, six ADRs, this progress log, portfolio notes.

## Quality-gate summary

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | 0 errors |
| Lint | `npm run lint` | 0 errors |
| Unit | `npm test` | 106/106 pass |
| Build | `npm run build` | success |
| E2E (smoke + a11y) | `npm run e2e` | 22/22 pass |
| Inference | `node scripts/verify-inference.mjs` | verified — see PERFORMANCE.md |

## Known limitations (carried forward)

- Local inference is small-model inference; not a frontier-LLM experience.
- Redaction is pattern-based, not certified anonymisation.
- The first offline visit is not precached (the first visit is online anyway).
- A closed tab cannot resume a running inference job; it is marked failed.