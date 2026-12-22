# 5. Explicit, versioned Dexie schema

- **Status:** Accepted
- **Date:** 2026-12

## Context

IndexedDB schemas are easy to drift: adding a field or index ad hoc leads to
silent migrations failures and corrupted user data. Because all user content
lives locally, a broken migration is data loss with no server to restore from.

## Decision

`src/core/storage/database.ts` declares the schema **explicitly per version**:

- Version 1: `documents`, `summaries`.
- Version 2: adds `templates`, `conversations`, `meetings`, `ragIndexes`,
  `drafts`, `jobs`.

Every table, index and unique constraint is written out in each version block.
Repositories are the only code that touches tables, and untrusted shapes are
validated with Zod at the boundary.

## Consequences

- **Positive:** a schema change is a deliberate, reviewable decision, not a
  surprise.
- **Positive:** upgrades are testable; the shape of stored data is known.
- **Negative:** every change requires bumping the version and restating the
  stores. Accepted — that friction is the point.