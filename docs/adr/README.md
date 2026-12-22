# Architecture Decision Records

Each ADR captures one significant decision: the context, the options considered,
the decision, and the consequences. They are numbered and append-only — a
superseding decision gets a new number and links back.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-browser-only-no-backend.md) | Browser-only, no backend | Accepted |
| [0002](0002-parsing-and-inference-in-workers.md) | Parsing and inference run in dedicated workers | Accepted |
| [0003](0003-hand-written-service-worker.md) | Hand-written service worker instead of Workbox | Accepted |
| [0004](0004-deterministic-logic-where-honest.md) | Deterministic logic for compare, meetings, redaction | Accepted |
| [0005](0005-explicit-dexie-versioning.md) | Explicit, versioned Dexie schema | Accepted |
| [0006](0006-consent-gates-downloads.md) | Consent is the only trigger for a model download | Accepted |