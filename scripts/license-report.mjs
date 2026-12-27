/**
 * Prints the licence of every production dependency (recursively) so the
 * project's licence posture can be reviewed and documented. Dev-only tooling
 * is excluded — only what ships to users matters.
 *
 * Usage: node scripts/license-report.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const modulesDir = path.join(root, 'node_modules');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const seen = new Map(); // name -> Set of licences

function readPackage(pkgDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

function walk(name, depth) {
  if (depth > 6 || seen.has(name)) return;
  const manifest = readPackage(path.join(modulesDir, name));
  if (!manifest) {
    seen.set(name, new Set(['(not found)']));
    return;
  }
  seen.set(name, new Set([manifest.license || manifest.licenses || 'UNKNOWN']));
  for (const dep of Object.keys(manifest.dependencies ?? {})) {
    walk(dep, depth + 1);
  }
}

// Production dependencies only (what ships in the bundle).
for (const name of Object.keys(pkg.dependencies ?? {})) {
  walk(name, 0);
}

const rows = [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
const tally = new Map();
for (const [, licences] of rows) {
  for (const licence of licences) tally.set(licence, (tally.get(licence) ?? 0) + 1);
}

console.log(`Production dependency tree: ${rows.length} packages\n`);
for (const [name, licences] of rows) {
  console.log(`${name.padEnd(42)} ${[...licences].join(', ')}`);
}
console.log('\nLicence tally:');
for (const [licence, count] of [...tally.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(4)}  ${licence}`);
}