# Portfolio & Interview Notes

A guide to talking about this project — what it is, the hard parts, the
decisions, and the honest limits. Written so the owner can defend every choice
in an interview or a portfolio review.

## The one-paragraph pitch

LocalFlow AI Studio is a document workspace where the language model runs
entirely in the browser. There is no backend, no account and no API key: PDF and
DOCX parsing happen in a Web Worker, inference runs through Transformers.js on
WebGPU with an automatic WASM fallback, and everything — documents, embeddings,
chat history, summaries — is stored locally in IndexedDB. The only network
traffic is the model weights a user explicitly consents to download. It is a
study in building a real AI product inside the constraints of a static web app.

## The three things that make it non-trivial

1. **It is genuinely local.** The privacy boundary is structural, not a policy
   promise: there is no server that *could* receive your documents. The only
   outbound requests are the app's own assets and deliberately chosen model
   downloads. This is verifiable in the Network tab and documented in
   `docs/SECURITY.md`.

2. **It runs a real model in the browser.** Not a mock, not an API call.
   Transformers.js loads a quantised instruct model (SmolLM2-360M, q4f16) and
   streams tokens, with WebGPU→WASM fallback, cancellation, and tokenizer-based
   token counting. The hard engineering is in the worker boundaries, the chunk
   planner, and making inference feel responsive.

3. **It knows when *not* to use the model.** Comparison is a deterministic
   word-level diff; meeting extraction never invents an owner or deadline;
   redaction is pattern-based with mandatory review. A 360M model is not a
   frontier LLM, so the product uses deterministic logic where that is more
   honest and the model where it genuinely helps.

## Architecture decisions worth defending

See `docs/adr/` for the full records. The headline ones:

- **Browser-only, no backend (ADR-0001).** Makes the privacy promise structural.
  The cost: inference is limited to what a browser can run. Accepted honestly.
- **Workers for parsing and inference (ADR-0002).** Keeps the UI responsive and
  code-splits the heavy libraries so a user who never opens a PDF never
  downloads PDF.js.
- **Hand-written service worker (ADR-0003).** No Workbox dependency; the caching
  policy is ~60 auditable lines and deliberately ignores cross-origin model
  downloads.
- **Deterministic where honesty requires it (ADR-0004).** The diff, the meeting
  parser, and redaction do not hallucinate.
- **Consent gates every download (ADR-0006).** Opening a page never triggers a
  fetch; only an explicit click does, recorded per model and per terms edition.

## Technical talking points

- **Token-aware chunking.** A 3,200-character slice is only a starting guess.
  Once the tokenizer is loaded, every block is measured and split/merged to fit
  `contextTokens − reservedTokens`, with a hard ceiling so a malformed file
  cannot queue hundreds of jobs. Dropped text is reported, not silently lost.
- **Hierarchical summarisation.** Long documents are summarised per chunk, then
  the partials are reduced into the final summary. The UI says when the model
  could not see the whole file.
- **Real RAG.** Chunks are embedded with `all-MiniLM-L6-v2` (384-dim) and
  retrieved by cosine similarity, with citations that preserve page numbers. If
  the embedding model fails to load, retrieval degrades to lexical scoring and
  the UI labels it — it never pretends vector search ran. And retrieval has an
  evidence floor: when the best cosine score is too low to be relevant, chat
  refuses before the model is asked — noise is never dressed up as grounding
  (QA finding D3, see bug stories below).
- **A real job queue.** Serialised (one inference session), persisted in
  IndexedDB, and honest about recovery: a job interrupted by a tab close is
  marked failed, not silently resurrected.
- **Typed worker protocol.** Discriminated unions for every message, a
  request/response bridge with crash recovery. The UI and the workers agree on
  a contract checked by the compiler.

## The honest limitations (say these before an interviewer does)

- Local inference is **small-model** inference. Useful for extractive summaries
  and copy-editing; not a frontier-LLM experience.
- **Redaction is not certified anonymisation.** Regex misses names and unusual
  identifiers; the UI says so.
- **Browser storage is not encrypted at rest.** The guarantee is "not sent to a
  server", not "encrypted on disk".
- **WebGPU needs real hardware.** On a machine without a usable GPU adapter the
  app probes for one and downgrades to WASM rather than failing — but WASM
  inference of a 360M model is measurably slower.
- **The first offline visit is not precached.** The service worker caches the
  shell after the first (online) load.

## Bugs that only real execution caught

These are the story I tell in interviews, because each one is a principle:

1. **The WebGPU adapter bug.** Verification failed in a headless browser with
   `[webgpu] Error: Failed to get GPU adapter`. Root cause: a browser can
   expose `navigator.gpu` while `requestAdapter()` still returns `null`
   (headless, VM, GPU disabled). The app trusted the *presence* of an API
   instead of probing for a *usable adapter*. Fix: probe first, downgrade to
   WASM, and report the backend that actually ran. *Principle: feature
   detection is not capability detection.*

2. **The DOCX worker bug.** Every DOCX import crashed in the browser while
   Node-side fixture tests passed. Root cause: the extraction worker used
   `DOMParser` — which does not exist in dedicated workers. Fix:
   `mammoth.extractRawText`, which also removes HTML parsing of untrusted
   content entirely. *Principle: a test that mocks the environment tests the
   mock; drive the real thing.*

3. **Five accessibility violations** (prohibited `aria-label`, sub-4.5:1
   contrast, label mismatches, nested interactive controls) caught by an
   axe-core gate written after the first implementation. *Principle: an
   automated gate beats an opinionated review.*

4. **Fixture bugs caught by the fixtures' own verifier** — e.g. a trailing
   blank line that produced an empty second PDF page. *Principle: verify your
   test data with the same library that consumes it.*

5. **The null readings that weren't (only) the harness.** The benchmark's
   load-time reads kept returning null. Part of that was my tooling (a locator
   that matched nothing, full-page navigation resetting a deliberately
   non-persisted store) — but chasing it exposed a real gap: `markReady` was
   only called from the consent dialog, so every other load path left
   Diagnostics claiming "None loaded". Fixed in both load paths; load times are
   now measured from the app's own records (cold 124 s incl. download, warm
   init median 7.8 s). *Principle: when instrumentation returns null, suspect
   the instrumentation — then verify the code path before exonerating it.*

6. **The model cited pages it never read.** A manual-QA run asked an
   unanswerable question ("What is the capital of Australia?") and the small
   model answered it correctly *from pretrained knowledge*, emitting citation
   markers at unrelated report pages. The markers were app-generated — but they
   implied grounding that did not exist. Root cause: vector retrieval always
   returns top-K chunks even when every one is noise, and the prompt invited
   the model to answer from them anyway. Two-layer fix: (1) structurally,
   citations are built only from retrieved chunks — never parsed from model
   output — so a model cannot invent a reference that reaches the UI; (2)
   deterministically, an evidence floor (best cosine < 0.15 → refuse *before*
   invoking the model), with the rejected weak evidence stored alongside the
   refusal so the decision is auditable. *Principle: for a small local model
   the honest failure mode is a refusal, not a fluent guess — design the
   pipeline so guessing cannot be dressed up as grounding.*

## Verification infrastructure (part of the deliverable)

The repo ships the tools that produced its claims:

- `scripts/verify-fixtures.mjs` — sample PDF/DOCX parsed by the app's own
  PDF.js/Mammoth builds.
- `scripts/ui-import-check.mjs` — every import format through the real UI,
  including invalid/empty handling.
- `scripts/verify-inference.mjs` — scripted browser inference run: download,
  generation, full network capture, persisted metrics.
- `scripts/hw-benchmark.mjs` — controlled WebGPU vs WASM sessions in visible
  Chrome with dedicated profiles. Backend separation is *enforced* (the WebGPU
  API is removed from the main thread before app scripts run) and *asserted*
  from the app's own persisted records — a benchmark that silently switches
  backends is worthless. Raw data committed in `benchmarks/`.
- `scripts/manual-qa.mjs` — full user-acceptance run across every workflow,
  including the destructive flows, with screenshots and a machine-readable
  report.
- `scripts/probe-webgpu.mjs` + `scripts/license-report.mjs` — hardware probe
  and dependency licence audit.

## Measured results (summary)

Full methodology, conditions and raw data: [`PERFORMANCE.md`](PERFORMANCE.md)
and the committed `benchmarks/*.json`. Machine: Windows 11, Intel Core i5-12400,
Intel UHD 730 (integrated), 16 GB RAM, visible Chrome sessions, dedicated
profiles. Model: SmolLM2-360M-Instruct q4f16 (~278 MB download).

- **WebGPU is real here, not aspirational:** the adapter probe returned
  `intel / gen-12lp`, `requestDevice()` succeeded, and the app's own persisted
  records show `backend: webgpu` on every summarisation run — 5.6–8.9 tok/s,
  ~330–360 generated tokens, 40–69 s per summary. Warm generation median:
  **4.74 tok/s**.
- **WASM fallback works and is ~19× slower:** with the WebGPU API removed from
  the browser (enforced separation, asserted from persisted records), warm
  generation median was **0.245 tok/s**. A 350-token summary therefore takes
  roughly 24 minutes on this machine's WASM path — stated as a derivation from
  measured throughput, not a fake measurement.
- **Extraction is fast and worker-side:** TXT ~50–130 ms, PDF (2 pages)
  ~190–830 ms, DOCX ~0.8–2.4 s, CSV/MD ~25–110 ms, including app-reported
  figures matching driver wall-time.
- **Model load:** cold (including the ~278 MB download) **124 s**; warm
  initialisation from the Cache API — no network — median **7.8 s**. Every
  load recorded `backend=webgpu` in the app's own runtime store.
- **Main thread stays responsive during inference:** frame-delay probes showed
  idle ≈ 13.3 ms vs during-inference ≈ 14.6–15.7 ms mean (run 1). A second
  run's probe was throttled to ~1 Hz by Chromium's background-window rAF
  throttle — reported as a measurement caveat rather than hidden.
- **Offline is real:** with the network cut, the shell reloads from the service
  worker and a generation completes from the Cache API.
- **Security:** `npm audit` clean, full-tree licences permissive, secret scans
  of source and git history clean, zero external network requests on warm runs.

## Compromises, stated

- **Single-threaded WASM over pthreads**: threads need cross-origin isolation
  headers; requiring them would break "deploy anywhere static". Availability
  over peak throughput — a deliberate, documented trade.
- **Deterministic features over model features**: compare, meeting parsing and
  redaction do not use the model where a small model would be unreliable. Less
  impressive to demo; more honest in production.
- **Hand-rolled service worker over Workbox**: ~90 auditable lines instead of
  three dependencies and a generated bundle — because the privacy story is the
  product.
- **No at-rest encryption**: real gap, stated in SECURITY.md, listed as future
  work rather than hand-waved.
- **q4f16 over fp16**: ~273 MB instead of ~550 MB; the quality difference for
  extractive tasks is small and disclosed in the UI.

## Suggested interview walkthrough

1. Start with the privacy boundary (ADR-0001) — it is the clearest statement of
   what the project is *for*.
2. Walk the summarisation data flow (import → worker → chunk planner →
   hierarchical reduce → IndexedDB). It shows depth across parsing, workers,
   tokenisation, and storage.
3. Pick one deterministic feature (the LCS diff or the meeting parser) and
   explain *why* it is not model-driven. It shows judgement, not just skill.
4. Close with the limitations and the adapter-probe bug. It shows honesty and
   that you test real behaviour.

## What I would do next with more time

- Streaming RAG with citation-level highlighting in the answer.
- A WebGPU-specific benchmark harness that runs on real hardware.
- Optional end-to-end encryption for IndexedDB (WebCrypto + a user passphrase).
- Export/import of the whole local workspace for backup.