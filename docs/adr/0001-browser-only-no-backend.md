# 1. Browser-only, no backend

- **Status:** Accepted
- **Date:** 2026-12

## Context

The product's core promise is that documents stay on the user's device. That
promise is only credible if there is no server that *could* receive them. A
backend would also mean accounts, keys, hosting costs, and a much larger attack
and privacy surface.

## Options considered

1. **Static browser app** — everything (parsing, inference, storage) runs client-side.
2. **Thin backend** — server stores files and proxies model calls.
3. **Hybrid** — optional server for large models, local by default.

## Decision

Option 1. The production output is a static bundle. There is no server runtime,
no database service, and no API keys.

## Consequences

- **Positive:** the privacy boundary is structural, not policy. The only network
  traffic is the app's own assets and deliberately chosen model downloads. No
  accounts, no keys, no hosting.
- **Positive:** the app can be hosted anywhere static files can be served, or run
  fully offline.
- **Negative:** inference is limited to what a browser can run — small models,
  shared GPU/memory with the page. This is accepted and stated honestly.
- **Negative:** no cross-device sync. Each device keeps its own local data.