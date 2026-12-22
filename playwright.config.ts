import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the production build served by `vite preview`,
 * which is the closest thing to the shipped app. The suite deliberately avoids
 * anything that would download a model: it verifies navigation, rendering and
 * the absence of placeholder screens. Real inference is covered separately.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  use: {
    // A dedicated port (not the vite default 4173) so a preview server from an
    // unrelated project on this machine can never be mistaken for ours.
    baseURL: 'http://localhost:4317',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // The smoke suite targets the UI, not the offline shell. Blocking the
    // service worker keeps runs deterministic; the worker itself is verified
    // by the production build and the PWA checks in the docs.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --port 4317 --strictPort',
    url: 'http://localhost:4317',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: 'ignore',
  },
});