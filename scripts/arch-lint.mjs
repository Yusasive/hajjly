#!/usr/bin/env node
// Architecture principle 3: statuses change only through state machines.
// Fails if a Prisma update/updateMany/upsert sets `status`, or raw SQL updates a
// status column, anywhere except a *.state-machine.ts file. Specs are ignored.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'src';
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts') && !p.endsWith('.state-machine.ts')) files.push(p);
  }
})(root);

/** Returns the text inside the balanced parentheses that start at `open`. */
function argsFrom(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

const violations = [];
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const lineOf = (i) => src.slice(0, i).split('\n').length;

  for (const m of src.matchAll(/\.(update|updateMany|upsert)\s*\(/g)) {
    const args = argsFrom(src, m.index + m[0].length - 1);
    if (/\bstatus\s*:/.test(args)) violations.push(`${relative(process.cwd(), file)}:${lineOf(m.index)}  Prisma ${m[1]}() sets status`);
  }
  for (const m of src.matchAll(/UPDATE\s+"?\w+"?\s+SET\s[^;`]*?"?\bstatus"?\s*=/gi)) {
    violations.push(`${relative(process.cwd(), file)}:${lineOf(m.index)}  raw SQL sets status`);
  }
}

if (violations.length) {
  console.error('Architecture lint failed: statuses must change only in *.state-machine.ts (Architecture principle 3).');
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log(`Architecture lint passed (${files.length} files).`);
