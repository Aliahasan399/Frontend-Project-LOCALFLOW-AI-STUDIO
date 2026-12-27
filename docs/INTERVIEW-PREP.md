# Interview Preparation — LocalFlow AI Studio

A topic-by-topic case study. For each subject: **the concept**, **how LocalFlow
uses it**, **why this implementation**, **alternatives**, **trade-offs**,
**likely interview questions**, and **answers you can actually say out loud**.

Everything here is grounded in the real source code — nothing is invented. Where
a topic is something the project deliberately does *not* do (OPFS, for example),
that is stated plainly, because "I chose not to, because…" is a stronger answer
than a vague claim.

Suggested use: read the topic once, then practise the Q&A aloud. The answers are
written in first person, present tense, the way you would say them in a room.

---

## 1. React architecture

**Concept.** React builds UI from components — functions that return markup from
props and state. A well-structured app separates routing, layout, feature
screens, shared UI primitives, and domain logic, so each piece can change (and
be tested) independently.

**How LocalFlow uses it.** `src/app/App.tsx` owns routing (react-router). Every
screen is a lazy-loaded route (`React.lazy` + `Suspense`) inside a route-level
error boundary, mounted in a persistent `AppShell` (sidebar, header, command
palette). Features live in `src/features/<name>/` — one folder per screen, each
with its page component and any feature-specific hooks (for example
`use-summary-runner.ts` in the documents feature). Shared primitives live in
`src/components/ui`, and *all* domain logic lives in `src/core`, which never
imports React. Workers are bridged through typed clients in `src/core/ai` and
`src/core/documents`.

**Why this choice.** Route-level code splitting keeps PDF.js and the AI runtime
out of the first paint: a user who only opens Settings never downloads them.
The feature-folder layout makes the map "screen → logic" obvious. Keeping `core`
React-free means the same logic is unit-testable in plain Node (the queue and
retrieval tests never mount a component).

**Alternatives.** One giant bundle with everything eager; state-management-heavy
 architectures (Redux); a meta-framework (Next.js) with SSR.

**Trade-offs.** Lazy routes show a skeleton on first navigation (accepted —
it is milliseconds on localhost and the payoff is first-paint size). Feature
folders can duplicate small helpers if discipline slips; the shared `components`
and `lib` folders are the guard against that. SSR was rejected outright: the app
is browser-only by design (ADR-0001) — there is no server to render on.

**Interview questions & answers.**

- *Q: How is this app's code organised, and why?*
  A: "Routing and shell in `app`, one folder per screen in `features`, shared UI
  primitives in `components`, and all domain logic in `core` — which never
  imports React, so it's testable without a DOM. Screens are lazy-loaded routes,
  which keeps the heavy libraries out of the first paint."

- *Q: Why an error boundary per route?*
  A: "A render crash in one screen shouldn't take down the shell. Each route is
  wrapped in a boundary that shows a recoverable error card with a reset, and
  logs to console only — there is no telemetry by design."

- *Q: Where does business logic live?*
  A: "In `src/core`, as plain TypeScript modules. React components orchestrate;
  they don't compute. The summarisation pipeline, RAG retrieval, diffing, and
  the job queue are all core modules with direct unit tests."

---

## 2. TypeScript decisions

**Concept.** TypeScript adds static types checked at compile time. "Strict"
enables the full set of checks: no implicit `any`, strict null checks, and so on.

**How LocalFlow uses it.** `strict: true` across the project, plus ESLint rules
that ban `any` (`@typescript-eslint/no-explicit-any: error`) and enforce type
imports. The worker protocol is a discriminated union (`workers.protocol.ts`) —
every message has a literal `type`, so `switch` statements narrow exhaustively
and a missing case is a compile error, not a runtime surprise. Zod validates
untrusted shapes (documents read back from IndexedDB, imported file metadata) at
the boundary. Model descriptors carry literal types (`dtype: 'q4f16' | 'q8' |
'fp16'`).

**Why this choice.** The riskiest code in the app is message-passing between
threads and data crossing the IndexedDB boundary. Both are exactly where
 TypeScript's exhaustive narrowing and runtime validation pay for themselves.

**Alternatives.** JavaScript with JSDoc; `any`-permissive tsconfig; runtime-only
validation without types.

**Trade-offs.** Strict mode costs compile time and occasional friction (the
worker code needs a couple of `as unknown as` casts at the transformers.js
boundary where library types are loose). Those are concentrated and commented —
not sprinkled everywhere.

**Interview questions & answers.**

- *Q: Why strict TypeScript for a browser app?*
  A: "Because the hardest bugs live at two boundaries: the worker message
  protocol and IndexedDB data. The protocol is a discriminated union so the
  compiler proves every message kind is handled, and stored data is Zod-validated
  on the way out. Strict mode plus a no-`any` lint rule is what makes those
  guarantees real."

- *Q: How do you handle untyped third-party libraries?*
  A: "Transformers.js types are partial at the edges. I isolate the casts to the
  worker's pipeline creation, comment why, and keep everything downstream typed
  through my own protocol — the untyped surface never leaks into the app."

---

## 3. State management

**Concept.** UI state (what a component shows) vs application state (what the
app knows). React handles the first; a store handles the second when multiple
screens need it.

**How LocalFlow uses it.** Four small Zustand stores in `src/stores`:
`consent` (persisted to localStorage per model + terms version),
`model-runtime` (the single model session: status, backend, progress, load
duration, cache stats), `preferences` (theme, sidebar, detail panels), and
`jobs` (queue mirror). Everything else — documents, summaries, chat history,
templates — is *server-state-like*: it lives in IndexedDB and screens read it
through repository functions. Zustand was chosen for its tiny API: no providers,
no boilerplate, selector-based subscriptions (`usePreferences((s) =>
s.sidebarCollapsed)`) so components re-render only on the slice they use.

**Why this choice.** The app has a clear split: durable user data (IndexedDB)
versus ephemeral runtime state (stores). Fighting that split with one big store
is how apps become unreadable.

**Alternatives.** Redux Toolkit; React Context for everything; Jotai/Recoil
atoms.

**Trade-offs.** Context-only state would re-render too much and can't persist
consent cleanly. Atoms would be fine but Zustand's store-with-selectors matched
the "one runtime session" shape best. The cost of the split: screens sometimes
read a store *and* IndexedDB for one view — deliberate, because the two have
different lifetimes.

**Interview questions & answers.**

- *Q: How do you decide what goes in a store vs a database?*
  A: "If it must survive a reload and belongs to the user, it's IndexedDB. If
  it describes the current session — which model is loaded, download progress,
  UI preferences — it's a store. Consent is the interesting hybrid: session
  state that must persist, so it's a persisted store."

- *Q: Why Zustand over Redux?*
  A: "The state is small and slice-shaped. Zustand gives selector subscriptions
  with no provider tree and no actions/reducers boilerplate. Redux would add
  ceremony without adding safety here."

---

## 4. Web Workers and worker communication

**Concept.** Workers run scripts off the main thread and communicate by
message passing (structured clone). They can't share DOM or memory with the
page.

**How LocalFlow uses it.** Two workers. `document.worker.ts` runs PDF.js,
Mammoth and PapaParse and returns normalised text *with page boundaries*.
`ai.worker.ts` runs Transformers.js, holds exactly one model at a time, streams
tokens, counts tokens with the model's own tokenizer, and produces embeddings.
Communication goes through `workers.protocol.ts` — discriminated unions for
every request/response — and a `WorkerBridge` (`workers/client.ts`) that
correlates responses by request id, enforces terminal message types, and
restarts a crashed worker.

**Why this choice.** Parsing a 50-page PDF or loading a 273 MB model on the
main thread freezes the UI for seconds to minutes. Workers keep the interface
alive. One-model-at-a-time is a memory decision: two large ONNX sessions in one
tab is the fastest path to an OOM kill.

**Alternatives.** Main-thread execution with progress spinners (rejected — UX);
SharedWorker (overkill — one tab, one session); Comlink (nice ergonomics, but
the typed hand-rolled bridge is ~150 lines and gives crash recovery + terminal
message enforcement I wanted).

**Trade-offs.** Structured-clone serialisation has a cost for large payloads
(document text crosses the bridge once per import — fine). Message-passing makes
"cancel" asynchronous (the AI worker treats cancellation as a cooperative flag
checked inside the streaming callback). And a closed tab kills the worker — the
job queue marks interrupted jobs failed instead of pretending to resume.

**Interview questions & answers.**

- *Q: Why workers instead of the main thread?*
  A: "Because parsing and inference are long, blocking, CPU/GPU-bound work. On
  the main thread they'd freeze the page for seconds to minutes. In workers,
  streaming tokens can update the UI as they arrive and cancel actually works."

- *Q: How do you version or secure the worker protocol?*
  A: "There's no network surface — the protocol is intra-tab. What I did instead
  is make it a closed set: discriminated unions with literal types, so adding a
  message without handling it is a compile error. The bridge enforces terminal
  response types and restarts the worker if it dies mid-request."

- *Q: What happens when a worker crashes?*
  A: "The bridge detects the lost worker, restarts it, and rejects in-flight
  requests with a typed error the UI can show. The queue layer separately marks
  any job that was running as failed on app start, because a reload cannot
  resurrect a live inference session."

---

## 5. Browser rendering and main-thread blocking

**Concept.** The browser renders on the main thread: JavaScript, style, layout,
paint. Long tasks delay frames; users feel it as jank. Input latency matters as
much as frame rate.

**How LocalFlow uses it.** The heavy work is in workers (see topic 4), so the
main thread only handles React rendering and IndexedDB reads. The benchmark
harness measures this directly: a `requestAnimationFrame` probe records frame
delays while idle and *during inference* — if the main thread were blocked by
model work, frame delays would spike. The writing studio also throttles token
re-renders: streamed tokens are batched until ~24 characters have accumulated
before triggering a React update, instead of re-rendering per token.

**Why this choice.** Per-token re-renders at 20+ tokens/second would waste
frames on sub-perceptual text changes. Batching at ~24 characters is
"perceptually instant" but a fraction of the renders.

**Alternatives.** Rendering every token (smoother-looking streaming, worse
performance); virtualised lists for long outputs (not needed — summaries are
short; the document list is paginated by content, not windowed).

**Trade-offs.** The rAF probe assumes the window is visible (browsers throttle
rAF in background tabs) — noted as a measurement caveat in the benchmark docs.

**Interview questions & answers.**

- *Q: How do you keep the UI responsive during inference?*
  A: "Inference never runs on the main thread — it's in a worker streaming
  tokens back. On the main thread I batch token updates until roughly 24
  characters have arrived, so React isn't re-rendering 20 times a second. And I
  actually measure it: the benchmark records rAF frame delays idle versus during
  generation."

- *Q: What is a long task and how do you avoid it?*
  A: "Any main-thread task over ~50 ms delays input and frames. The candidates
  here were PDF parsing and model loading; both are in workers. IndexedDB reads
  are async by design. The remaining main-thread work is React rendering, which
  the token batching keeps small."

---

## 6. WebGPU

**Concept.** WebGPU is the browser's modern GPU API: it exposes adapters
(hardware), devices, and shader-driven compute. Chromium implements it over
D3D11/Metal/Vulkan depending on the platform.

**How LocalFlow uses it.** The AI worker requests the `webgpu` device from
Transformers.js when the app believes a real adapter exists. Crucially, the app
does not trust `'gpu' in navigator`: it calls
`navigator.gpu.requestAdapter()` and only uses WebGPU when an adapter actually
comes back. If initialisation fails at any point, the same model is retried on
WASM and the *actual* backend is reported to the UI. On the verification machine
(Intel UHD 730, Chrome), the probe returned vendor `intel`, architecture
`gen-12lp`, and `requestDevice()` succeeded — and inference ran with the
persisted record showing `backend: webgpu`.

**Why this choice.** WebGPU is the only path to GPU acceleration in a browser
without plugins. Probing before committing came from a real bug: headless
Chromium exposes `navigator.gpu` while `requestAdapter()` returns null, and the
first verification run died on `[webgpu] Failed to get GPU adapter`. The fix —
probe, downgrade, report truthfully — is in `ai.worker.ts`.

**Alternatives.** WASM-only (slower, universal); WebGL backends (older, more
ceremony); WebNN (early, uneven support); server inference (violates the privacy
model entirely).

**Trade-offs.** WebGPU support is still uneven across browsers and devices;
driver bugs exist; and a browser can *expose* the API without being *able* to
use it. That is exactly why the backend is probed, downgraded, and recorded per
run rather than assumed.

**Interview questions & answers.**

- *Q: How do you decide between WebGPU and WASM?*
  A: "I never decide from feature detection alone. The worker requests a real
  adapter; if there isn't one, it runs WASM. If WebGPU initialises and then
  fails, it retries on WASM and reports which backend actually ran. The record
  you see in the UI is the truth, not the intention."

- *Q: What bug did real-hardware testing catch?*
  A: "Headless browsers expose navigator.gpu but requestAdapter() returns null.
  My first verification run failed with 'Failed to get GPU adapter'. The fix was
  to probe the adapter before committing and downgrade to WASM — and the failure
  is exactly why I run real inference instead of trusting feature detection."

- *Q: Is WebGPU always faster?*
  A: "Not necessarily. For small models or when the GPU is contended, WASM can
  compete. That's why the benchmark reports both backends with identical inputs
  instead of assuming."

---

## 7. WebAssembly (WASM)

**Concept.** WASM is a portable binary instruction format browsers run near
native speed. In this app it hosts the ONNX Runtime CPU backend.

**How LocalFlow uses it.** When no usable WebGPU adapter exists, the AI worker
runs the same q4f16 ONNX model through onnxruntime-web's WASM backend
(`ort-wasm-simd-threaded.asyncify`, single-threaded-compatible build). The app
checks WASM + SIMD availability up front in `capabilities.ts`. Measured on the
verification machine: real inference at roughly a quarter to a third of a token
per second in a resource-limited headless container — slow, but honest and
functional.

**Why this choice.** WASM is the universal fallback: every modern browser has
it, it needs no GPU, and it keeps the "works everywhere" promise of a
browser-only app.

**Alternatives.** asm.js (obsolete); WASM with pthreads (needs cross-origin
isolation headers — COOP/COEP — which a static host may not set, and which
would complicate deployment for marginal gain here); JS-only inference
(too slow for a 360M model).

**Trade-offs.** Single-threaded WASM leaves cores unused; the asyncify build
trades some performance for compatibility. I accepted that in exchange for
running on any static host without special headers. The honest cost: WASM
generation of this model class is minutes for a paragraph, not seconds.

**Interview questions & answers.**

- *Q: Why not multithreaded WASM?*
  A: "Threads need SharedArrayBuffer, which needs cross-origin isolation
  headers. My deployment target is 'any static host', and I refused to make the
  app require COOP/COEP to work. Single-threaded asyncify WASM runs anywhere.
  That's a deliberate availability-over-peak-throughput trade."

- *Q: What does SIMD buy you here?*
  A: "Vectorised ops in the ONNX Runtime CPU backend. The app detects SIMD
  support and surfaces it in diagnostics; without SIMD the fallback model would
  be even slower."

---

## 8. Transformers.js and ONNX Runtime

**Concept.** Transformers.js is the browser/Node port of Hugging Face
Transformers built on ONNX Runtime Web. ONNX is an open model format; ONNX
Runtime executes the graph with pluggable backends (webgpu, wasm, cpu).

**How LocalFlow uses it.** The AI worker creates a
`pipeline('text-generation', modelId, { device, dtype: 'q4f16',
progress_callback })`. The progress callback streams download/init progress to
the UI. Generation uses a `TextStreamer` whose callback doubles as the
cancellation channel: when a cancel is requested, the callback throws, which is
the only way to stop a streamer loop. Embeddings use
`pipeline('feature-extraction', …, { pooling: 'mean', normalize: true })` —
normalised vectors make cosine similarity a dot product.

**Why this choice.** It is the only mature way to run real transformer models
in a browser without a server. The model files, tokenizer and weights all come
from the Hugging Face hub with the Cache API handling caching.

**Alternatives.** llama.cpp compiled to WASM (faster for some models, but
integration and licensing complexity, and smaller model choice); raw ONNX
Runtime Web + hand-written tokenisation (more control, far more work); TensorFlow.js
(stalled ecosystem momentum for LLMs).

**Trade-offs.** Transformers.js pins a specific onnxruntime-web dev build;
errors surface as library strings, so the worker classifies them into typed
failure codes (`download-failed`, `webgpu-unavailable`, `context-overflow`,
…) and shows users actionable messages instead of stack traces.

**Interview questions & answers.**

- *Q: How does streaming generation work?*
  A: "The pipeline gets a TextStreamer. Its callback fires per generated token;
  I forward each token to the UI over the worker bridge and also use the
  callback as my cancellation point — throwing from it is the documented way to
  abort a stream. Throughput is computed from the token count and elapsed time
  the worker measures itself."

- *Q: How do you handle model download failures?*
  A: "The progress callback gives me file-level progress; the error classifier
  maps fetch failures to a 'download failed' code with a retryable, human
  message. The UI never shows a raw library error, and no document data is ever
  involved in the download path."

---

## 9. Model quantization

**Concept.** Quantization stores weights at lower precision (e.g. 4-bit) to cut
memory and bandwidth, at some quality cost. q4f16 = 4-bit weights with fp16
block scales; q8 = 8-bit.

**How LocalFlow uses it.** The default generation model is SmolLM2-360M-Instruct
at **q4f16** (~273 MB ONNX); the embeddings model is all-MiniLM-L6-v2 at **q8**
(~23 MB). The registry (`models.ts`) records dtype, measured ONNX byte size and
licence per model — every number verified against the model card, unknowns left
null rather than guessed.

**Why this choice.** A browser tab shares memory with everything else. q4f16
keeps a usable instruct model inside a few hundred megabytes; q8 embeddings are
small enough that vector search is cheap. These are the defaults the master
specification pinned, and the registry enforces them.

**Alternatives.** fp16 (double the download, marginal quality gain for this
class); GGUF via llama.cpp (see topic 8); int8-only kernels (uneven support).

**Trade-offs.** 4-bit can lose nuance on reasoning-heavy tasks — stated plainly
in the UI ("a compact local model can miss nuance"). Quantization also ties you
to runtime support: q4f16 kernels exist for both webgpu and wasm backends in the
pinned ONNX build, which is why the dtype is fixed per model rather than
user-selected.

**Interview questions & answers.**

- *Q: Why q4f16 and not fp16?*
  A: "Download size and memory. The q4f16 file is about 273 MB versus roughly
  twice that for fp16, and in a browser tab memory is shared with everything
  else. For extractive summaries and copy edits the quality difference is small;
  I state that limitation in the UI instead of pretending it away."

- *Q: What does the registry enforce?*
  A: "That every model entry has a verified licence, dtype and measured size —
  and that unknowns stay null. A unit test asserts the default model is the
  specified repo and quantization, so nobody can silently swap it."

---

## 10. Token-aware chunking

**Concept.** Models have a context window measured in tokens, not characters.
Characters and tokens diverge badly on code, tables, numbers and non-Latin
scripts. Chunking splits a document into pieces that fit the window with room
for the instruction and output.

**How LocalFlow uses it.** `chunk-planner.ts` starts from a 3,200-character
slice as a *guess*, then — once the model is loaded — measures every paragraph
block with the model's real tokenizer and splits or merges until each chunk fits
`contextTokens − reservedTokens`. Oversized blocks split on sentence, then word,
boundaries. Paragraph blocks keep absolute offsets and page numbers, so every
chunk knows which pages it came from. A hard ceiling (40 chunks) stops a
malformed file queueing hundreds of jobs, and anything that cannot fit is
reported as `droppedCharacters` — never silently truncated.

**Why this choice.** Character-based chunking silently overflows on token-dense
text; measuring with the real tokenizer is the only honest way to guarantee fit.
Keeping page provenance in the chunk is what makes citations trustworthy later.

**Alternatives.** Fixed-character windows (the naive default); semantic/chunk-
by-embedding segmentation (better cohesion, but needs embeddings before
summarising — couples two expensive stages); sliding-window overlap (more
context per chunk, more compute).

**Trade-offs.** One extra measure round-trip per block (batched, once per
document). The 40-chunk ceiling means very long documents get a reported,
visible truncation rather than an unbounded pipeline.

**Interview questions & answers.**

- *Q: Why 3,200 characters if it's "only a guess"?*
  A: "It scopes the work before the tokenizer exists — the planner needs a
  starting granularity. The final decision is always the measured token count
  against the real budget; the guess only decides where to start splitting."

- *Q: What happens to text that doesn't fit?*
  A: "It's counted and reported. The chunk plan carries droppedCharacters and a
  truncated flag, and the UI says the summary did not see the whole document.
  Silent truncation is the failure mode I was designing against."

---

## 11. Hierarchical summarisation

**Concept.** When a document exceeds the context window, summarise it in
passes: compress each chunk, then compress the partial summaries until one
final summary remains (map-reduce).

**How LocalFlow uses it.** `summarization/pipeline.ts` runs the chunk plan from
topic 10, summarises each chunk with the selected style, then reduces the
partials — re-framing the prompt on later passes ("increasingly condensed") so
the model knows it is merging summaries, not reading raw text. Ten styles share
one instruction table with reserved-token budgets; `cleanSummary` post-processes
the output (strips markdown fences, triple-quoted wrappers, sycophantic
openers, trailing "I hope this helps"). Every run persists style, backend,
duration, tokens/second, chunk count and source references.

**Why this choice.** A single-pass "summarise this 40-page PDF" is impossible
within the window; naive truncation loses the end of the document. Map-reduce
is the standard honest compromise, and the UI states when the model did not see
everything.

**Alternatives.** Refine-style sequential summarisation (better continuity,
slower and error-prone across many chunks); extracting only the first N
characters (dishonest); waiting for bigger-context models (not available in
browser-class memory).

**Trade-offs.** Reduction passes can repeat or drop details between chunks;
mitigated by style-specific instructions and by showing chunk count + coverage
in the UI. Compute is O(chunks + passes) generations — the job queue serialises
them so the tab stays usable.

**Interview questions & answers.**

- *Q: Walk me through summarising a 30-page report.*
  A: "Import runs in the document worker with page boundaries intact. The
  planner measures chunks against the real tokenizer budget. Each chunk is
  summarised, then partials are reduced pass by pass with a re-framed prompt.
  The saved record carries the backend, timing, chunk count and sources, and the
  UI shows a compact-model caveat."

- *Q: Why clean the model's output?*
  A: "Small instruct models wrap answers in code fences or open with 'Sure,
  here's…'. A deterministic post-processor removes those patterns so the saved
  artefact is clean — deterministic where deterministic is more honest."

---

## 12. Embeddings and vector similarity

**Concept.** An embedding model maps text to a fixed-length vector; semantically
similar texts land close together. Cosine similarity measures angular distance
between vectors; for L2-normalised vectors it equals the dot product.

**How LocalFlow uses it.** `rag/retrieval.ts` embeds document chunks with
all-MiniLM-L6-v2 (384 dimensions, q8) using `pooling: 'mean', normalize: true`.
Vectors are cached per document in IndexedDB behind an FNV-1a text hash, so a
re-import invalidates stale vectors automatically. Query and chunks are compared
by dot product; the top-k passages are packed into the prompt. If embeddings
fail at query time, retrieval degrades to term-frequency lexical scoring and the
UI labels the mode (`vector` vs `lexical`) — it never pretends.

**Why this choice.** A 23 MB embedding model is cheap enough for every browser,
and mean-pooled normalised embeddings make retrieval a one-line dot product —
no vector database, no server.

**Alternatives.** SQLite-vss or a WASM vector DB (overkill for per-document
indexes of tens of chunks); BM25-only (good lexical, poor semantic); remote
embedding APIs (violates the privacy model).

**Trade-offs.** Brute-force cosine over a few hundred 384-dim vectors is
microseconds — no ANN index needed, and no index to keep in sync. The lexical
fallback is weaker; that is why it is labelled, not hidden.

**Interview questions & answers.**

- *Q: How do you keep vectors from going stale?*
  A: "Each index record stores a hash of the source text. On read, a hash
  mismatch means re-embedding. The document is the source of truth; the index
  is a cache."

- *Q: Why cosine similarity?*
  A: "The vectors are mean-pooled and L2-normalised at embedding time, so
  cosine reduces to a dot product — the cheapest possible similarity, and the
  one the model was trained with."

---

## 13. Retrieval-augmented generation (RAG)

**Concept.** RAG grounds a model's answer in retrieved evidence: fetch relevant
passages, put them in the prompt, require citations, and refuse when the
evidence is absent.

**How LocalFlow uses it.** Document chat retrieves top-k passages (topic 12),
then `buildRagMessages` labels each passage `[n] document (page X–Y)` and gives
the model a contract: cite `[n]` after claims, reply with the exact sentence
"The documents do not contain enough information to answer that." when evidence
is missing, and never invent page numbers or quotations. Citations are stored
with each chat message (index, document, page range, score) and rendered in the
UI; the retrieval mode is shown per answer.

**Why this choice.** Grounding + explicit refusal is what turns a chat box into
a document tool. The "exact refusal sentence" trick makes the no-evidence case
testable and honest.

**Alternatives.** Fine-tuning on the corpus (impossible per-user, locally);
long-context stuffing (a 300-page report still won't fit, and "lost in the
middle" degrades quality); keyword search only (no semantic recall).

**Trade-offs.** Retrieval quality bounds answer quality — garbage passages,
garbage answers, which is why the lexical fallback is labelled. Page numbers
come from the extraction pipeline, so citations are only as honest as
extraction; both preserve and surface page boundaries.

**Interview questions & answers.**

- *Q: How does the chat cite sources?*
  A: "Every passage sent to the model is numbered with its document and page
  range. The system prompt requires inline [n] citations and forbids inventing
  references. The UI renders the stored citation records — index, document,
  pages, score — beneath the answer."

- *Q: What happens when the answer isn't in the documents?*
  A: "The prompt mandates an exact refusal sentence, so the behaviour is
  deterministic and testable rather than 'the model will probably say it
  doesn't know'."

---

## 14. IndexedDB, OPFS and browser storage limits

**Concept.** IndexedDB is the browser's transactional NoSQL store — structured
records, indexes, async. OPFS is a filesystem-like API for large binaries.
localStorage is tiny (~5 MB) and synchronous. Browsers may evict storage under
pressure; persistence requests mitigate but never guarantee.

**How LocalFlow uses it.** Three storage tiers, each for what it is good at:
**IndexedDB (Dexie)** holds every user record — documents, summaries, chats,
meetings, templates, drafts, RAG indexes, jobs — behind repositories that Zod-
validate reads. The schema is versioned explicitly (v1: documents+summaries;
v2: six more stores) so upgrades are deliberate. **Cache API** holds model
weights, managed by the runtime. **localStorage** holds only tiny primitives:
theme, preferences, consent. OPFS is deliberately *not* used.

**Why not OPFS?** The only large binaries are model files, and Transformers.js
already manages them through the Cache API with its own cache-key lifecycle.
Wrapping OPFS by hand would duplicate that machinery for no gain. Structured
records don't want a filesystem anyway.

**Why this choice.** IndexedDB gives transactions, indexes and async reads for
the data shape the app actually has; the versioned schema makes migrations a
reviewable decision instead of a surprise.

**Alternatives.** OPFS + manual blob handling; localStorage for everything
(size + sync-blocking); SQL.js/WASM SQLite (portable file, but extra machinery
and worse browser integration for cache-style data).

**Trade-offs.** Not encrypted at rest — stated plainly in SECURITY.md. Storage
estimates (`navigator.storage.estimate`) are surfaced in the UI, and the app
handles eviction gracefully (cache-status reads report `partial`/`empty`).

**Interview questions & answers.**

- *Q: Why IndexedDB over a WASM SQLite?*
  A: "My data is small structured records, not relational queries. Dexie gives
  me typed tables, indexes and transactions with near-zero ceremony, and a
  versioned schema makes migrations explicit. SQLite would add a WASM payload
  and a file I'd have to manage persistence for."

- *Q: Where would OPFS fit?*
  A: "For large binary artefacts I own — say, exporting a workspace archive.
  For models I deliberately don't, because the runtime's Cache API already owns
  that lifecycle. 'Not using a technology' should be a decision with a reason."

- *Q: What about storage eviction?*
  A: "Browsers can evict. The model manager reads real cache status
  (complete/partial/empty) and offers re-download or purge; user records live in
  IndexedDB, which is far stickier than cache, and the UI never assumes a cached
  file is still there."

---

## 15. PWA and service workers

**Concept.** A service worker is a scriptable network proxy with its own
lifecycle (install → activate), able to cache responses and serve them offline.
A manifest makes the app installable.

**How LocalFlow uses it.** `public/sw.js` is hand-written (~90 lines, no
Workbox): navigations are network-first with a cached-shell fallback; static
assets are stale-while-revalidate (hashed filenames are immutable, so cached
copies are safe); **cross-origin requests are ignored entirely**, so model
downloads pass through untouched to the runtime's Cache API. The manifest
declares name, icons (SVG, maskable included), theme colours and standalone
display. An "Offline · cached shell active" badge reflects real
`navigator.onLine` state.

**Why this choice.** For a privacy-first app, the caching policy must be
auditable in one file. Workbox would add three dependencies and generated code
to do what 90 readable lines already do. Network-first navigations mean deploys
are picked up when online.

**Alternatives.** Workbox/vite-plugin-pwa (robust precaching, heavier, less
transparent); no offline support; AppCache (dead).

**Trade-offs.** No precache manifest means the very first offline visit isn't
supported — acceptable, since the first visit is online by necessity. Update
handling is manual (versioned cache names), fine for a static app.

**Interview questions & answers.**

- *Q: Why hand-roll the service worker?*
  A: "Auditability. This app's whole promise is 'nothing leaves your device',
  and one of my dependencies' generated bundle would undermine that story. The
  worker is 90 lines: cache the shell, revalidate assets, and explicitly ignore
  cross-origin traffic so model downloads stay with the runtime's cache."

- *Q: How does offline inference work?*
  A: "Model weights live in the Cache API, which is local storage — the network
  state is irrelevant on a warm cache. The benchmark verifies it: network cut,
  reload the shell from the service worker, run a generation offline, assert the
  output."

---

## 16. Privacy and network boundaries

**Concept.** A privacy architecture is a set of enforced, verifiable limits —
not a policy page.

**How LocalFlow uses it.** The boundary is structural: there is no backend. The
only outbound request classes are (1) static assets on first visit and (2) model
weights after an explicit per-model, per-terms-version consent click
(`ModelConsentDialog` is the only code path that starts a download). Consent is
revocable and the cache purgeable. Document text, prompts, embeddings and
outputs never leave IndexedDB/Cache API/localStorage. The Diagnostics screen
logs outbound request classes; the benchmark's network capture confirmed only
`huggingface.co` + CDNs during download and **zero** external requests on warm
runs. SECURITY.md states what is *not* claimed (no at-rest encryption,
compromised-device caveat).

**Why this choice.** "No server" makes the promise unfalsifiable by
implementation — there is nowhere for data to go. Every weaker design needs a
trust story; this one needs a network tab.

**Alternatives.** Localhost server (breaks static hosting, adds a process);
encrypted-at-rest via user passphrase (good future work, real UX cost);
anonymous telemetry (incompatible with the promise).

**Trade-offs.** No sync, no accounts, no server-side anything — accepted
features of the design, listed as limitations rather than hidden.

**Interview questions & answers.**

- *Q: Prove your privacy claim.*
  A: "Three ways. Structurally: there is no backend to receive data.
  Empirically: the benchmark records every network request — download runs hit
  only the model hosts, warm runs hit none. Verifiably: the consent dialog is
  the only code path that can start a download, and Diagnostics lists the
  allowed request classes."

- *Q: What can't you protect against?*
  A: "A compromised device or browser extension with same-origin access, and
  the lack of at-rest encryption. I say that in SECURITY.md — a privacy doc
  that lists only strengths is marketing, not engineering."

---

## 17. Testing strategy

**Concept.** Tests should mirror the risk profile: deterministic logic gets
fast unit tests, browser behaviour gets E2E, and anything performance- or
network-related gets measured, not assumed.

**How LocalFlow uses it.** Four layers:
1. **Unit (Vitest, 106 tests):** chunk planning, prompt building, summary
   cleaning, model-registry integrity (default model + quantization asserted),
   normalisation, validation, consent semantics, LCS diffing, redaction
   patterns, meeting parsing (including "never invents an owner"), RAG scoring
   and lexical fallback, and the job queue against `fake-indexeddb`.
2. **E2E (Playwright, 22 tests):** every route renders a real screen and no
   "Coming Soon" exists anywhere; route fallbacks; command palette; five routes
   audited with axe-core for serious/critical violations.
3. **Inference verification:** a scripted browser run drives the real app —
   download, generation, network capture, persisted metrics.
4. **Hardware benchmark:** controlled WebGPU vs WASM sessions on real hardware
   (see PERFORMANCE.md), with backend separation enforced and asserted from the
   app's own records.

**Why this choice.** Each layer tests what only it can: units for logic, E2E for
integration, browser runs for the model, hardware runs for performance claims.
Nothing performance-related is ever claimed without a measurement behind it.

**Alternatives.** Snapshot-heavy testing (brittle); mocking the model in unit
tests only (never proves real inference); manual QA only (unrepeatable).

**Trade-offs.** E2E is slower than units (kept to smoke-level assertions); the
benchmark is slow (run on demand, raw JSON committed as evidence). The a11y gate
was added *after* the first axe run found real violations — proof the test earns
its place.

**Interview questions & answers.**

- *Q: How do you test AI features?*
  A: "Deterministic parts as units — the parser, the diff, the chunker, the
  refusal contract. The model itself is tested by actually running it: a scripted
  browser verification asserts real output and real timings, and hardware
  benchmarks record both backends. Mocked-model tests would only test my mocks."

- *Q: What did testing catch that review didn't?*
  A: "Two real bugs. The WebGPU adapter probe failure — only visible by running
  in a browser without a GPU. And five axe violations — prohibited aria-label,
  contrast, label mismatches, nested interactive controls — that looked fine by
  eye."

---

## 18. Accessibility

**Concept.** WCAG AA: perceivable (contrast, text alternatives), operable
(keyboard, focus), understandable (names, roles), robust (semantic HTML,
assistive-tech compatible).

**How LocalFlow uses it.** Semantic landmarks and headings; a skip link; visible
focus rings; ARIA only where native elements don't cover it (live regions for
toasts, `role="dialog"` for modals, labels for controls). The light theme's
muted token was darkened until every surface clears 4.5:1. The E2E suite audits
five routes with axe-core and fails on serious/critical violations — and that
suite caught real bugs: an `aria-label` on a generic div, a logo link whose
accessible name didn't contain its visible text, an unlabelled file input, and
`Button`-wrapping-`Link` nested interactive controls (fixed with a `LinkButton`
that renders a real anchor).

**Why this choice.** Accessibility bugs are user-facing bugs. An automated gate
(axe in CI-shaped E2E) is the only way a solo project keeps them out.

**Alternatives.** Manual auditing only (doesn't scale); eslint-plugin-jsx-a11y
(good complement — static, catches patterns before runtime); ignoring minor
violations (the gate here fails on serious/critical and reports the rest).

**Trade-offs.** The design's low-chroma palette fights contrast naturally; the
fix was a token change, not a redesign. The conditional logo `aria-label`
(only when collapsed) shows the rule nuance: names must match visible text when
text is visible.

**Interview questions & answers.**

- *Q: How do you know your app is accessible?*
  A: "I don't 'know' — I gate it. Five routes run axe-core in E2E and fail on
  serious or critical violations. That gate caught five real bugs including
  nested interactive controls. Plus the structural basics: semantic HTML, focus
  management, live regions, and a measured contrast token."

- *Q: Give an example of a subtle a11y bug.*
  A: "A logo link with aria-label 'LocalFlow home' around visible text 'LocalFlow
  AI Studio' — the accessible name didn't contain the visible text, so
  speech-user input ('click LocalFlow AI Studio') wouldn't match. The fix was
  labelling only the icon-only collapsed state."

---

## 19. Performance engineering

**Concept.** Measure, find the real bottleneck, fix it, re-measure. Opinions
are not data.

**How LocalFlow uses it.** Route-level code splitting (AI runtime, PDF parser
and DOCX parser in separate manual chunks — measured: main bundle ~302 KB /
94 KB gzip; heavy chunks download only when their screen opens). Token-stream
batching to cut re-renders. Serialised job queue so one inference session never
competes with itself. WASM-binary preloading/caching in the runtime. And the
hardware benchmark: identical prompts across backends, cold vs warm load
separated, median-of-trials reporting, main-thread frame-delay probes, and raw
JSON committed so numbers are auditable.

**Why this choice.** Every claim in the docs traces to a measurement. When the
first verification run was slow-but-broken, the fix (adapter probe) came from
the failure evidence, not from guessing.

**Alternatives.** Lighthouse-only optimisation (lab scores, not real workload);
memo-everything (complexity without evidence); bundling everything eagerly
(worse first paint).

**Trade-offs.** The benchmark takes ~30 minutes (it is a release gate, not a
per-commit check). Frame-delay measurement assumes a visible window.

**Interview questions & answers.**

- *Q: How did you optimise this app?*
  A: "By measuring first. Code splitting kept the runtime out of first paint —
  the build output proves the chunk boundaries. Streaming tokens batch to ~24
  characters before re-rendering. And performance claims only exist where a
  benchmark script produced them: cold/warm loads, both backends, frame delays,
  raw JSON in the repo."

- *Q: What's the bottleneck now?*
  A: "Honest answer: model compute on the fallback path. WASM generation of a
  360M model is minutes per paragraph on constrained hardware; WebGPU is an
  order of magnitude faster where available. No amount of frontend engineering
  changes that — which is why the product sets expectations in the UI instead of
  hiding them."