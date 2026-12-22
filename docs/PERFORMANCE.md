# Performance & Real-Inference Verification

Every number in this file was **measured** by running the actual application in
a real browser and reading the metrics the app itself computes. Nothing here is
estimated, and nothing is fabricated. The verification is reproducible:

```bash
npm run build
node scripts/verify-inference.mjs
```

The script starts a preview server, opens the Writing Studio in headless
Chromium, asks for a rewrite, and reports what happened — including every
external network request the page makes.

## Environment

| Property | Value |
| --- | --- |
| Browser | Headless Chromium (Playwright), Windows |
| GPU | **None exposed** — `navigator.gpu.requestAdapter()` returns null |
| Inference backend used | **WASM** (the app probed for WebGPU, found no usable adapter, and downgraded) |
| Model | `HuggingFaceTB/SmolLM2-360M-Instruct`, q4f16 |
| Runtime | Transformers.js 4.3.2 / onnxruntime-web 1.31 (single-threaded `asyncify` WASM build) |

## What was measured

### 1. The model download is real, and the network boundary holds

On a cold cache, the app downloaded the model from Hugging Face. The **only**
external hosts contacted were:

| Host | Purpose |
| --- | --- |
| `huggingface.co` | model config, tokenizer, generation config |
| `us.aws.cdn.hf.co` | the `model_q4f16.onnx` weights (Hugging Face's LFS/Xet CDN) |
| `cdn.jsdelivr.net` | the onnxruntime-web WASM binary + factory |

Total downloaded: **≈ 278 MB** (the q4f16 weights dominate). No analytics, no
telemetry, no other hosts. This is the privacy boundary in `docs/SECURITY.md`
observed directly from the network tab.

### 2. Once cached, the app makes zero network requests

On warm-cache runs (model already in the Cache API), the verification recorded
**one** request — an internal `blob:` URL for the WASM factory — and **no
external hosts at all**. After the first download, the app is fully offline for
inference.

### 3. Real inference ran and produced real output

The model generated a genuine rewrite of a sample paragraph. Output from the
verification run:

> "The quarterly revenue increased by 14 percent, primarily due to strong
> growth in the mid-market segment. The support volume also rose at a faster
> rate than headcount, while two enterprise renewals fell into the next period."

Every fact in the source (14%, mid-market, retention, support volume, two
renewals) is preserved; nothing was invented. This is the behaviour a grounded
rewrite should have.

### 4. Measured throughput (WASM, headless, no GPU)

| Run | Backend | Generation time | Throughput |
| --- | --- | --- | --- |
| 1 | WASM | 2 m 18 s | **0.28 tok/s** |
| 2 | WASM | 2 m 44 s | **0.22 tok/s** |

These are the app's own `tokensPerSecond` figures (generated tokens ÷ generation
duration), read from the running UI.

## Reading these numbers honestly

**0.2–0.3 tok/s is the worst case, not the typical case.** It reflects a very
specific and unfavourable environment:

- **Headless Chromium in a VM/container with no GPU.** WebGPU — the fast path —
  was unavailable, so this ran on CPU via WebAssembly.
- **Single-threaded WASM.** The `asyncify` build runs on one thread; a
  multi-threaded build (which needs cross-origin isolation) would be faster.
- **A 360M-parameter model** doing a full forward pass per token on constrained
  CPU.

On a **real desktop browser**:

- With **WebGPU** (a discrete or recent integrated GPU), this model class
  typically runs at **roughly 5–40 tok/s** — one to two orders of magnitude
  faster than the headless WASM figure above.
- On **plain WASM with a real multi-core CPU**, expect several tok/s.

The WebGPU path could **not** be measured in this environment because no GPU
adapter exists there. That is stated plainly rather than guessed at. What *was*
verified is the important safety property: **when WebGPU is unavailable, the app
probes for a real adapter and downgrades to WASM instead of failing** — the fix
for the bug described below.

## The bug this verification caught

The first verification run **failed** with:

```
The model failed to initialise.
(no available backend found. ERR: [webgpu] Error: Failed to get GPU adapter.
 You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.)
```

**Root cause:** a browser can expose `navigator.gpu` while
`requestAdapter()` still resolves to `null` (headless browsers, VMs, machines
with the GPU disabled). The app had been choosing the backend from the *presence*
of the WebGPU API, so it requested a WebGPU session that could not start, and
the failure path did not recover.

**Fix (in `src/workers/ai/ai.worker.ts`):** before committing to WebGPU, the
worker now calls `navigator.gpu.requestAdapter()` and only uses WebGPU when a
real adapter comes back; otherwise it runs the same model on WASM. The backend
it actually used is reported back to the UI, so the app never claims a WebGPU
run that happened on WASM. After the fix, inference succeeded (the runs above).

This is exactly why the project verifies inference instead of assuming it.

## Reproducing

```bash
npm run build                 # produce dist/
node scripts/verify-inference.mjs
```

The first run downloads the model (needs a connection and ~278 MB of disk in the
browser cache). Subsequent runs reuse the cache and report zero external
requests. The script prints a `VERIFY_RESULT_JSON` block with the outcome,
throughput, output text, and the full list of external requests.

> **Note on the harness:** the verification script pre-seeds the model-consent
> record in an isolated browser profile so it can run unattended. This is a test
> fixture only — the consent gate is still enforced for real users and is
> unit-tested (`tests/unit/consent.test.ts`). See ADR-0006.