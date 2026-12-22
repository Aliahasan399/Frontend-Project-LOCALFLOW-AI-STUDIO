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
  the UI labels it — it never pretends vector search ran.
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

## A real bug this process caught

During verification, inference failed in a headless browser with
`[webgpu] Error: Failed to get GPU adapter`. The root cause: a browser can
expose `navigator.gpu` while `requestAdapter()` still returns `null` (headless,
VM, GPU disabled). The app had been trusting the *presence* of the API instead
of probing for a *usable adapter*. The fix (in the AI worker) probes for a real
adapter and downgrades to WASM when none exists. This is the kind of
environment-specific edge case that only shows up when you actually run the
model — which is why the project verifies inference instead of assuming it.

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