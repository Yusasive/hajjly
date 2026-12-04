#!/usr/bin/env node
// Guardrail for PRD 7.1 / TRD 4.4: Hajjly never holds traveller funds.
// Fails if any model, enum, field or enum value in the Prisma schema names a
// wallet, balance, savings, stored value or top-up concept. Comments are ignored.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FORBIDDEN = /(wallet|balance|savings|stored_?value|top_?up)/i;
const file = resolve(process.argv[2] ?? 'apps/api/prisma/schema.prisma');
const lines = readFileSync(file, 'utf8').split('\n');

const violations = [];
let block = null; // 'model' | 'enum' | 'other'

lines.forEach((raw, i) => {
  const line = raw.replace(/\/\/.*$/, '').trim();
  if (!line) return;

  const open = line.match(/^(model|enum|type|view|generator|datasource)\s+(\w+)\s*\{/);
  if (open) {
    block = open[1] === 'model' || open[1] === 'enum' || open[1] === 'view' || open[1] === 'type' ? open[1] : 'other';
    if (block !== 'other' && FORBIDDEN.test(open[2])) violations.push({ line: i + 1, name: open[2] });
    return;
  }
  if (line === '}') {
    block = null;
    return;
  }
  if (!block || block === 'other' || line.startsWith('@@')) return;

  const name = line.split(/\s+/)[0];
  if (name && FORBIDDEN.test(name)) violations.push({ line: i + 1, name });
  // @map / @@map names count too
  for (const m of line.matchAll(/@map\("([^"]+)"\)/g)) {
    if (FORBIDDEN.test(m[1])) violations.push({ line: i + 1, name: m[1] });
  }
});

if (violations.length) {
  console.error(`Schema lint failed: ${file}`);
  console.error('Hajjly must not model wallets, balances, savings, stored value or top-ups (PRD 7.1).');
  for (const v of violations) console.error(`  line ${v.line}: ${v.name}`);
  process.exit(1);
}
console.log(`Schema lint passed: ${file}`);
