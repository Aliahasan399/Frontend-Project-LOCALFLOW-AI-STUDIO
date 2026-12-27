# Manual QA Report — LocalFlow AI Studio

This report records the **real-user acceptance run** of the production build,
not a mocked or synthetic suite. `scripts/manual-qa.mjs` drives a visible
Chrome session with a dedicated disposable profile (`.qa-profile`) against
`vite preview` on port 4322, imports the generated sample files through the
actual UI, runs the actual local model and parsers, and writes incremental
results to [`benchmarks/qa-manual.json`](../benchmarks/qa-manual.json) and
screenshots to [`docs/screenshots/`](screenshots/).

The QA profile is wiped at the start of each run; consent is pre-seeded in that
isolated profile by the driver's init script (for real users, the consent
dialog gates every download — see `docs/SECURITY.md`). All destructive checks
run **last**, after every screenshot has been captured, on disposable test data
only. No personal browser profile or user file is ever touched.

## Status legend

- **PASS** — verified against ground truth (IndexedDB / Cache API / real
  downloads / real UI state), not merely on-screen wording.
- **FAIL** — assertion failed; root-caused below.
- **BLOCKED** — could not be executed for an environmental reason (none in the
  final run).
- **NOT APPLICABLE** — does not apply to this build (none).

Skipped or blocked checks are never counted as passed.

## Final result

**55 checks, 55 PASS, 0 FAIL, 0 BLOCKED, 0 NOT APPLICABLE** across 11 workflow
areas. The full per-check table is below (generated directly from
`benchmarks/qa-manual.json`).

| Check | Status | Workflow | Measured detail |
| --- | --- | --- | --- |
| A1 | PASS | TXT import lands in the library | card + delete control present |
| A2 | PASS | PDF import + page-preserving preview | page markers 1 and 2 rendered |
| A3 | PASS | DOCX import + extracted text | report text visible in workspace |
| A4 | PASS | CSV import kept verbatim | raw CSV row rendered unchanged |
| A5 | PASS | Markdown import | card present |
| A6 | PASS | Revised TXT imported (for compare) | card present |
| A7 | PASS | Invalid PDF rejected with a visible message | error shown, no library entry |
| A8 | PASS | Empty file handled with a visible message | message shown |
| A9 | PASS | Search filters and clears | 4 matches for 'quarterly', 0 for nonsense |
| A10 | PASS | Delete flow with confirmation | sales.csv removed after confirm |
| A11 | PASS | Documents persist across reload (IndexedDB) | 5 documents persisted |
| B1 | PASS | Executive summary completes with real metrics | backend=webgpu, 3.64 tok/s, 217s wall |
| B2 | PASS | Second style is saved alongside the first | second summary persisted (created 2026-12-27T14:46:51.585Z); pane shows 2 saved; record: {"backend":"webgpu","durationMs":22241,"tokensPerSecond":7.56,"generatedTokens":168,"createdAt":1798382811585} |
| B3 | PASS | Custom instructions run | completed with instruction text (3 summaries saved) |
| B4 | PASS | Cancel returns the UI to idle without breaking it | cancelled cleanly, button restored |
| B5 | PASS | Export downloads a real file | downloaded quarterly-report-summary.txt |
| B6 | PASS | Chunk + source metadata rendered | provenance + chunk count present |
| B7 | PASS | Summary editing persists | edit survives reload (verified in IndexedDB before and after reload) |
| C1 | PASS | Empty input is rejected politely | toast shown |
| C2 | PASS | Deterministic "Clean formatting" needs no model | whitespace normalised, no model involved |
| C3 | PASS | AI rewrite streams to completion | 18s wall, 174 chars out — 3.97 s · 6.55 tok/s · Clarity |
| C4 | PASS | Drafts are saved automatically | 1 draft(s) in history |
| C5 | PASS | Output is editable and copyable | edit applied, copy toast shown |
| C6 | PASS | Main-thread heap observed around a generation | main-thread heap 23.0 MB → 7.8 MB (Δ -15.1 MB) during worker-side inference |
| D1 | PASS | Documents can be selected and indexed | index marker appeared |
| D2 | PASS | Grounded question returns an answer with citations | answered with [n] · p.X citation badges |
| D3 | PASS | Question without evidence gets the honest refusal | refusal rendered in 1s |
| D4 | PASS | Retrieval mode is labelled | mode badge: semantic |
| D5 | PASS | Conversation history persists | conversation listed after reload |
| E1 | PASS | Deterministic diff runs on the two revisions | stats rendered |
| E2 | PASS | Added/removed counts are non-zero and content matches | added=4, removed=4, similarity=97.5% |
| E3 | PASS | Diff report exports | downloaded comparison-cee05d-b2256d.md |
| F1 | PASS | Deterministic scan works with no model | heuristic extraction rendered (attempt 1, Decisions 3) |
| F2 | PASS | AI extraction completes and reports its engine honestly | completed via DETERMINISTIC FALLBACK — model output was not parseable; the app fell back and labelled itself honestly (actions=3) |
| F3 | PASS | Owners/deadlines are never invented | 3 owner field(s), all from the source notes or 'not stated' |
| F4 | PASS | Meeting exports (Markdown + CSV) | weekly-sync.md + weekly-sync-actions.csv |
| G1 | PASS | Ten built-in templates are listed | 10 built-in badges |
| G2 | PASS | Custom template creation | template card appears |
| G3 | PASS | Duplicate creates an editable copy | copy listed |
| G4 | PASS | Favourite toggles | state flipped |
| G5 | PASS | Built-ins cannot be deleted (info, not error) | built-in delete attempt showed the protection message |
| H1 | PASS | Index-all workflow runs jobs to completion | at least one job completed |
| H2 | PASS | Running job can be cancelled mid-flight | cancellation honoured, status recorded |
| H3 | PASS | Queue survives reload | job list persisted |
| H4 | PASS | Clear finished removes terminal jobs | terminal jobs cleared |
| I1 | PASS | Scan finds email, URL and phone | email + url detected |
| I2 | PASS | Custom term redaction | custom term matched as keyword |
| I3 | PASS | Apply redaction honours selection | placeholders applied: Contact [REDACTED]t [URL] or call [PHONE] |
| J1 | PASS | Model manager shows the default model and cache state | model card + licence rendered |
| J2 | PASS | Storage usage is reported from the real API | estimated usage: 313.8 MB |
| J3 | PASS | Backup export downloads JSON | downloaded localflow-backup-2026-12-27.json |
| K1 | PASS | Cached model files can be purged | purged; caches now: {"keys":3,"modelEntries":0} |
| K2 | PASS | Clear-all-data wipes documents and results | library and summaries empty after clear-all (IndexedDB: {"documents":0,"summaries":0}) |
| K3 | PASS | Empty state renders after the wipe | empty state shown |
| K4 | PASS | No uncaught page errors during the whole run | zero pageerrors |

**Totals:** 55 PASS · 0 FAIL · 55 checks · generated 2026-12-27T14:50:46.684Z · machine: Windows 11 / i5-12400 / Intel UHD 730 / Chrome (headed) / WebGPU + WASM.

### Run history (evidence of how the result was reached)

| Run | Result | What it established |
| --- | --- | --- |
| #1 | 31/39 | Initial full run; eight failures triaged into five harness bugs (on-screen-text completion signals, stale toasts, races) and three real issues/pulls. |
| #2 | 36/38 (environment restart) | All previously fixed harness sections passed. Produced the D3 finding: the small model answered an unanswerable question from pretraining knowledge and emitted citation markers at unrelated pages. |
| #3 | 47/51, browser crash after J2 | Root-caused D3, F1 and J2; J3 and section K were collateral of the browser crash. |
| #4 | 52/55, no crash | D3 evidence gate, F1 and J2/J3 fixed; uncovered B2 (predicate anomaly) and K1/K2 (missing navigation — K had never actually executed before). |
| #5 | **55/55** | B2 record-specific predicate and K-section fixes passed; screenshot review found one transient `"…"` loading capture on `12-privacy.png`. |
| #6 | 54/55 | Settled privacy screenshot verified; one intermittent B7 failure (reload vs. IndexedDB transaction teardown) root-caused and fixed in the driver. |
| #7 | **55/55** | Definitive clean run: all 11 workflows and all 16 settled screenshots. |

## Findings, root causes and fixes

### D3 — Citation integrity on an unsupported question (real app gap → fixed)

**Observed (run #2 / #3):** asked *"What is the capital of Australia?"* against
an indexed quarterly sales report, SmolLM2-360M answered *"The capital of
Australia is Canberra.[1] … p.1[2] … p.1[3] … p.1"* — correct factual answer
from pretrained knowledge, dressed up with citation markers pointing at
unrelated document pages. Three distinct things happened: model pretrained
knowledge answered the question, retrieval produced no relevant evidence, and
the app's citation badges made it look document-grounded.

**Structural guarantee already present:** citations are never parsed from model
output. `DocumentChatPage.tsx` builds every citation from passages returned by
`retrieve()` — document id, name and page numbers come from indexed chunks, so
the model could not invent a document or page that reached the UI.

**Fix applied (run #4 onward):**

1. `isInsufficientEvidence()` in `src/core/ai/rag/retrieval.ts` gates vector
   retrieval at `WEAK_EVIDENCE_COSINE = 0.15` (tuned for
   `all-MiniLM-L6-v2`): when the best cosine score is below the floor, the app
   refuses **before invoking the model**. Lexical retrieval is not gated (term
   overlap is its own relevance signal).
2. The refusal stores the rejected weak evidence with its citation metadata, so
   the decision is auditable rather than magical.
3. Citations now carry `documentId` and a passage excerpt
   (`ChatMessageRecord` is additive/compatible with older records) and render
   in a separate "Retrieved evidence" disclosure below the generated answer.
4. Five unit tests cover the floor, best-passage ordering, empty results and
   lexical exemption (`tests/unit/retrieval.test.ts`).

**Result:** D3 passes deterministically (refusal in ~3 s), while D2 (grounded
question with semantic citations) still passes — the floor separates relevant
from unrelated passages on this corpus. Honest limitation: the 0.15 floor is a
heuristic; an unusually phrased but relevant question could be falsely refused
(a false refusal, never a fabricated citation). Model answers that *are*
grounded are still not independently fact-checked.

### F1 — Intermittent deterministic meeting scan (harness race → fixed)

**Observed:** F1 passed in run #1 and failed in runs #2/#3 with no diagnostic
detail. Self-diagnosing capture in run #3 narrowed it down.

**Root cause:** `MeetingsPage.tsx`'s H1 is *"Notes into **decisions** and
actions"*. The check waited on `getByText(/Decisions/i)` — which matched that
H1 the instant the route mounted, before the extraction's IndexedDB write and
re-render. The body assertion therefore raced the write; run #1 simply won the
race by timing. Runs #4–#6 also exposed a second, narrower race: Playwright's
`fill()` on a controlled textarea can occasionally be followed by the click
before React commits `notes`, so the first attempt scans empty text.

**Fix:** wait for the rendered decision text itself (`/launch date at October
14/i`, unique to the result) with one retry if the fill did not commit; capture
the result section on failure. Passes in every subsequent run; attempt-2 retries
are logged honestly rather than hidden. No application defect was found in
`heuristicExtraction()`, which is deterministic against the fixture.

### J2 / J3 — Storage usage on the wrong screen; browser crash (harness → fixed)

**Root cause (J2):** the "Estimated usage" row is rendered on Diagnostics
(`/app/performance`, `PerformancePage.tsx:104`), not on Privacy. The check
navigated to `/app/privacy` and waited 15 s for a row that does not exist there.

**Root cause (J3):** a browser/renderer crash occurred during/after J2's
timeout in run #3; the backup-export code itself is a small JSON Blob download
and was not at fault. J3 failed with "browser has been closed" and lost the
remaining screenshots and section K.

**Fix:** J2 reads the estimate on `/app/performance`, verifies the export button
on `/app/privacy`, then returns to Privacy; `12-privacy.png` is captured before
J3; page errors are dumped in the driver's `finally` block. J2 and J3 pass in
runs #4–#7 with no recurrence of the crash.

### B2 — Record-specific completion (harness anomaly → hardened)

**Observed (run #4):** B2 failed after 17 s on `/2 saved/` even though the
bullets record was persisted 25 s later (verified by dumping the real IndexedDB
store from the persisted QA profile). Run #3's metrics also showed B1's
executive record as "latest" when the count-based predicate resolved. The app
itself behaved correctly: exactly three records were written across B1–B3 with
correct styles, durations and token counts.

**Fix:** replaced the count-based `waitForFunction` with explicit Node-side
polling for a `bullets` record whose `createdAt` is at-or-after this run's click
timestamp, then calibrated the pane label from the store and asserted it on the
Summary pane (where `"N saved"` actually renders — the Extracted text pane shows
a character count instead). Passes in runs #5–#7. The underlying reason the old
async `waitForFunction` predicate resolved early remains unexplained; the
record-specific predicate is immune to it.

### B7 — Reload vs. IndexedDB transaction teardown (harness race → hardened)

**Observed (run #6 only):** the `[QA edit marker]` rendered in the UI after
"Save changes", but was absent from IndexedDB after an immediate `page.reload()`.
Runs #4 and #5 passed the same check. `getByText` was verified not to match
textarea values, so the UI really had exited edit mode with the edited text.

**Fix:** B7 now polls IndexedDB for the stored marker (up to 10 s) *before*
reloading, distinguishing "rendered but never persisted" from "lost during
reload teardown", then verifies persistence again after reload. The assertion is
strictly stronger, not weakened.

### K1–K3 — Destructive flows (harness bugs → fixed; first real execution)

Section K had never actually executed before run #4 (earlier runs were cancelled
or crashed in section J). Its first execution exposed three harness defects:

- **K1/K2:** the screenshot sweep leaves the page on `/app`, while the
  destructive controls live on `/app/privacy`; the driver now navigates there.
- **K3:** the old `/no documents yet|import/` regex also matched the *Import*
  button on a populated library (a false pass). It now waits for the actual
  empty-state title `"Nothing imported yet"`.
- **K2** additionally verifies **both** `documents` and `summaries` IndexedDB
  stores are empty, not just the library UI.

K1–K4 pass in runs #5–#7: model cache files purged (0 `huggingface`/`hf.co`
entries remain), both stores wiped, empty state shown, zero uncaught page errors.

### Earlier harness fixes (run #1)

Completion signals were moved from on-screen text to ground truth: IndexedDB
summary counts, history item counts, article counts plus absence of the Stop
button, and Added/Removed/Similarity stats with `\b14\b`/`\b16\b` tokens
(the diff renders changed words in separate Before/After boxes, so phrases are
never contiguous). C3 clears stale `role="alert"` toasts; C5 waits for the
textarea; G5 scopes to built-in badges; H1 uses a long timeout; H4 settles for
2.5 s and polls; J2 waits for async storage; dark-mode checks use the landing
page's segmented radio control rather than the icon toggle.

## Screenshot review (16/16)

Every generated PNG in `docs/screenshots/` was opened and inspected — not merely
checked for existence. Reviewed for alignment, typography, spacing, visual
hierarchy, light/dark mode, responsive behaviour, dialogs, empty/error states,
metrics, overflow, clipping, missing icons, colour correctness and sensitive
content.

| Screenshot | Result | Notes |
| --- | --- | --- |
| `01-dashboard.png` | Clean | Balanced hierarchy, readable storage card, no overflow. Runtime card shows "No model selected / unknown" — see harness artifact note below. |
| `02-documents-library.png` | Clean | Drop zone, search, sort, table alignment; long filename truncated by design in a fixed-width cell. |
| `03-models.png` | Clean | Model cards, licence/size/context details, controls. Minor typography nit: capability bullets are tightly spaced (`exposed•`). |
| `04-workspace-summary.png` | Clean | Summary + provenance + caveat; right-hand controls, backend `webgpu`, "1 saved". |
| `05-writing-studio.png` | Clean | Two-column source/revision, presets, word counts, draft history. |
| `06-document-chat.png` | Clean | Semantic badge, citation badges with document + page, separate "Retrieved evidence" disclosure. |
| `07-compare.png` | Clean | 97.5% similarity, 4 added / 4 removed / 317 unchanged, Before/After diff boxes. |
| `08-meetings.png` | Clean | Decisions/actions/open questions, honest "deterministic" badge and "Owner: not stated"; minor toast stacking in the QA run. |
| `09-templates.png` | Clean | 3-column card grid, category filters, built-in protection toast. |
| `10-task-queue.png` | Clean | Queue stats, jobs, batch workflows, honest behaviour notes. |
| `11-redaction.png` | Clean | Detected matches with per-item selection, category badges, review warning. |
| `12-privacy.png` | Clean (after fix) | Run #5 captured transient `"…"` loading placeholders; driver now waits for async stats. Final capture shows 5 documents / 3 results / 284.7 MB cache. |
| `13-diagnostics.png` | Clean | Environment and Storage API values, honest "Not checked"/"None" states — see harness artifact note below. |
| `14-settings.png` | Clean | Appearance radios, default style, layout, reset. |
| `15-landing-dark.png` | Clean | High-contrast dark landing page, theme control, preview labelled "Interface preview". |
| `16-dashboard-dark.png` | Clean | Consistent dark tokens, readable contrast, no missing icons or clipping. |

**No sensitive personal documents, private data, credentials or internal local
paths appear in any screenshot** — the fixtures are synthetic sample reports
generated by `scripts/make-fixtures.mjs`.

**Harness artifact (not a UI defect):** `01-dashboard.png`,
`13-diagnostics.png` and `16-dashboard-dark.png` show "No model selected /
None loaded" because the QA driver uses full `page.goto()` navigations between
screens, which reset the in-memory Zustand runtime store. Normal in-app
navigation uses the client-side router and preserves it; persisted summary
records still carry their real `webgpu` backend. No application fix was needed.

**Verdict:** 16/16 approved for publication; no implementation change was
warranted by the visual review (the only change was the driver's settle-wait for
the privacy stats).

## Honest model-quality observations

These are properties of the small local model, not hidden or reclassified as
code defects:

- **F2** (AI meeting extraction) completed via the app's designed deterministic
  fallback because the 360M model's output was not parseable; the UI labelled
  itself `deterministic` honestly. The check treats that path as a PASS with
  the detail recorded, while flagging model format compliance as a quality
  limitation.
- **D3** is the model's fluent-knowledge-vs-evidence failure, now blocked by the
  deterministic retrieval floor described above.
- Small-model summaries can miss nuance or invent phrasing; the UI says so
  beside every result, and `docs/SECURITY.md` states plainly that output is not
  fact-checked.

## Live GitHub Pages verification (v1.0.0 deployment)

Verified from a real visible Chrome session against
`https://aliahasan399.github.io/Frontend-Project-LOCALFLOW-AI-STUDIO/`
(workflow run `52130586183`, commit `4c9dce2`, dedicated disposable profile):

| Check | Result | Evidence |
| --- | --- | --- |
| Landing page | PASS | HTTP 200, title "LocalFlow AI Studio", base-aware manifest link |
| Studio navigation | PASS | Enter the studio → `/app` dashboard rendered |
| Document workspace | PASS | `/app/documents` Library rendered |
| Nested-route hard refresh | PASS | `/app/models` served via `404.html` SPA fallback; Models screen rendered by `BrowserRouter basename` |
| PWA manifest + icons | PASS | `id`, `start_url`, `scope` = `/Frontend-Project-LOCALFLOW-AI-STUDIO/`; icon HTTP 200 |
| Service worker + caches | PASS | active scope = sub-path; `localflow-shell-v1` (4), `localflow-assets-v1` (36), `transformers-cache` (7) |
| Privacy before consent | PASS | 0 model/CDN requests; external hosts: none |
| Consent + live inference | PASS | 0 → 18 requests to `huggingface.co` / its CDN / `cdn.jsdelivr.net`; produced a 117-character rewrite |
| Offline reload + inference | PASS | with network cut, nested `/app` reload rendered and a 208-character offline AI rewrite completed from the Cache API |
| Console / page errors | PASS (with caveat) | 0 `pageerror`, 0 failed asset requests; 4 Chromium 404-status console notices from GitHub Pages' `404.html` SPA-fallback navigations (expected, not JS errors) |

The initial Linux CI run also surfaced two real publication defects invisible on
Windows: `.gitignore`'s `models/` pattern had excluded `src/features/models/`
from Git, and GitHub Pages needed explicit `build_type: workflow` enablement.
Both were fixed before the successful deployment.

## Why these results are trustworthy

- Every check writes its PASS/FAIL and detail line to `benchmarks/qa-manual.json`
  as it finishes, so a crash cannot silently erase history.
- Completion signals prefer ground truth (IndexedDB, Cache API, real downloads)
  over screen text where screen text would be ambiguous.
- Four full-run failures were caused by the *test driver*, not the app; each was
  root-caused and fixed in the driver, and the fixes are recorded in this file
  and in `scripts/manual-qa.mjs`.
- No metric in this report is invented. Where a number is derived rather than
  directly measured (e.g. WASM summary wall-time estimate in
  `PERFORMANCE.md`), it is labelled as such.
