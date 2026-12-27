# Performance & Real-Inference Verification

Every number in this file was **measured** by running the actual application in
a real browser and reading metrics the app itself computes or that the network
stack exposes. Nothing is estimated unless explicitly labelled as a derivation.
Raw data is committed: `benchmarks/hardware-*.json`, `benchmarks/load-times.json`,
`benchmarks/qa-manual.json`.

Reproduce with:

```bash
npm run build
node scripts/probe-webgpu.mjs        # adapter/device probe on this machine
node scripts/verify-inference.mjs    # headless WASM verification + network capture
node scripts/hw-benchmark.mjs        # controlled WebGPU vs WASM hardware benchmark
node scripts/measure-load-times.mjs  # cold/warm load from the app's own records
```

## Test environment

| Property | Value |
| --- | --- |
| Machine | Windows 11 Pro, Intel Core i5-12400, **Intel UHD 730 (integrated)**, 16 GB RAM |
| Discrete GPU | None |
| Browser | Chrome (visible/headed sessions via Playwright, dedicated profiles) |
| Model | `HuggingFaceTB/SmolLM2-360M-Instruct`, q4f16 (~273 MB ONNX, ~278 MB with tokenizer/config) |
| Runtime | Transformers.js 4.3.2 / onnxruntime-web 1.31-dev (single-threaded `asyncify` WASM build) |

## Methodology

Two controlled sessions per benchmark run, identical inputs, multiple trials,
medians reported:

1. **WebGPU session** — default browser flags. The adapter probe returned
   `vendor: intel, architecture: gen-12lp` (the UHD 730) and `requestDevice()`
   succeeded.
2. **WASM session** — the WebGPU API is removed from the main thread before any
   application script runs (`delete Navigator.prototype.gpu`, verified
   configurable by probe). The app then deterministically selects WASM, and the
   worker — which only probes the GPU when it receives a `webgpu` request —
   cannot touch it. **Backend separation is asserted, not assumed:** every
   persisted summary record must read `backend: wasm`.

Each session runs: a cold generation trial (caches cleared — includes the full
download), two warm generation trials, five extraction timings, two file-handling
edge cases, and summarisation trials on TXT and a multi-page PDF. Generation
inputs are identical across backends; the app's own `tokensPerSecond`,
`durationMs` and persisted `backend` fields are the measured values.

## Headline results (run of 2026-12-22, visible Chrome)

| Metric | WebGPU | WASM |
| --- | --- | --- |
| Warm generation throughput | **4.74 tok/s** (median of 4.90 / 4.58) | **0.245 tok/s** (median of 0.22 / 0.27) |
| Cold generation (incl. 278 MB download) | 7.21 tok/s, 131 s wall | 0.26 tok/s, 260 s wall |
| TXT summarisation | **5.64 / 8.88 tok/s**, 39.7–69.3 s, `backend=webgpu` recorded | see derivation below |
| PDF (2-page) summarisation | **8.78 tok/s**, 48.8 s, 357 tokens, `backend=webgpu` recorded | see derivation below |
| Generation backend actually used | **webgpu** (persisted record — proof of real GPU execution) | **wasm** (asserted; `gpuApiExposed=false`) |

**Measured ratio: WebGPU ≈ 19× WASM on this machine.** WebGPU is not
automatically faster in every situation (tiny models, GPU contention, driver
issues can invert it) — that is why both were measured with identical inputs
instead of assumed.

### The WASM summarisation figure is a derivation, labelled as such

A 350-token executive summary at the measured 0.245 tok/s takes ≈ **24
minutes**. One such trial was started and correctly exceeded the harness's
20-minute wait; rather than spend ~50 further minutes of machine time
confirming arithmetic, the figure is reported as a derivation from measured
throughput and measured token counts. Everything else in this file is directly
measured.

## Extraction (document worker; backend-independent)

| Format | Run 2 wall time | Run 1 wall time | App-reported |
| --- | --- | --- | --- |
| TXT (327 words) | 1561 ms * | 126 ms | "0.0 s" |
| PDF (2 pages) | 187 ms | 831 ms | "0.7 s" (run 1) |
| DOCX (327 words) | 2375 ms | — | "327 words in 1.5 s" |
| CSV | 70 ms | 61 ms | "0.0 s" |
| Markdown | 67 ms | 106 ms | "0.0 s" |

\* First import of a session includes document-worker cold start; later TXT
imports measured 49 ms. App-reported figures (worker-side duration) match
driver wall-time within UI overhead.

**Edge cases:** a corrupt PDF and an empty file are both rejected with visible,
honest messages; no library entry is created; no uncaught errors.

## Model load times

Measured from the app's own runtime record (the Diagnostics "Cold model load"
metric, fed by `loadDurationMs`), via `scripts/measure-load-times.mjs` — raw
data in `benchmarks/load-times.json`. All loads recorded `backend=webgpu`.

| Phase | Measured | What it includes |
| --- | --- | --- |
| **Cold load** (caches cleared) | **124.0 s** | Full ~278 MB download + ONNX session initialisation |
| **Warm load** (median of 3) | **7.83 s** | ONNX session initialisation from the Cache API — no network |
| Warm load trials | 9.78 s / 6.98 s / 7.83 s | Sanity re-check after the cold trial: 6.45 s |

Two honesty notes:

- The app measures the whole pipeline creation, so the cold figure combines
  download and initialisation; it cannot separate them, and neither do we.
- The Cache API is partitioned **per origin, including port**. Every run here
  shares one preview port so cold/warm trials are comparable; a different port
  silently means a different (empty) cache partition. This was discovered the
  hard way during tooling development.

## Main-thread responsiveness during inference

`requestAnimationFrame` frame-delay probe, 240 frames idle vs 600 frames during
generation (run 1; headed Chrome):

| Session | Idle mean / max | During inference mean / max |
| --- | --- | --- |
| WebGPU | 13.33 ms / 16.5 ms | 15.69 ms / 142.2 ms |
| WASM | 13.31 ms / 15.3 ms | 14.55 ms / 101.7 ms |

Frame cadence during inference is within ~1–2 ms of idle — the main thread is
**not** blocked by inference (it runs in the worker). Occasional single-frame
spikes (~100–140 ms) coincide with React re-renders of streaming text.

**Measurement caveat (reported, not hidden):** run 2's probe recorded ~1011 ms
mean frame delays *both* idle and during inference — the signature of
Chromium's background-window rAF throttle (~1 Hz when the window is occluded),
not main-thread blocking. Run 2's probe was therefore excluded; run 1's healthy
numbers are reported above. A frame-based probe is only valid while the window
is visible.

## Memory observations (partial, stated honestly)

`performance.memory` covers the **main thread only** — the ONNX session's
memory lives in the worker (WASM linear memory) and the GPU process, which
Chrome does not expose to page JavaScript. The QA suite records the main-thread
heap delta across a generation run (`benchmarks/qa-manual.json`, check C6); the
expected and observed pattern is a near-flat main-thread heap, which is itself
the evidence that inference memory is off the main thread. Single-threaded
`asyncify` WASM was chosen deliberately (no cross-origin-isolation requirement);
its memory ceiling is the practical limit on this machine, and the app's
one-model-at-a-time rule exists because of it.

## Network boundary (verified, both directions)

- **Cold:** the download touched exactly `huggingface.co`, `us.aws.cdn.hf.co`
  (HF's LFS/Xet CDN) and `cdn.jsdelivr.net` (onnxruntime-web WASM). ≈278 MB.
- **Warm:** **zero external requests** — the only captured request was an
  internal `blob:` URL. Inference with a warm cache is fully offline.
- **Offline session:** network cut → shell reloads from the service worker →
  a generation completes from the Cache API. All three verified
  (`serviceWorkerRegistered`, `offlineShellLoads`, `offlineInferenceWorks`).

## Bugs this verification caught (all fixed)

1. **WebGPU adapter bug.** Headless/VM browsers expose `navigator.gpu` while
   `requestAdapter()` returns null; the app trusted API presence and died with
   `[webgpu] Failed to get GPU adapter`. Fixed: probe for a real adapter,
   downgrade to WASM, report the backend that actually ran.
2. **Runtime-store gap.** `markReady` was only called from the consent dialog,
   so any other load path left Diagnostics claiming "None loaded" and could
   never short-circuit a redundant load. Fixed in `run-task.ts` and
   `pipeline.ts`; load times are now measurable from the app's own records.
3. **DOCX worker bug.** `DOMParser` does not exist in dedicated workers, so
   every browser DOCX import crashed (Node-side fixture tests passed — the
   environment differed). Fixed with `mammoth.extractRawText`; verified
   through the real UI (`scripts/ui-import-check.mjs`, 9/9).
4. **Harness bugs (tooling, not app):** orphaned preview servers (un-awaited
   `taskkill` holding Vite's command lock), a `:text-is()` locator that matched
   nothing (Playwright picks the smallest text element), and an E2E hydration
   race on the keyboard shortcut. All fixed in the scripts.

## Headless reference run (no GPU at all)

The earlier verification (`scripts/verify-inference.mjs`, bundled headless
Chromium) measured WASM-only inference: **0.22–0.28 tok/s**, genuine
fact-preserving output, and the network capture above. It is the floor of the
range: a resource-limited container with no GPU. The visible-Chrome WASM
numbers (0.245 tok/s) land in the same band; the WebGPU numbers (4.74–8.88
tok/s) are what a real desktop with an integrated GPU actually gets.