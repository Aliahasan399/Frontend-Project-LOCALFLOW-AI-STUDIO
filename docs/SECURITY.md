# Security & Privacy

This document states, plainly, what the application does and does not do with
your data and your network. It is written to be verifiable: every claim maps to
a file or a screen you can inspect.

## The one-sentence model

**Your documents never leave your device. The only outbound requests are for
model weights you explicitly choose to download, and the static app assets on a
first visit.**

## What leaves the browser

| Request | When | To where |
| --- | --- | --- |
| Static app assets (HTML/JS/CSS/WASM) | First visit (then cached by the service worker) | The site that served the app |
| Model weight files | Only after you click **Download & Load Model** for a specific model | `huggingface.co` / its LFS CDN |

That is the complete list. There is no analytics, no telemetry, no crash
reporting, no "phone home", and no update check. The Diagnostics screen logs the
classes of outbound request the application can make, so the boundary can be
checked rather than trusted.

**You can verify this yourself:** open the browser's Network tab, use the app
normally, and the only external hosts that appear are the model host during a
deliberate download.

## What never leaves the browser

- Document text (PDF, DOCX, Markdown, CSV, TXT)
- Prompts and custom instructions
- Embeddings and retrieval indexes
- Chat history and conversations
- Summaries, rewrites, comparisons, meeting extractions
- Any generated output

All of this stays in **IndexedDB** on your device. Clearing site data removes
it permanently.

## Consent is the only path that starts a download

Opening the Models page, opening the consent dialog, or clicking **Summarise**
never triggers a network request. The download begins only on the explicit
**Download & Load Model** click (`src/features/models/ModelConsentDialog.tsx`).
Consent is:

- recorded **per model** and **per terms edition** (`TERMS_VERSION` in
  `src/stores/consent.ts`), so a future change to what the download means forces
  a fresh, informed decision;
- **revocable** from the Model Manager, which can also purge the cached files;
- stored in `localStorage` under `localflow.model-consent`.

## Model files and caching

Model weights are fetched by Transformers.js and stored in the browser-managed
**Cache API**. The application does not choose the on-disk location; the browser
controls it and may evict cached data when storage is tight. The Model Manager
can inspect (`inspectModelCache`) and purge (`purgeModelCache`) the cache, and
reports whether it is `complete | partial | empty | unavailable`.

## Honest limitations

These are real constraints, not marketing:

1. **Local storage is not encrypted at rest.** Anyone with access to an
   unlocked, logged-in device (or a malicious browser extension) can read
   IndexedDB. The guarantee is "not sent to a server", not "encrypted on disk".
2. **A compromised device or extension is out of scope.** No web application can
   protect data from code running with the same origin privileges.
3. **Model output is not verified.** LocalFlow does not fact-check summaries.
   Treat them as a first draft and check anything important against the source.
4. **Pattern-based redaction is not certified anonymisation.** Regex misses
   names, addresses and unusual identifiers. Always read redacted output before
   sharing. The UI says this on the screen.
5. **Content Security Policy** is whatever the hosting environment sets. The app
   ships no inline-event-handler-heavy code and loads no third-party scripts,
   but a strict CSP is a deployment decision.

## Citation integrity (QA finding D3)

Document chat presents answers as grounded in the selected documents, so the
citation chain is part of the trust model. A manual-QA run exposed a genuine
weakness and the fix:

- **Finding.** Asked a question the indexed documents cannot answer ("What is
  the capital of Australia?"), the small model answered correctly from its
  **pretrained knowledge** and emitted citation markers pointing at unrelated
  document pages. The markers themselves were app-generated — but they implied
  grounding that did not exist.
- **Structural guarantee (already in place).** Citations are never parsed from
  model output. `src/features/chat/DocumentChatPage.tsx` builds every citation
  from passages returned by `retrieve()` — document id, name and page metadata
  come from the indexed chunks, so a model cannot invent a reference that
  reaches the UI. The retrieved evidence is displayed separately from the
  generated answer, now including the passage excerpt each citation refers to.
- **Fix added by the finding.** Retrieval now has a deterministic
  insufficient-evidence gate (`isInsufficientEvidence` in
  `src/core/ai/rag/retrieval.ts`): in vector mode, when the best cosine score
  falls below `WEAK_EVIDENCE_COSINE` (0.15 for all-MiniLM-L6-v2), the app
  refuses **before invoking the model** instead of feeding it noise. The
  rejected weak evidence is stored with the refusal, so the decision is
  auditable rather than magical. Lexical retrieval is not gated (term overlap
  is its relevance signal, on a different score scale).
- **Honest residual.** The floor is a heuristic tuned for the catalogue's
  embedding model; a genuinely relevant-but-unusual phrasing could still fall
  below it and be refused (a false refusal, never a fabricated one). Model
  output remains un-fact-checked — limitation 3 above still applies.

## Dependency posture

The runtime dependency list is short (11 packages) and each entry has a specific
job. Three unused dependencies (`marked`, `dompurify`, `motion`) were found in an
audit and **removed** — less install surface, nothing else changes:

- `@huggingface/transformers` — inference (the only thing that fetches models;
  it pulls `sharp` transitively for vision pipelines, Apache-2.0)
- `pdfjs-dist`, `mammoth`, `papaparse` — parsing, all in the document worker
- `dexie` — IndexedDB
- `zod` — boundary validation
- `react`, `react-dom`, `react-router-dom`, `zustand`, `lucide-react` — UI

There is no `eval`, no remote code, and no dynamic script injection in the
application code. **The app renders no HTML at all** — no
`dangerouslySetInnerHTML`, no markup parsing of imported content. Document text
(extracted from PDF/DOCX/CSV/MD) is handled as inert text end to end; the DOCX
path converts to raw text specifically so untrusted document content is never
parsed as markup anywhere in the pipeline.

## Verification record (fresh audit)

Everything below was executed against this repository, not assumed:

| Check | Tool / method | Result |
| --- | --- | --- |
| Dependency vulnerabilities | `npm audit` (full tree) | **0 vulnerabilities** |
| Licences | `scripts/license-report.mjs` over the 76-package production tree | All permissive: MIT ×44, BSD-3 ×11, Apache-2.0 ×8, BSD-2 ×4, ISC ×4, PSF-2.0 ×1, BSD ×1; dual-licensed entries resolve permissively (jszip MIT-or-GPL → MIT, pako MIT-and-Zlib, type-fest MIT-or-CC0) |
| Secrets in source | regex scan for key/token/password/private-key patterns across tracked files | No findings (only LLM-`token` parameters and PDF `password-protected` error handling — false positives) |
| Secrets in git history | full-history scan of both commits | No findings |
| Personal paths / PII in public docs | scan of `README.md` + `docs/` for local paths and names | None |
| Environment files | repository scan | No `.env*` files exist or are tracked |
| Third-party assets | `index.html` + CSS review | No external scripts, fonts or CDNs; favicon/manifest/icons are all local |
| Network behaviour | benchmark network capture (see PERFORMANCE.md) | Model download touches `huggingface.co` + its CDN only; warm runs make **zero** external requests |
| HTML rendering | code review | No HTML rendering anywhere (see above) |

Model licences: all four catalogue entries are Apache-2.0 (verified against the
model cards at registry-write time; the model-registry unit test asserts the
default model's repo id, quantization and licence).

**Scope honesty:** the audit tools covered dependencies, source, git history and
runtime network behaviour. They could not inspect what a *hosting provider* or
*browser extension* does on the user's machine — those remain outside the
app's control, as stated under "Honest limitations".

## Reporting

This is a portfolio/engineering project with no backend and no maintainer inbox.
The security model above is the contract; if you fork it, the Diagnostics screen
and the Network tab are your audit tools.