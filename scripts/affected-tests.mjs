#!/usr/bin/env node
// Prints the test files a diff affects: changed test files that still exist,
// plus every test that names the basename of a changed file (any change, deletions too).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_FILE = /^tests\/.+\.test\.[cm]?[jt]s$/;

// Stem, not basename: CJS tests often require('../lib/x') without the extension.
export function selectTests({ changed, exists, mentions }) {
  const out = new Set();
  for (const file of changed) {
    if (TEST_FILE.test(file)) {
      if (exists(file)) out.add(file);
      continue;
    }
    for (const test of mentions(parse(file).name)) if (TEST_FILE.test(test)) out.add(test);
  }
  return [...out].sort();
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function changedFiles(base, head, cwd) {
  return git(['diff', '--no-renames', '--name-only', '-z', `${base}...${head}`], cwd).split('\0').filter(Boolean);
}

function mentionsOf(name, cwd) {
  try {
    return git(['grep', '-l', '-F', '-w', '-e', name, '--', 'tests'], cwd).split('\n').filter(Boolean);
  } catch (e) {
    if (e.status === 1) return []; // git grep exits 1 when nothing matches
    throw e;
  }
}

function parseArgs(argv) {
  const opts = { base: 'origin/main', head: 'HEAD' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (key !== '--base' && key !== '--head') throw new Error(`unknown argument: ${key}`);
    if (argv[i + 1] === undefined) throw new Error(`${key} needs a value`);
    opts[key.slice(2)] = argv[i + 1];
  }
  return opts;
}

function main(argv) {
  const { base, head } = parseArgs(argv);
  const cwd = process.cwd();
  const selected = selectTests({
    changed: changedFiles(base, head, cwd),
    exists: (file) => existsSync(resolve(cwd, file)),
    mentions: (name) => mentionsOf(name, cwd),
  });
  process.stdout.write(selected.map((f) => `${f}\n`).join(''));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`affected-tests: ${e.message}\n`);
    process.exit(2);
  }
}
