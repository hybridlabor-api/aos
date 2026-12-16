// Drift guard (F-7): the hook's local pre-filter patterns must stay textually
// identical to the daemon's DENY_PATTERNS. Extracts each regex literal as a
// source+flags tuple from both files' DENY_PATTERNS blocks and asserts
// equality — changing either side alone (or dropping a flag like /i) fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function denyPatterns(rel) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  const start = text.indexOf('const DENY_PATTERNS = [');
  assert.notEqual(start, -1, `${rel}: DENY_PATTERNS block not found`);
  const blockStart = text.indexOf('[', start);
  const blockEnd = text.indexOf('\n];', blockStart);
  assert.notEqual(blockEnd, -1, `${rel}: DENY_PATTERNS block not terminated`);
  const block = text.slice(blockStart + 1, blockEnd);
  const patterns = [];
  let i = 0;
  while (i < block.length) {
    if (block.startsWith('//', i)) { // line comment inside the block
      const e = block.indexOf('\n', i);
      i = e < 0 ? block.length : e + 1;
      continue;
    }
    if (block[i] !== '/') { i++; continue; }
    // Regex literal: scan to the closing unescaped '/' outside a char class.
    let j = i + 1;
    let inClass = false;
    while (j < block.length) {
      const c = block[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) break;
      j++;
    }
    assert.ok(j < block.length, `${rel}: unterminated regex literal in DENY_PATTERNS`);
    let k = j + 1;
    while (k < block.length && /[a-z]/.test(block[k])) k++; // flags
    patterns.push({ source: block.slice(i + 1, j), flags: block.slice(j + 1, k) });
    i = k;
  }
  return patterns;
}

test('hook pre-filter DENY_PATTERNS source+flags are identical to the daemon DENY_PATTERNS', () => {
  const daemon = denyPatterns('.claude/hooks/go-gate-daemon.mjs');
  const hook = denyPatterns('.claude/hooks/go-gate-hook.mjs');
  assert.equal(daemon.length, 6, `daemon DENY_PATTERNS should have 6 patterns, got ${daemon.length}`);
  assert.deepEqual(hook, daemon);
});
