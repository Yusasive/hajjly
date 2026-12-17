#!/usr/bin/env node
// Guardrail for AC10 (PRD 7.1 / 12.1): Hajjly never holds traveller funds.
// Audits apps/web routes, components, and client code to ensure no screen,
// route, or field exposes a wallet, savings plan, stored value, balance, or top-up.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const FORBIDDEN_PATH = /(wallet|savings|stored[-_]?value|top[-_]?up|balance)/i;
const FORBIDDEN_CODE = /\b(wallet|wallets|savings|stored[_\s-]?value|stored[_\s-]?balance|wallet[_\s-]?balance|account[_\s-]?balance|top[_\s-]?up)\b/i;

const root = resolve(process.argv[2] ?? 'apps/web');
const scanDirs = ['app', 'components', 'lib'].map((d) => join(root, d));
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(p)) files.push(p);
  }
}

for (const d of scanDirs) walk(d);

const violations = [];
for (const file of files) {
  const rel = relative(process.cwd(), file);
  if (FORBIDDEN_PATH.test(rel)) {
    violations.push(`${rel}: forbidden route/file name`);
  }
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((raw, i) => {
    if (raw.includes('ac10-disclaimer')) return;
    const line = raw.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').trim();
    if (!line) return;
    const match = line.match(FORBIDDEN_CODE);
    if (match) {
      violations.push(`${rel}:${i + 1}: forbidden term "${match[0]}"`);
    }
  });
}

if (violations.length) {
  console.error('AC10 UI audit failed: Hajjly must have no screen or field for savings, wallet, stored balance, or top-ups (PRD 7.1).');
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}

console.log(`AC10 UI audit passed (${files.length} files scanned).`);
