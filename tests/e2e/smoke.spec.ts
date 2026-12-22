import { expect, test } from '@playwright/test';

/**
 * Smoke tests for the shipped UI. They run against the production build and
 * deliberately avoid anything that would download a model, so they stay fast
 * and offline-friendly. The headline guarantee they enforce: no route in the
 * final product renders a "Coming Soon" placeholder.
 */

const APP_ROUTES: Array<{ path: string; heading: RegExp }> = [
  { path: '/app', heading: /overview|dashboard|welcome/i },
  { path: '/app/documents', heading: /document/i },
  { path: '/app/chat', heading: /chat|question|ask/i },
  { path: '/app/writing', heading: /writing|rewrite/i },
  { path: '/app/compare', heading: /compare|difference/i },
  { path: '/app/meetings', heading: /meeting/i },
  { path: '/app/redaction', heading: /redaction|sensitive/i },
  { path: '/app/templates', heading: /template|prompt/i },
  { path: '/app/models', heading: /model/i },
  { path: '/app/jobs', heading: /queue|job|task/i },
  { path: '/app/performance', heading: /diagnostic|performance/i },
  { path: '/app/privacy', heading: /privacy|data/i },
  { path: '/app/settings', heading: /setting/i },
];

test('the landing page introduces the product and links into the studio', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/LocalFlow AI Studio/);
  await expect(page.locator('h1')).toContainText(/Your documents/i);

  const cta = page.locator('a[href="/app"]', { hasText: /open studio/i }).first();
  await expect(cta).toBeVisible();

  await cta.click();
  await expect(page).toHaveURL(/\/app\/?$/);
});

test.describe('every app route renders a real screen', () => {
  for (const route of APP_ROUTES) {
    test(`${route.path} has no placeholder and shows its shell`, async ({ page }) => {
      await page.goto(route.path);

      // The persistent app shell is present on every authenticated route.
      await expect(page.locator('aside', { hasText: 'LocalFlow' })).toBeVisible();

      // The final product must never show a placeholder screen.
      await expect(page.locator('body')).not.toContainText(/coming soon/i);
    });
  }
});

test('unknown app routes fall back to the overview', async ({ page }) => {
  await page.goto('/app/this-does-not-exist');
  await expect(page).toHaveURL(/\/app\/?$/);
});

test('unknown top-level routes fall back to the landing page', async ({ page }) => {
  await page.goto('/nope');
  await expect(page).toHaveURL(/\/$/);
});

test('the command palette opens from the keyboard and navigates', async ({ page }) => {
  await page.goto('/app');

  // Wait for React to mount before using the global shortcut. `goto` resolves
  // on the load event, which can fire before the app has attached its
  // keydown listener; the sidebar trigger only exists once it has.
  await expect(page.getByRole('button', { name: /search or jump to/i })).toBeVisible();

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();

  await palette.getByLabel('Search screens').fill('redaction');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/app\/redaction$/);
  await expect(page.locator('body')).not.toContainText(/coming soon/i);
});