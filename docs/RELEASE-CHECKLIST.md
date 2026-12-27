# Release Checklist

Status of every item for a public release. "Done" means verified in this
repository, not intended.

## Repository

- [x] Repository name matches the project (`Frontend-Project-LOCALFLOW-AI-STUDIO`)
- [x] `README.md` — overview, features, stack, run/test instructions, limitations
- [x] `LICENSE` — MIT for application code; model licences noted (all Apache-2.0)
- [x] `package.json` metadata — name, version 1.0.0, description, author,
      repository URL, keywords, `private: true` (protects against accidental
      npm publish)
- [x] `.gitignore` — build output, profiles, logs, model caches, test artifacts
- [x] Git history — clean, descriptive conventional commits; no secrets
      (full-history scan clean)
- [x] No `.env*` files exist or are tracked
- [x] Branches: `main` only; no stray branches

## Quality gates (all run against the committed code)

- [x] `npm run typecheck` — 0 errors
- [x] `npm run lint` — 0 errors
- [x] `npm test` — unit suite green
- [x] `npm run build` — production build succeeds
- [x] `npm run e2e` — smoke + accessibility suites green
- [x] `node scripts/verify-fixtures.mjs` — sample fixtures parse with the app's
      own parsers
- [x] `node scripts/ui-import-check.mjs` — every import format works through
      the real UI, invalid/empty files handled gracefully

## Verification artefacts

- [x] Real-inference verification (headless WASM): numbers in
      `docs/PERFORMANCE.md` (raw run logs are local-only by `.gitignore` policy)
- [x] Hardware benchmark (WebGPU + WASM sessions on real hardware):
      `benchmarks/hardware-*.json` (raw data, committed)
- [x] Model load times (cold/warm): `benchmarks/load-times.json` (committed)
- [x] WebGPU adapter probe: recorded in PERFORMANCE.md
- [x] Screenshots of the real app: `docs/screenshots/` (see README)
- [x] Manual QA report: `docs/QA-REPORT.md`

## Documentation

- [x] README (overview → limitations)
- [x] `docs/ARCHITECTURE.md`
- [x] `docs/SECURITY.md` (includes the fresh audit record)
- [x] `docs/PERFORMANCE.md` (measured, reproducible)
- [x] `docs/DEVELOPMENT-PROGRESS.md`
- [x] `docs/PORTFOLIO.md` (case study)
- [x] `docs/INTERVIEW-PREP.md` (19 topics, Q&A)
- [x] `docs/adr/` (6 decision records)
- [x] `docs/DEPLOYMENT.md`
- [x] `docs/DEMO.md` (live demonstration script)

## Deployment readiness

- [x] Static-output build confirmed (`dist/`)
- [x] SPA deep-link fallback documented for every target host
- [x] GitHub Pages sub-path instructions (`--base` + `404.html`)
- [x] No COOP/COEP requirement (single-threaded WASM decision)
- [x] **Published with explicit owner authorization:** pushed `main` to
      `Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO`, created annotated
      tag + release [`v1.0.0`](https://github.com/Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO/releases/tag/v1.0.0),
      and deployed to GitHub Pages (workflow run `52130586183` ✓):
      https://aliahasan399.github.io/Frontend-Project-LOCALFLOW-AI-STUDIO/

## Known limitations (disclosed in README + docs)

- Small-model inference; not a frontier-LLM experience.
- Redaction is pattern-based, not certified anonymisation.
- No at-rest encryption; compromised-device caveat.
- First offline visit is not precached (first visit is online by necessity).
- WebGPU throughput varies with hardware; WASM fallback is slow but functional.