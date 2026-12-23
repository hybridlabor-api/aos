import test from 'node:test';
import assert from 'node:assert/strict';
import { selectTests } from '../scripts/affected-tests.mjs';

const select = ({ changed, existing = [], mentionMap = {} }) =>
  selectTests({
    changed,
    exists: (f) => existing.includes(f),
    mentions: (name) => mentionMap[name] ?? [],
  });

test('a changed test file is selected only while it exists', () => {
  const out = select({
    changed: ['tests/a.test.mjs', 'tests/gone.test.js'],
    existing: ['tests/a.test.mjs'],
  });
  assert.deepEqual(out, ['tests/a.test.mjs']);
});

test('a changed source file selects the tests that name its basename', () => {
  const out = select({
    changed: ['scripts/fabric-engine.mjs'],
    mentionMap: { 'fabric-engine': ['tests/fabric-engine.test.mjs', 'tests/other.test.js'] },
  });
  assert.deepEqual(out, ['tests/fabric-engine.test.mjs', 'tests/other.test.js']);
});

test('non-test matches in tests/ (helpers, fixtures) are not selected', () => {
  const out = select({
    changed: ['lib/x.js'],
    mentionMap: { x: ['tests/helpers.mjs', 'tests/x.test.js'] },
  });
  assert.deepEqual(out, ['tests/x.test.js']);
});

test('results are deduplicated and sorted', () => {
  const out = select({
    changed: ['tests/b.test.js', 'lib/a.js', 'lib/c/a.js'],
    existing: ['tests/b.test.js'],
    mentionMap: { a: ['tests/b.test.js', 'tests/a.test.js'] },
  });
  assert.deepEqual(out, ['tests/a.test.js', 'tests/b.test.js']);
});

test('no changes select nothing', () => {
  assert.deepEqual(select({ changed: [] }), []);
});

test('the lookup key is the file stem, so extension-less requires match', () => {
  const asked = [];
  selectTests({
    changed: ['lib/tar-extract-args.js'],
    exists: () => false,
    mentions: (name) => (asked.push(name), []),
  });
  assert.deepEqual(asked, ['tar-extract-args']);
});
