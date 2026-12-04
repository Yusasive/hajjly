#!/usr/bin/env node
// TRD 12.2: traveller routes ship at most 170 KB of gzipped JavaScript on first load.
// Staff and operator routes are exempt (their bundles never load on traveller pages).
// Run after `next build`: node scripts/bundle-budget.mjs apps/web
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 170;
const EXEMPT = /^\/(operator|staff)(\/|$)/;
const webDir = process.argv[2] ?? 'apps/web';
const next = join(webDir, '.next');
const manifestPath = join(next, 'app-build-manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`No build found at ${manifestPath}. Run next build first.`);
  process.exit(1);
}

const { pages } = JSON.parse(readFileSync(manifestPath, 'utf8'));
const sizeCache = new Map();
const gz = (file) => {
  if (!sizeCache.has(file)) sizeCache.set(file, gzipSync(readFileSync(join(next, file))).length);
  return sizeCache.get(file);
};

const rows = [];
for (const [entry, files] of Object.entries(pages)) {
  if (!entry.endsWith('/page')) continue;
  const route = entry.replace(/\/page$/, '') || '/';
  const kb = files.filter((f) => f.endsWith('.js')).reduce((sum, f) => sum + gz(f), 0) / 1024;
  rows.push({ route, kb, exempt: EXEMPT.test(route) });
}

let failed = false;
for (const r of rows.sort((a, b) => b.kb - a.kb)) {
  const over = !r.exempt && r.kb > BUDGET_KB;
  failed ||= over;
  console.log(`${over ? 'FAIL' : ' ok '}  ${r.kb.toFixed(1).padStart(6)} KB  ${r.route}${r.exempt ? '  (exempt)' : ''}`);
}
if (failed) {
  console.error(`\nTraveller route over the ${BUDGET_KB} KB gzipped JavaScript budget (TRD 12.2).`);
  process.exit(1);
}
console.log(`\nAll traveller routes within ${BUDGET_KB} KB.`);
