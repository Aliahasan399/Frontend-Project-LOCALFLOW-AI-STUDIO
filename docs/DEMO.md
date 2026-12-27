# Live Demonstration Script

A ~10-minute walkthrough of LocalFlow AI Studio for interviews, portfolio
reviews or recordings. Every step below exercises real behaviour — nothing is
mocked. Prep notes at the end.

## Before the demo (5 minutes, do these in advance)

1. `npm run build && npm run preview` → open `http://localhost:4173`.
2. Import `samples/quarterly-report.pdf`, `samples/quarterly-report.txt`,
   `samples/quarterly-report-revised.txt`, `samples/meeting-notes.md` and let
   each finish extracting.
3. Open **Models**, approve the download once, and let SmolLM2-360M finish
   downloading and initialising. (The demo must never wait on a download.)
4. Run one summary on the TXT document so the model is warm — the first
   generation after a cold start includes session setup.
5. Open a second browser window at **Diagnostics** (you'll flip to it late).

## The walkthrough

### 1. The promise (30 s) — landing page

> "LocalFlow is a document workspace where the AI runs on your hardware. No
> backend, no account, no API key. The only network request this app can ever
> make is a model download you explicitly approve."

Scroll to **The network boundary, stated plainly** section. Point at
"What never leaves" — that list is enforced by architecture, not policy.

### 2. The only consent click (45 s) — Models page

Show the model card: size, licence (Apache-2.0), quantisation. Explain:
*"This dialog is the only code path that can start a network request. Consent
is per model and per terms version, and it's revocable."* If already approved,
show the cache status instead — real Cache API inspection, not a guess.

### 3. Import + extraction (1 min) — Documents

Import `samples/quarterly-report.pdf` (or open the pre-imported one).

> "PDF parsing runs in a Web Worker — PDF.js never touches the main thread.
> Page numbers survive extraction, which is what makes citations honest later."

Open the document → **Extracted text** tab → point at the "Page 1 / Page 2"
markers. Mention the worker also handles DOCX, CSV, Markdown and TXT, and that
invalid or empty files are rejected with a message, not a crash.

### 4. Summarisation (2 min) — the hero feature

In the workspace, pick **Executive** style → **Summarise document**.

While it streams, say:

> "The document was chunked against the model's real tokenizer budget — not a
> character guess — then summarised hierarchically. Long documents are reduced
> in stages; if anything didn't fit, the UI says so instead of truncating
> silently."

When it finishes, point at the persisted metrics: style, **backend actually
used**, duration, tokens/second, chunk count. *"Every number here was measured
by the runtime — nothing is estimated."* Export it (Copy / ExportMenu) to show
the artefact is real.

### 5. Grounded Q&A (2 min) — Document chat

Ask: *"What were the main risks in this report?"* → the answer cites passages
with `[n]` markers and page references; show the citation chips.

Then ask the killer question: *"What is the capital of Australia?"*

> "The evidence doesn't contain it. The system prompt mandates an exact
> refusal, so the honest answer is deterministic — not 'the model probably
> says it doesn't know'."

If embeddings didn't load in this session, point at the mode label — the UI
says `lexical` rather than pretending vector search ran.

### 6. Writing studio (1 min)

Paste a sloppy paragraph → **Rewrite with AI** → tokens stream in live.

> "Same model, same worker, streaming UI. The original stays editable until you
> accept the revision, and every rewrite is saved locally as a draft."

### 7. Deterministic comparison (45 s) — Compare

Pick `quarterly-report.txt` vs `quarterly-report-revised.txt` → Compare.

> "The diff is a word-level LCS algorithm — deterministic, identical on every
> machine. The model may explain a diff; it never replaces it."

Point at the inserted/deleted word counts and the similarity score.

### 8. Meeting notes (45 s) — Meeting notes

Paste `samples/meeting-notes.md` content → Extract.

> "Strict line format, defensive parser. Owners and deadlines that weren't
> stated stay null — the parser never invents a person or a date. If the model
> is unavailable, a deterministic heuristic runs and the UI says which one did."

### 9. The receipts (1 min) — Diagnostics + Privacy

Flip to the Diagnostics window: inference backend, WebGPU adapter status,
model cache size, queue depth. Then the Privacy page: storage usage, consent
records, purge controls.

> "The app audits itself. And the benchmark in this repo recorded the network
> traffic during a real model download: only huggingface.co and its CDN — zero
> requests on warm runs."

### 10. The closer (30 s) — offline

Turn on the machine's offline mode (or unplug), **refresh the page**.

> "The shell loads from the service worker cache. The model is in the browser's
> Cache API. Inference keeps running with no network at all."

(Verified by the benchmark: offline shell load + offline generation both pass.)

## If something goes wrong

- **Generation is slow on venue hardware:** it's on WASM (no GPU adapter).
  Say so — the fallback working *is* the feature. Point at PERFORMANCE.md:
  WebGPU measured ~15× faster on the reference machine.
- **Don't re-download live:** the model should be pre-warmed (prep step 3). If
  a download starts anyway, talk through the consent dialog while it runs.
- **Recording instead of live?** The same ten steps map 1:1 to the committed
  screenshots in `docs/screenshots/` and the raw benchmark JSON in
  `benchmarks/`.

## One-liner summary

> "A complete AI document product that fits in a static folder: real model,
> real citations, real measurements, and a privacy boundary you can verify in
> the network tab."