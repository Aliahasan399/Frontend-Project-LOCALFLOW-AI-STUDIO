# LocalFlow AI Studio

A document workspace where the language model runs **on your hardware**, not on a
server. Import a PDF, DOCX, Markdown, CSV or plain-text file; summarise it,
rewrite a draft, ask a source-grounded question, compare two revisions, or pull
action items out of meeting notes — without the file ever leaving your device.

There is no backend, no account, no API key and no telemetry. The only outbound
requests the application can make are for **model weights you explicitly choose
to download** from Hugging Face, and the static app assets on a first visit.

> **Status:** released as **v1.0.0** · feature-complete vertical product. Every
> screen below is real and wired; nothing is a "coming soon" placeholder. The
> honest limitations are listed at the bottom of this file and in
> [`docs/SECURITY.md`](docs/SECURITY.md).

- **Live demo:** https://aliahasan399.github.io/Frontend-Project-LOCALFLOW-AI-STUDIO/
  (deployed with GitHub Pages via `.github/workflows/deploy-pages.yml`)
- **Repository:** https://github.com/Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO
- **Release:** [v1.0.0](https://github.com/Aliahasan399/Frontend-Project-LOCALFLOW-AI-STUDIO/releases/tag/v1.0.0)

## Screens

Genuine captures of the running application (no mockups). Full set in
[`docs/screenshots/`](docs/screenshots/).

| | |
| --- | --- |
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Document workspace with a saved summary](docs/screenshots/04-workspace-summary.png) |
| Dashboard with live device capabilities | Workspace: extracted text, summaries with real backend/timing metrics |
| ![Document chat](docs/screenshots/06-document-chat.png) | ![Writing studio](docs/screenshots/05-writing-studio.png) |
| Grounded chat with page citations | Streaming rewrite in the writing studio |
| ![Comparison](docs/screenshots/07-compare.png) | ![Meeting notes](docs/screenshots/08-meetings.png) |
| Deterministic word-level diff | Extraction with stated owners only |
| ![Models](docs/screenshots/03-models.png) | ![Diagnostics](docs/screenshots/13-diagnostics.png) |
| Model manager: size, licence, cache state | Diagnostics: backend, adapter, cache, queue |
| ![Dark mode](docs/screenshots/16-dashboard-dark.png) | ![Landing page](docs/screenshots/15-landing-dark.png) |
| Every token is a CSS variable; dark mode is free | The privacy story, up front |

---

## What it does

| Area | Capability |
| --- | --- |
| **Documents** | Import PDF / DOCX / Markdown / CSV / TXT in a worker. Page numbers survive extraction so citations stay honest. |
| **Summarisation** | Ten styles (executive, detailed, short, bullets, findings, dates, risks, conclusions, beginner, study). Token-aware chunking + hierarchical reduce. |
| **Writing studio** | Eight rewrite presets (clarity, concise, formal, bullets, simplify, expand, tone, grammar). Streams tokens live. |
| **Document chat** | Retrieval-augmented Q&A. Chunks are embedded locally (`all-MiniLM-L6-v2`, 384-dim) and retrieved by cosine similarity, with a lexical fallback that the UI labels honestly. |
| **Compare** | Deterministic word-level LCS diff first; the model may explain changes but never replaces them. |
| **Meeting notes** | Strict line-format extraction with a defensive parser. Owners and deadlines stay `null` when the notes did not state them — nothing is invented. |
| **Templates** | A local prompt library: ten built-ins plus your own, with favourites and duplication. |
| **Redaction** | Pattern-based detection (email, phone, ID-like runs, URLs, custom terms) with mandatory review-before-apply. |
| **Task queue** | A real serialised job queue persisted in IndexedDB. One inference session means one job at a time. |
| **System** | Dashboard, model manager with download consent, diagnostics, privacy centre, settings. |

## Privacy model, stated plainly

- **What leaves the browser:** requests for model weights you choose to download,
  and static application assets on a first visit.
- **What never leaves:** document text, prompts, embeddings, chat history,
  summaries and any generated output.
- **What is not claimed:** local storage is not encrypted at rest; browser
  extensions or a compromised device are outside the app's control.
- **What you can verify:** the Diagnostics screen logs the classes of outbound
  request the app can make, and the Network tab will show only `huggingface.co`
  during a model download.

Full detail in [`docs/SECURITY.md`](docs/SECURITY.md).

## Models

The catalogue is curated and verified against each model card; unknown numbers
stay `null` rather than being guessed. Source: `src/core/ai/model-registry/models.ts`.

| Model | Task | Quant | Size | Licence | Role |
| --- | --- | --- | --- | --- | --- |
| `HuggingFaceTB/SmolLM2-360M-Instruct` | generation | q4f16 | ~273 MB | Apache-2.0 | **Default** |
| `HuggingFaceTB/SmolLM2-135M-Instruct` | generation | q4f16 | ~118 MB | Apache-2.0 | Low-memory fallback |
| `Xenova/distilbart-cnn-6-6` | summarisation | q8 | ~155 MB | Apache-2.0 | Optional dedicated summariser |
| `Xenova/all-MiniLM-L6-v2` | embeddings | q8 | ~23 MB | Apache-2.0 | Chat retrieval (default) |

Inference runs through **Transformers.js**: WebGPU when the device exposes it,
with an automatic WASM fallback. The first download for a model requires a
connection and an explicit consent click; consent is recorded per model and per
terms edition, and is revocable from the Model Manager.

## Tech stack

React 19 · TypeScript (strict) · Vite 8 · Tailwind CSS 4 · Zustand · Zod ·
Dexie (IndexedDB) · Transformers.js 4 · PDF.js 6 · Mammoth · Vitest ·
Playwright · axe-core · ESLint 10.

No server runtime. The production output is a static bundle.

## Running it

```bash
npm install          # install dependencies
npm run dev          # start the dev server (http://localhost:5173)
npm run build        # type-check + production build into dist/
npm run preview      # serve the production build (http://localhost:4173)
```

The app is fully usable offline after the first load: a service worker caches
the app shell (see `public/sw.js`). Model files are cached separately by the
model runtime via the Cache API.

## Testing

```bash
npm run typecheck    # tsc -b --noEmit
npm run lint         # eslint .
npm test             # vitest run  (111 unit tests)
npm run e2e          # playwright test  (needs `npx playwright install chromium`)
```

Unit tests cover the deterministic logic: chunk planning, summarisation prompts,
model-registry integrity, document normalisation and validation, consent,
word-level diffing, redaction, meeting extraction, RAG scoring and the job
queue. End-to-end tests verify that every route renders a real screen (no
placeholder remains) and audit five routes with axe-core for serious accessibility
violations.

Beyond the standard gates, the repository ships its own verification tooling —
every number in the docs comes from one of these:

| Command | What it proves |
| --- | --- |
| `npm run verify:fixtures` | sample documents parse with the app's own PDF.js/Mammoth |
| `npm run check:imports` | every import format works through the real UI; invalid/empty files handled gracefully |
| `npm run verify:inference` | real browser inference: download, generation, network boundary, throughput |
| `npm run benchmark:hardware` | controlled WebGPU vs WASM sessions on real hardware (raw JSON in `benchmarks/`) |
| `npm run measure:load-times` | cold/warm model load from the app's own runtime records |
| `npm run probe:webgpu` | adapter/device availability + the backend-separation mechanism on this machine |
| `node scripts/manual-qa.mjs` | full user-acceptance run over every workflow; raw results in `benchmarks/qa-manual.json`, report in `docs/QA-REPORT.md` |

Real model inference is measured by driving the actual app in a browser and is
reported honestly in [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — including the
WebGPU→WASM adapter-probe bug it caught and the DOCX worker bug the UI-level
import checks caught. No metrics in this repository are fabricated.

## Documentation map

| Document | Contents |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | contexts, worker boundaries, data flows, testing strategy |
| [`docs/SECURITY.md`](docs/SECURITY.md) | the network boundary, consent model, honest limits, fresh audit record |
| [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) | measured WebGPU/WASM results, methodology, the bugs it caught |
| [`docs/QA-REPORT.md`](docs/QA-REPORT.md) | user-acceptance results, workflow by workflow |
| [`docs/DEVELOPMENT-PROGRESS.md`](docs/DEVELOPMENT-PROGRESS.md) | the build log, phase by phase |
| [`docs/PORTFOLIO.md`](docs/PORTFOLIO.md) | the engineering case study |
| [`docs/INTERVIEW-PREP.md`](docs/INTERVIEW-PREP.md) | 19 topics: concept → implementation → trade-offs → Q&A |
| [`docs/DEMO.md`](docs/DEMO.md) | a 10-minute live demonstration script |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | static hosting, GitHub Pages, SPA fallbacks |
| [`docs/RELEASE-CHECKLIST.md`](docs/RELEASE-CHECKLIST.md) | release-readiness status |
| [`docs/adr/`](docs/adr/) | six architecture decision records |

## Project layout

![LocalFlow architecture — main thread, workers, storage, and the consent-gated network boundary](docs/architecture.svg)

```
src/
  app/        routing, shell, providers
  components/ UI primitives, navigation, feedback
  core/
    ai/         inference client, model registry, summarisation, RAG, meetings, tasks
    documents/  extraction, normalisation, comparison, redaction, validation
    jobs/       the serialised task queue
    storage/    Dexie schema + repositories
  features/   one folder per screen
  lib/        formatting, download, theme, PWA helpers
  stores/     zustand stores (consent, model runtime, preferences, jobs)
  workers/    document + AI workers and their typed protocol
  styles/     design tokens and global CSS
docs/         architecture, security, performance, ADRs, progress
tests/        unit, integration and e2e
public/       manifest, service worker, icons
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the data-flow and the
worker boundaries, and [`docs/DEVELOPMENT-PROGRESS.md`](docs/DEVELOPMENT-PROGRESS.md)
for the build log.

## Honest limitations

- **Local inference is small-model inference.** A 360M-parameter instruct model
  is useful for extractive summaries and copy-editing, but it is not a frontier
  model and will not match a cloud LLM on reasoning or nuance.
- **Pattern-based redaction is not certified anonymisation.** Regex misses names,
  addresses and unusual identifiers. Always read the redacted output before sharing.
- **The 3,200-character chunk slice is a heuristic.** The tokenizer makes the
  final decision, but very unusual documents can still need more reduction passes.
- **Retrieval quality depends on the embedding model.** If the embedding model
  cannot load, chat degrades to lexical scoring and says so in the UI.
- **Browser storage is not encrypted at rest**, and a reload cannot resume a
  running inference job — the queue marks it failed rather than pretending.

## Licence

Application code: see the repository. Model weights are governed by their own
licences (all four catalogue entries are Apache-2.0), downloaded only with
consent.