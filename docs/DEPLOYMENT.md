# Deployment Guide

LocalFlow AI Studio builds to a **static bundle** — there is no server runtime,
no environment variables and no secrets. Any host that can serve files can host
the app. This guide covers the common targets and the two things that actually
matter for an SPA: the base path and the deep-link fallback.

## Build

```bash
npm ci
npm run build        # outputs dist/
```

The output is fully static: `index.html`, hashed `assets/`, `sw.js`,
`manifest.webmanifest`, and `icons/`.

## Option A — Hosts with SPA rewrites (recommended, zero config)

Netlify, Vercel, Cloudflare Pages and similar all support "single-page app"
rewrite rules. Deploy with:

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| SPA rewrite | all paths → `/index.html` (200) |

That is the whole configuration. Deep links (`/app/documents`, `/app/models`,
…) resolve because the host rewrites unknown paths to the app, and the app uses
`BrowserRouter` at the root path.

**Netlify example:** a `netlify.toml` in the repo root:

```toml
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

## Option B — GitHub Pages (project sub-path)

GitHub Pages serves project sites under `/<repo-name>/` and has no rewrite
engine, so two adjustments are needed. Neither requires application code
changes:

1. **Build with the sub-path base** so asset URLs resolve:

   ```bash
   npm run build -- --base=/Frontend-Project-LOCALFLOW-AI-STUDIO/
   ```

2. **Add the SPA fallback** — GitHub Pages serves `404.html` for unknown
   paths, so copy the app entry there:

   ```bash
   cp dist/index.html dist/404.html
   ```

   With `base` set, `BrowserRouter` strips the `/Frontend-Project-…` prefix and
   routes correctly even when the HTML was served from a deep path.

Deploy `dist/` with the official action or `ghp-import`/`git subtree`:

```yaml
# .github/workflows/deploy.yml (prepare-only example; nothing here runs unless you add it)
name: Deploy
on:
  push:
    branches: [main]
permissions:
  pages: write
  id-token: write
jobs:
  deploy:
    environment:
      name: github-pages
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run build -- --base=/Frontend-Project-LOCALFLOW-AI-STUDIO/
      - run: cp dist/index.html dist/404.html
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - uses: actions/deploy-pages@v4
```

### GitHub Pages caveats (stated honestly)

- **HTTPS only** — Pages is HTTPS, which the app requires for the Cache API,
  service workers and WebGPU probes.
- **Service worker scope & precache** — registration is base-aware
  (`import.meta.env.BASE_URL`), and `public/sw.js` derives its shell URLs from
  `self.registration.scope`, so install precaching and offline navigation work
  on `/<repo>/` as well as at root.
- **Manifest `start_url`, `id`, `scope` and icons** — the build rewrites
  root-relative manifest paths using the configured Vite `base`
  (`baseAwareManifest` plugin in `vite.config.ts`), so an installed shortcut
  opens the deployed sub-path rather than the domain root. Root-domain deploys
  keep `/` unchanged.
- **React Router `basename`** — `<BrowserRouter>` uses `import.meta.env.BASE_URL`,
  so nested routes match on both root and sub-path deploys.
- **Automated deployment** — this repository includes
  `.github/workflows/deploy-pages.yml`, which builds with the Pages base path,
  creates `dist/404.html` from `dist/index.html`, and deploys via
  `actions/deploy-pages@v4` on every push to `main` (or manual dispatch).
- **First-run model download** needs internet; after consent, everything is
  local (see SECURITY.md).

## Option C — Any static file server (S3, nginx, Caddy, Azure Static Web Apps)

Serve `dist/` with a rewrite of unknown paths to `/index.html`:

- **nginx:** `try_files $uri /index.html;`
- **Caddy:** `try_files {path} /index.html`
- **S3 + CloudFront:** custom error response 404 → `/index.html` (200… or 403
  with the object set), plus invalidation after deploys.

## What deliberately does *not* need configuring

- **No COOP/COEP headers.** The app runs single-threaded (`asyncify`) WASM, so
  it needs no cross-origin isolation. Adding COOP/COEP would only restrict
  cross-origin loading for no benefit here (ADR-0003 / PERFORMANCE.md).
- **No CORS configuration.** The app never calls another API. Model downloads
  go to Hugging Face, which serves permissive CORS.
- **No environment variables.** Nothing is read from the environment at build
  or run time.

## Published deployment record (v1.0.0)

- **Live URL:** https://aliahasan399.github.io/Frontend-Project-LOCALFLOW-AI-STUDIO/
- **Pages source:** GitHub Actions (`build_type: workflow`), HTTPS enforced.
- **Workflow:** `.github/workflows/deploy-pages.yml` (`Deploy to GitHub Pages`).
- **Successful deployment run:** `52130586183` on commit `4c9dce2`
  (`build` ✓, `deploy` ✓). The v1.0.0 release tag remains on `f7098a0`;
  `e23821a` and `4c9dce2` are deployment-only follow-ups (base-aware PWA and
  the `.gitignore` fix caught by Linux CI).
- **Build command used:** `npm run build -- --base=/Frontend-Project-LOCALFLOW-AI-STUDIO/`
  plus `dist/index.html` copied to `dist/404.html` for SPA fallback.
- **Sub-path PWA handling:** Vite rewrites `index.html` asset URLs; the
  `baseAwareManifest` plugin rewrites `manifest.webmanifest` `id`,
  `start_url`, `scope` and icons; `public/sw.js` derives its shell URLs from
  `self.registration.scope`; `<BrowserRouter basename={import.meta.env.BASE_URL}>`
  matches nested routes on the sub-path.

## Post-deploy smoke test

1. Open the site → landing page renders.
2. Open the studio → dashboard renders; sidebar navigation works.
3. Hard-refresh a deep link (e.g. `/app/models`) → no 404 (validates the SPA
   fallback).
4. DevTools → Application → Service Workers → registered (production builds).
5. Network tab → confirm no requests leave the machine except the model host
   after a consented download.