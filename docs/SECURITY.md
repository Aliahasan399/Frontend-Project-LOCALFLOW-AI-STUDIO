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

## Dependency posture

The runtime dependency list is short and each entry has a specific job:

- `@huggingface/transformers` — inference (the only thing that fetches models)
- `pdfjs-dist`, `mammoth`, `papaparse` — parsing, all in the document worker
- `dexie` — IndexedDB
- `zod` — boundary validation
- `react`, `react-dom`, `react-router-dom`, `zustand`, `marked`, `dompurify`,
  `lucide-react`, `motion` — UI

`dompurify` sanitises any rendered HTML. There is no `eval`, no remote code, and
no dynamic script injection in the application code.

## Reporting

This is a portfolio/engineering project with no backend and no maintainer inbox.
The security model above is the contract; if you fork it, the Diagnostics screen
and the Network tab are your audit tools.