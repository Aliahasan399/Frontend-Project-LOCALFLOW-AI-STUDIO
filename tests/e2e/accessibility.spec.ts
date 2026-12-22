import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * Accessibility smoke checks with axe-core.
 *
 * Scope is deliberately limited to *serious* and *critical* violations — the
 * ones that actually block or harm users. Minor/moderate advisories are
 * reported but not failed, so the suite stays a useful gate rather than a
 * style nitpicker.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const axeScript = fs.readFileSync(
  path.resolve(here, '../../node_modules/axe-core/axe.min.js'),
  'utf-8',
);

interface AxeNode {
  target: Array<string>;
  html: string;
}

interface AxeViolation {
  id: string;
  impact?: string;
  help: string;
  nodes: AxeNode[];
}

const ROUTES = ['/', '/app', '/app/documents', '/app/models', '/app/settings'];

for (const route of ROUTES) {
  test(`${route} has no serious or critical a11y violations`, async ({ page }) => {
    await page.goto(route);
    // Let lazy routes and any data-loading settle.
    await page.waitForLoadState('networkidle');

    await page.addScriptTag({ content: axeScript });

    const violations = await page.evaluate(async () => {
      const runner = (window as unknown as { axe: { run: (el: Document) => Promise<{ violations: AxeViolation[] }> } }).axe;
      const results = await runner.run(document);
      return results.violations;
    });

    const blocking = violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );

    const detail = blocking.map((v) => {
      const targets = v.nodes
        .slice(0, 4)
        .map((n) => `      - ${n.target.join(' ')} :: ${n.html.slice(0, 120)}`)
        .join('\n');
      return `  ${v.id} (${v.impact}): ${v.help} — ${v.nodes.length} node(s)\n${targets}`;
    });

    expect(
      detail,
      `Serious/critical a11y violations on ${route}:\n${detail.join('\n')}`,
    ).toHaveLength(0);
  });
}