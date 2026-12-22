# 2. Parsing and inference run in dedicated workers

- **Status:** Accepted
- **Date:** 2026-12

## Context

PDF parsing (PDF.js), DOCX conversion (Mammoth) and model inference
(Transformers.js) are long, CPU/GPU-bound operations. Run on the main thread
they freeze the interface — a multi-page PDF or a model load would make the page
feel broken.

## Options considered

1. Run everything on the main thread.
2. Run parsing and inference in Web Workers, communicating by message passing.
3. Use an offscreen document / SharedWorker.

## Decision

Option 2. Two workers:

- `document.worker.ts` owns all parsing and returns normalised text **with page
  boundaries preserved**.
- `ai.worker.ts` owns inference, holds **exactly one model at a time**, streams
  tokens, and supports cancellation.

Both are reached through a typed protocol (`workers.protocol.ts`) and a
request/response bridge that correlates by id and restarts a crashed worker.

## Consequences

- **Positive:** the UI stays responsive during extraction and generation.
- **Positive:** the heavy libraries (PDF.js, Transformers.js) are isolated and
  code-split, so users who never open a PDF do not download PDF.js.
- **Positive:** a single-model rule bounds memory use.
- **Negative:** message-passing adds serialisation overhead and protocol
  complexity, mitigated by the typed union protocol.
- **Negative:** a closed tab cannot resume a running inference job; the queue
  marks it failed rather than pretending (see ADR-adjacent queue behaviour).