#!/usr/bin/env node
// S1 Guardrail (TRD 14.3): enforce expand-then-contract zero-downtime migrations.
// Fails if any SQL migration contains DROP TABLE, DROP COLUMN, or ALTER COLUMN ... TYPE
// unless the file explicitly includes `-- allow-destructive`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const DESTRUCTIVE = /\b(DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+COLUMN\s+"?\w+"?\s+SET\s+DATA\s+TYPE|ALTER\s+COLUMN\s+"?\w+"?\s+TYPE)\b/i;
const root = resolve(process.argv[2] ?? 'apps/api/prisma/migrations');

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.sql')) files.push(p);
  }
})(root);

const violations = [];
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  if (src.includes('-- allow-destructive')) continue;
  src.split('\n').forEach((raw, i) => {
    const line = raw.replace(/--.*$/, '').trim();
    if (!line) return;
    const match = line.match(DESTRUCTIVE);
    if (match) violations.push(`${relative(process.cwd(), file)}:${i + 1}: destructive SQL "${match[0]}" (add "-- allow-destructive" after contract phase verification)`);
  });
}

if (violations.length) {
  console.error('Migration lint failed: destructive DDL breaks zero-downtime rollouts (TRD 14.3).');
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}

console.log(`Migration lint passed (${files.length} migration files checked).`);
