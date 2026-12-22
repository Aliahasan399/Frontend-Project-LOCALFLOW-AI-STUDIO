# 4. Deterministic logic for compare, meetings, redaction

- **Status:** Accepted
- **Date:** 2026-12

## Context

A local 360M model is good at some things and unreliable at others. The product
standard agreed for this build was: **use the model where it genuinely serves,
and deterministic logic where that is more honest.** Fabricating a confident
answer from a small model is worse than admitting a limit.

## Decision

Three features are intentionally **not** model-driven:

- **Comparison** — a word-level LCS diff (`core/documents/comparison.ts`) runs
  first and is the source of truth. The model may *explain* the diff; it never
  replaces it. Inputs are capped (4M cells) with a prefix/suffix trim; beyond the
  cap the middle is shown as a wholesale replacement rather than inventing matches.
- **Meeting extraction** — a strict line format with a defensive parser. Owners
  and deadlines stay `null` when the notes did not state them. A deterministic
  heuristic runs when inference is unavailable. The parser never invents a person
  or a date.
- **Redaction** — pattern detection with mandatory review-before-apply. The UI
  states that regex cannot find everything, so it is an aid, not a guarantee.

## Consequences

- **Positive:** these features behave identically on every machine and never
  hallucinate a name, date, or "difference" that is not there.
- **Positive:** they work even with no model downloaded.
- **Negative:** less "magic" than a pure-LLM approach. Accepted deliberately —
  the brief prioritised honesty over spectacle.
- The model is still used where it adds real value: summarisation style,
  rewriting, grounded Q&A, and explaining a diff.