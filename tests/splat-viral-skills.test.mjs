// splat-to-video fetches only a pinned commit after a yes; viral-coach stays free of a real creator's persona.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (n) => readFileSync(new URL(`../skills/media-eventtech/${n}/SKILL.md`, import.meta.url), 'utf8');

test('splat-to-video: asks first, pins the commit, clones outside the skill folders', () => {
  const s = read('splat-to-video');
  assert.ok(s.indexOf('wait for a yes') < s.indexOf('git clone'));
  assert.match(s, /checkout --detach [0-9a-f]{40}/);
  assert.match(s, /git clone \S+ ~\/\.aos\/tools\//);
});

test('viral-coach: no real creator, no invented facts, no posting without GO', () => {
  const s = read('viral-coach');
  assert.doesNotMatch(s, /kallaway/i);
  assert.match(s, /Never invent results/);
  assert.match(s, /Posting needs the user's GO/);
});
