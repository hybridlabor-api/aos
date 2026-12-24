// splat-to-video fetches only a pinned commit after a yes; viral-coach stays free of a real creator's persona; rig-2d refuses a broken file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (n) => readFileSync(new URL(`../skills/media-eventtech/${n}/SKILL.md`, import.meta.url), 'utf8');

test('splat-to-video: asks first, pins the commit, clones outside the skill folders', () => {
  const s = read('splat-to-video');
  assert.ok(s.indexOf('wait for a yes') < s.indexOf('git clone'));
  assert.match(s, /checkout --detach [0-9a-f]{40}/);
  assert.match(s, /git clone \S+ ~\/\.aos\/tools\//);
});

test('viral-coach: no real creator, no invented facts, no posting without GO', () => {
  const s = read('viral-coach');
  const book = readFileSync(new URL('../skills/media-eventtech/viral-coach/references/playbook.md', import.meta.url), 'utf8');
  assert.doesNotMatch(book, /kallaway/i);
  for (const [, n] of s.matchAll(/§(\d+)/g)) assert.match(book, new RegExp(`^## ${n}\\. `, 'm'), `section ${n}`);
  assert.doesNotMatch(s, /kallaway/i);
  assert.match(s, /Never invent results/);
  assert.match(s, /Posting needs the user's GO/);
});

test('rig-2d: starts rigby from a clone, and its script refuses a broken project', () => {
  assert.doesNotMatch(read('rig-2d'), /`npx rigby/);
  const dir = mkdtempSync(join(tmpdir(), 'rig-2d-test-'));
  const script = fileURLToPath(new URL('../skills/media-eventtech/rig-2d/scripts/rigby_file.py', import.meta.url));
  const check = (bone) => {
    const f = join(dir, 'project.json');
    writeFileSync(f, JSON.stringify({ format: 'rigby-snapshot/1', name: 't', bones: [{ name: 'root' }], slots: [{ name: 's', bone }], images: [], animations: [] }));
    return spawnSync('python3', [script, 'pack', dir, join(dir, `${bone}.rigby`)], { encoding: 'utf8' });
  };
  try {
    const good = check(0), bad = check(99);
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('watch-video: does not delete folders it did not make, and loads no cookies', () => {
  assert.match(read('watch-video'), /Never sign in, load browser cookies/);
  const dir = mkdtempSync(join(tmpdir(), 'watch-video-test-'));
  const script = fileURLToPath(new URL('../skills/media-eventtech/watch-video/scripts/sample_frames.py', import.meta.url));
  try {
    mkdirSync(join(dir, 'scenes'));
    writeFileSync(join(dir, 'scenes', 'mine.txt'), 'keep');
    writeFileSync(join(dir, 'v.mp4'), '');
    const r = spawnSync('python3', [script, join(dir, 'v.mp4'), '--output-dir', dir], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.ok(existsSync(join(dir, 'scenes', 'mine.txt')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
