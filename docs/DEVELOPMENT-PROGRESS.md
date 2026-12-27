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

## Phase 7 — Post-completion audit, hardware verification & hardening

- **Fresh baseline audit:** every gate re-run from scratch (types, lint, 106
  unit tests, build, 22 E2E) — all green before touching anything.
- **Sample fixtures:** dependency-free generators for realistic test documents
  (`scripts/make-fixtures.mjs`): multi-page PDF assembled by hand (valid xref),
  minimal store-method ZIP DOCX, TXT/MD/CSV, plus invalid and empty edge-case
  files. Verified against the app's own parsers (`scripts/verify-fixtures.mjs`)
  — caught and fixed a fixture bug (trailing blank line created an empty page).
- **Real bug found and fixed — DOCX imports were broken in the browser:**
  `extractDocx` used `DOMParser`, which does not exist in dedicated workers, so
  every DOCX import crashed the extraction worker. Fixed by switching to
  `mammoth.extractRawText` (also removes any HTML parsing of untrusted content).
  Caught only by driving the real UI (`scripts/ui-import-check.mjs`, 9/9 pass).
- **Dependency cleanup:** `marked`, `dompurify`, `motion` found with zero
  imports project-wide and removed. Production tree: 11 packages.
- **Hardware benchmark** (`scripts/hw-benchmark.mjs`): controlled WebGPU and
  WASM sessions in visible Chrome with dedicated profiles on the target machine
  (i5-12400, Intel UHD 730, 16 GB). Backend separation enforced by deleting
  `navigator.gpu` from the main thread before app scripts run and asserted from
  the app's persisted records. **WebGPU execution confirmed by the app's own
  records** (`backend=webgpu` on every summarisation run); WASM runs stayed
  `gpuApiExposed=false`. Raw data committed in `benchmarks/`. Numbers in
  PERFORMANCE.md.
- **Real bug found and fixed — runtime store never updated outside the consent
  dialog:** the benchmark's load-time reads kept returning null, which exposed
  that `markReady` was only called from `ModelConsentDialog`. Any load through
  `runLocalTask` or the summarisation pipeline left Diagnostics claiming "None
  loaded" and could never short-circuit a redundant load. Fixed in both load
  paths; `scripts/measure-load-times.mjs` now measures cold/warm load from the
  app's own figures.
- **Measurement caveat learned:** rAF-based frame probes are throttled to ~1 Hz
  when the browser window is occluded (Chromium background throttling). Run 1's
  probes (idle ≈13.3 ms vs during-inference ≈15.7 ms) are the reported
  responsiveness numbers; run 2's throttled probe is documented, not hidden.
- **Benchmark tooling bugs fixed during the run** (each found by evidence,
  each fixed in the scripts, none in the app): a variable-name error that
  crashed summarisation trials; load-time reads that wiped the runtime store by
  navigating with full page loads instead of in-SPA; orphaned preview servers
  (un-awaited `taskkill`) holding Vite's project command lock — cleanup is now
  synchronous (`execSync`) and servers start with `--bypass-lock` +
  `--strictPort`; a `:text-is()` locator that matched nothing (Playwright picks
  the smallest text element, and the nav anchor also contains an icon); a
  reader looking for a "Last load" label that does not exist (the real metric
  is "Cold model load"); and the discovery that the **Cache API is partitioned
  per origin including port** — cross-port "warm" runs were silently cold.
- **Load times now measured from the app's own records:** cold (download +
  init) **124 s**, warm init median **7.8 s**, `backend=webgpu` on every load
  — which also proves the `markReady` fix end to end.
- **PWA hardening:** service-worker registration is now `BASE_URL`-aware so
  sub-path hosts (GitHub Pages) work.
- **Security review** (fresh): `npm audit` 0 vulnerabilities; full-tree licence
  scan (all permissive); secret scan of source + full git history (clean);
  personal-path scan of public docs (clean); no HTML rendering anywhere.
  Record in SECURITY.md.
- **Release prep:** MIT LICENSE, package metadata (repository, keywords,
  version 1.0.0), deployment guide, release checklist, demo script, interview
  preparation (19 topics), manual-QA driver.

## Phase 6 — Code-quality review (record of what was inspected)

- **Dependencies:** three production deps had zero imports project-wide
  (`marked`, `dompurify`, `motion`) — removed; the runtime tree is now 11
  packages. `sharp` remains only as a Transformers.js transitive (vision
  pipelines; Apache-2.0). Licence scan re-run after removal: all permissive.
- **Duplicate model initialisation:** the `modelAlreadyLoaded` short-circuit
  existed, but the runtime store was never marked ready outside the consent
  dialog — redundant load round-trips and stale diagnostics. Fixed via
  `markReady` in both load paths (Phase 7); load short-circuiting now works.
- **Worker lifecycle:** PDF.js loading tasks are destroyed on every exit path
  (success, parse failure, password, cancellation); worker restarts are counted
  and surfaced in Diagnostics; the document worker extracts pages sequentially
  to bound memory on integrated GPUs.
- **Bundle & code splitting:** route-level lazy loading plus manual chunks
  (`ai-runtime`, `pdf-parser`, `docx-parser`) verified in build output — main
  bundle ≈302 kB (94 kB gzip); heavy libraries download only when their screen
  opens.
- **IndexedDB patterns:** every access goes through repositories with Zod
  validation at the read boundary; explicit schema versions; `fingerprint`
  dedupes re-imports; RAG index caches invalidate on text-hash change.
- **Large documents:** 40-chunk ceiling with reported truncation, sequential
  page extraction, and token-batched streaming re-renders (~24 chars) so a long
  document cannot queue unbounded work or thrash React.
- **Cache lifecycle:** inspect (complete/partial/empty/unavailable) and purge
  are exposed in the Model Manager and Privacy centre; warm runs verified at
  zero network requests.
- **Error boundaries & failure surfaces:** per-route boundaries with reset;
  worker and AI failures surface as toasts/inline errors with actionable text;
  no telemetry by design.
- **Deliberately not changed:** the working deterministic logic (diff, parsers,
  chunk planner) and the visual identity — refactors without an evidence-backed
  problem are churn, not quality.

## Phase 8 — Manual QA and release hardening (record)

The QA driver (`scripts/manual-qa.mjs`) runs the real app in a visible Chrome
session with a dedicated disposable profile, exercises every workflow the way a
user would, saves results incrementally to `benchmarks/qa-manual.json`, and
captures screenshots into `docs/screenshots/`. Full per-check results live in
[`QA-REPORT.md`](QA-REPORT.md).

Run history:

- **Run #1 — 31/39.** Eight failures triaged: five were harness bugs (completion
  signals based on on-screen text instead of ground truth, stale toasts
  intercepting clicks, cascade races), the rest fed the fixes below.
- **Run #2 — 36/38 before an environment restart.** Produced the run's most
  valuable finding (D3): asked an unanswerable question, the small model
  answered correctly from pretrained knowledge and emitted citation markers at
  unrelated document pages.
- **Run #3 — 47/51, browser crash after check J2.** All four failures
  root-caused: D3 (app gap — no evidence floor), F1 (harness race — the page H1
  "Notes into *decisions* and actions" matched `/Decisions/i` on mount, so the
  body assertion ran before the extraction rendered), J2 (harness — the
  "Estimated usage" row is rendered on Diagnostics, not Privacy), J3 (collateral
  of the crash; the backup-export code itself is trivial).
- **Run #4 — 52/55, no crash.** D3, F1, J2 and J3 all passed; exposed B2
  (count-based IDB predicate anomaly) and K1/K2 (section K had never truly run;
  missing navigation to Privacy). Added a structural single-run guard to
  `useSummaryRunner` so two `start()` calls in one tick cannot double-run.
- **Run #5 — 55/55, all 11 workflows green.** Record-specific B2 predicate,
  K-section navigation and K2 store-level wipe verification all passed.
  Screenshot review of 16/16 images found one transient `"…"` capture on
  `12-privacy.png` (harness settle-wait added).
- **Run #6 — 54/55.** Settled privacy screenshot confirmed; one intermittent B7
  failure (reload vs. IndexedDB transaction teardown) root-caused and fixed in
  the driver by confirming durability before reload.
- **Run #7 — 55/55, definitive clean run.** All 11 workflows and all 16 settled
  screenshots; full per-check table in `QA-REPORT.md`.

Fixes arising from QA:

- **App:** deterministic weak-evidence gate for chat (`isInsufficientEvidence`,
  cosine floor 0.15 for all-MiniLM-L6-v2) — refusal happens *before* the model
  is invoked; rejected weak evidence is stored with the refusal for audit;
  citations now carry document id + passage excerpt and render as a separate
  "Retrieved evidence" disclosure; five new unit tests.
- **Harness:** ground-truth completion signals (IndexedDB counts, history item
  counts, article counts + Stop-button absence), stale-toast clearing, correct
  theme-control targeting, self-diagnosing failure captures, page-error dump at
  run end, screenshot captured before the (crash-prone) export step.

## Phase 9–10 — Publication and GitHub Pages deployment (authorized)

With explicit owner authorization:

- Pushed `main` to `Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO` at
  `f7098a0` (clean pre-publish checks: typecheck/lint/111 unit tests/build green,
  0 secrets in HEAD or history, empty remote → no divergence).
- Created annotated tag `v1.0.0` and GitHub release
  [`v1.0.0`](https://github.com/Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO/releases/tag/v1.0.0)
  with verified QA/performance/privacy results.
- Prepared GitHub Pages (base path, SPA fallback `404.html`, base-aware PWA and
  service worker, `BrowserRouter basename`, GitHub Actions workflow
  `.github/workflows/deploy-pages.yml`).
- **Linux CI caught two real release blockers hidden by Windows:**
  1. `.gitignore`'s `models/` pattern also ignored `src/features/models/`, so
     `ModelsPage.tsx` and `ModelConsentDialog.tsx` were never committed —
     scoped to `/models/` and committed both files (`4c9dce2`).
  2. GitHub Pages had to be enabled with `build_type: workflow` before
     `actions/configure-pages@v5` could succeed.
- Deployment workflow run `52130586183` completed (`build` ✓, `deploy` ✓) at
  https://aliahasan399.github.io/Frontend-Project-LOCALFLOW-AI-STUDIO/.
  Release tag `v1.0.0` stays on `f7098a0`; `e23821a` and `4c9dce2` are
  deployment-only follow-ups, documented in `docs/DEPLOYMENT.md`.

## Known limitations (carried forward)

- Local inference is small-model inference; not a frontier-LLM experience.
- Redaction is pattern-based, not certified anonymisation.
- The first offline visit is not precached (the first visit is online anyway).
- A closed tab cannot resume a running inference job; it is marked failed.