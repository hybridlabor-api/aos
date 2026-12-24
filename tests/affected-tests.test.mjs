import test from 'node:test';
import assert from 'node:assert/strict';
import { selectTests, testsNamed } from '../scripts/affected-tests.mjs';
import { readFileSync, readdirSync } from 'node:fs';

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

test('a changed source file selects the tests named after its basename', () => {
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

test('a test file is matched by name, not by substring', () => {
  const files = ['tests/x.test.js', 'tests/x-y.test.mjs', 'tests/xy.test.js', 'tests/x.helpers.mjs'];
  assert.deepEqual(testsNamed('x', files), ['tests/x.test.js', 'tests/x-y.test.mjs']);
});

test('the lookup key is the file stem', () => {
  const asked = [];
  selectTests({
    changed: ['lib/tar-extract-args.js'],
    exists: () => false,
    mentions: (name) => (asked.push(name), []),
  });
  assert.deepEqual(asked, ['tar-extract-args']);
});

test('every test file is part of npm test', () => {
  const root = new URL('../', import.meta.url);
  const script = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).scripts.test.split(/\s+/);
  const missing = readdirSync(new URL('tests/', root)).filter((f) => /\.test\.[cm]?js$/.test(f) && !script.includes(`tests/${f}`));
  assert.deepEqual(missing, []);
});
