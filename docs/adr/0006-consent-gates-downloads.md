# 6. Consent is the only trigger for a model download

- **Status:** Accepted
- **Date:** 2026-12

## Context

The app's single most sensitive action is fetching model weights from the
network. Doing that implicitly — on page load, on first click, or "to be helpful"
— would violate the privacy promise and surprise the user with a multi-hundred
megabyte download.

## Decision

A model download begins **only** on the explicit **Download & Load Model** click
in `ModelConsentDialog`. Concretely:

- Opening the Models page, opening the dialog, or clicking **Summarise** never
  fetches anything.
- Consent is recorded per model **and** per terms edition (`TERMS_VERSION`), so a
  future change to what the download means forces a fresh decision.
- Consent is revocable, and the cache can be purged from the Model Manager.
- The dialog states the size, licence, and that this is "the only step that uses
  your internet connection."

## Consequences

- **Positive:** the network boundary is user-controlled and obvious.
- **Positive:** no accidental downloads; the user always knows why a request is
  happening.
- **Negative:** first use requires one deliberate click and a connection. This is
  the intended trade.
- **Note:** the automated inference-verification harness pre-seeds consent in an
  isolated browser profile so it can run unattended. That is a test fixture; the
  gate is still enforced for real users and is unit-tested.