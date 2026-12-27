# Architecture

LocalFlow AI Studio is a **static, browser-only** application. There is no
server component: the production build is a bundle of HTML, CSS, JS and Web
Assembly that runs entirely in the browser. This document describes how the
pieces fit together and why the boundaries sit where they do.

![Architecture diagram — main thread, document + AI workers, local storage, and the consent-gated network boundary](architecture.svg)

## The three execution contexts

Everything runs in one of three places, and the boundaries between them are
deliberate:

```
┌─────────────────────────────────────────────────────────────┐
│  Main thread (React UI)                                      │
│  - screens, stores, routing                                  │
│  - never touches PDF.js, Mammoth or Transformers.js directly │
└───────────────┬───────────────────────┬─────────────────────┘
                │ postMessage           │ postMessage
                ▼                       ▼
┌───────────────────────┐   ┌───────────────────────────────┐
│  Document worker      │   │  AI worker                     │
│  - PDF.js 6           │   │  - Transformers.js 4           │
│  - Mammoth (DOCX)     │   │  - WebGPU → WASM               │
│  - PapaParse (CSV)    │   │  - one model at a time         │
│  - normalisation      │   │  - streaming, cancel, tokens   │
└───────────────────────┘   └───────────────────────────────┘
                │                       │
                ▼                       ▼
┌─────────────────────────────────────────────────────────────┐
│  Storage                                                     │
│  - IndexedDB (Dexie): documents, summaries, chats, jobs…     │
│  - Cache API: model weights (managed by the model runtime)   │
│  - localStorage: theme, consent, preferences                 │
└─────────────────────────────────────────────────────────────┘
```

### Why workers

PDF parsing and model inference are long, blocking operations. Running them on
the main thread would freeze the UI. Each lives in its own worker so the
interface stays responsive:

- **`src/workers/document/document.worker.ts`** — extraction. PDF.js, Mammoth
  and PapaParse all run here. The worker returns normalised text **with page
  boundaries preserved**, which is what makes honest page citations possible
  later.
- **`src/workers/ai/ai.worker.ts`** — inference. Exactly one model is loaded at
  a time; loading a second disposes the first (two large ONNX sessions in one
  tab is the fastest way to hit a memory ceiling). It streams tokens, supports
  cancellation, counts tokens with the model's own tokenizer, and produces
  embeddings.

The two workers are talked to through a typed protocol
(`src/workers/workers.protocol.ts`) and a small request/response bridge
(`src/workers/client.ts`) that correlates requests by id, handles timeouts, and
restarts a crashed worker.

## Backend selection

The AI worker tries **WebGPU first** when the device exposes it, and falls back
to **WASM** if WebGPU initialisation throws. The fallback is reported to the UI
rather than hidden — the app never claims a WebGPU run that actually happened on
WASM. Initial backend choice lives in `src/core/ai/capabilities.ts` and honours
`navigator.gpu`, secure context, SIMD and device hints.

## Data flow: summarisation (the canonical path)

1. A file is imported. The **document worker** extracts text and page markers.
2. The result is validated (`core/documents/validate.ts`) and normalised
   (`core/documents/normalize.ts`), then stored in IndexedDB.
3. The **chunk planner** (`core/ai/summarization/chunk-planner.ts`) treats a
   3,200-character slice as a *starting guess* only. Once the model is loaded it
   measures every block with the real tokenizer and splits or merges until each
   chunk fits `contextTokens − reservedTokens`. A hard ceiling (40 chunks) stops
   a malformed file from queueing hundreds of jobs; anything dropped is reported.
4. Each chunk is summarised, then the partials are **hierarchically reduced**
   into the final summary (`core/ai/summarization/pipeline.ts`).
5. The summary, its style, backend, duration, tokens-per-second and source
   references are written to IndexedDB.

## Data flow: chat / RAG

1. Document chunks are embedded with `all-MiniLM-L6-v2` (384-dim, q8) and stored
   per document, hashed so a re-import invalidates stale vectors.
2. A question is embedded and matched by **cosine similarity**; the top passages
   are packed into the model context with explicit `[n]` labelling.
3. If the embedding model cannot load, retrieval **degrades to lexical scoring**
   and the UI says so — it never pretends vector search ran.
4. The system prompt forbids inventing page numbers or quotations and requires
   the exact "not enough information" reply when the evidence is absent.

## Storage

`src/core/storage/database.ts` defines the Dexie schema explicitly across two
versions so an upgrade is a deliberate decision. Repositories
(`core/storage/repositories/*`) are the only code that touches tables, and they
validate untrusted shapes with Zod at the boundary.

| Store | Contents |
| --- | --- |
| `documents` | extracted text, pages, metadata, fingerprint (dedupe) |
| `summaries` | every summary run with its metrics and sources |
| `templates` | built-in + user prompt templates |
| `conversations` | chat history with citations |
| `meetings` | extracted meeting structure |
| `ragIndexes` | per-document chunk vectors |
| `drafts` | writing-studio history |
| `jobs` | the task queue |

## The task queue

`src/core/jobs/queue.ts` is a real serialised queue. Inference has a single
session, so jobs run **one at a time**. Every state change is persisted, so
navigation does not lose history. A job that was mid-flight when the tab closed
is marked **failed** on startup (`recover()`) rather than silently resurrected —
the app does not pretend to resume work it cannot.

## Determinism where honesty requires it

Several features are deliberately **not** model-driven:

- **Comparison** is a deterministic word-level LCS diff
  (`core/documents/comparison.ts`); the model may explain changes but never
  replaces them. Inputs are capped (4M cells) with a prefix/suffix trim so a
  huge pair degrades to a wholesale replacement instead of lying about matches.
- **Meeting extraction** uses a strict line format and a defensive parser.
  Owners and deadlines stay `null` when the notes did not state them. A
  deterministic heuristic is used when inference is unavailable.
- **Redaction** is pattern-based with mandatory review-before-apply, and the UI
  states plainly that it is not certified anonymisation.

## Frontend structure

- `src/app` — routing (`App.tsx`), the shell (`AppShell.tsx`), theme providers.
- `src/components` — UI primitives (`ui/`), navigation, feedback (toasts,
  skeletons, empty states, error boundaries).
- `src/features` — one folder per screen; screens are lazy-loaded so heavy code
  (PDF parsing, the AI runtime) is not in the first paint.
- `src/stores` — Zustand stores: consent, model runtime, preferences, jobs.
- `src/lib` — formatting, download, theme, PWA helpers.

Routing is code-split per screen (`React.lazy`), and the build emits manual
chunks for the AI runtime, PDF parser and DOCX parser so a user who never opens
a PDF does not download PDF.js.

## Offline / PWA

`public/sw.js` is a hand-written service worker (no Workbox dependency, so the
caching policy is fully auditable). It caches the app shell for offline use and
**deliberately ignores cross-origin model downloads**, which are managed by the
model runtime's own Cache API usage. See `docs/SECURITY.md` for the network
boundary this implies.

## Testing strategy

- **Unit (Vitest):** all deterministic logic — chunk planning, prompts, model
  registry integrity, normalisation, validation, consent, diffing, redaction,
  meeting extraction, RAG scoring, and the job queue (against `fake-indexeddb`).
- **E2E (Playwright):** every route renders a real screen and no placeholder
  remains; navigation and the command palette work.
- **Inference verification:** a scripted run against the real app measures
  actual tokens-per-second and the network boundary. Results live in
  `docs/PERFORMANCE.md`.