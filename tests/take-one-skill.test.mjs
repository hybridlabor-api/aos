// take-one, adapted from an outside source: the pages and scripts it names exist, it stays vendor-neutral, and its scripts stay on this machine and in their own folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../skills/media-eventtech/take-one/', import.meta.url));
const read = (f) => readFileSync(join(skill, f), 'utf8');
const files = readdirSync(skill, { recursive: true }).filter((f) => extname(f) && !f.startsWith('LICENSES'));
const docs = files.filter((f) => f.endsWith('.md'));
const scripts = files.filter((f) => /\.(mjs|js|py|sh|swift|html)$/.test(f));

test('take-one: the style table and the style files match', () => {
  const listed = [...read('SKILL.md').matchAll(/^\| [^|]+ \| `([a-z-]+\.md)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), readdirSync(join(skill, 'references', 'styles')).sort());
});

test('take-one: every page and script it names is shipped', () => {
  for (const f of docs) {
    for (const [ref] of read(f).matchAll(/\b(?:references\/[a-z/-]+\.md|scripts\/[a-zA-Z/-]+\.(?:mjs|js|py|sh|swift))\b/g)) {
      assert.ok(existsSync(join(skill, ref)), `${f} names ${ref}`);
    }
  }
});

test('take-one: no AI vendor, model or affiliate link in the pages or scripts', () => {
  const vendor = /\b(?:Claude(?! ?Animation ?Base)|Codex|ChatGPT|Opus|Sonnet|Higgsfield|Seedance|Kling|Nano Banana|Midjourney|Suno|ElevenLabs)\b|\?fpr=|affiliate link/;
  for (const f of [...docs, ...scripts]) assert.doesNotMatch(read(f), vendor, f);
});

test('take-one: publishing waits for GO', () => {
  assert.match(read('SKILL.md'), /Publishing waits for GO/);
  assert.match(read('references/captions.md'), /explicit GO/);
});

test('take-one: servers bind to this computer only', () => {
  for (const f of scripts) {
    const src = read(f);
    assert.doesNotMatch(src, /0\.0\.0\.0/, f);
    for (const [call] of src.matchAll(/\.listen\([^)]*/g)) assert.match(call, /127\.0\.0\.1/, `${f}: ${call}`);
  }
});

test('take-one: a recursive delete only hits a folder the script made with mktemp', () => {
  for (const f of docs) assert.doesNotMatch(read(f), /rm -r/, f);
  for (const f of scripts) {
    const src = read(f);
    for (const [, v] of src.matchAll(/rm -rf "\$(\w+)"/g)) assert.match(src, new RegExp(`\\b${v}=\\$\\(mktemp -d`), `${f}: ${v}`);
    for (const [, v] of src.matchAll(/rmSync\((\w+)/g)) assert.match(src, new RegExp(`\\b${v} = fs\\.mkdtempSync\\(`), `${f}: ${v}`);
    assert.equal(src.match(/rm -rf(?! "\$\w+")/g), null, f);
  }
});

test('take-one: review-pack refuses a folder that already holds files, also an earlier pack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'take-one-test-'));
  try {
    const cut = join(dir, 'cut.mp4'), kept = join(dir, 'WORDS-AND-SOUND.md');
    writeFileSync(cut, ''); writeFileSync(kept, 'filled in');
    const r = spawnSync('bash', [join(skill, 'scripts', 'review-pack.sh'), cut, dir], { encoding: 'utf8' });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(readFileSync(kept, 'utf8'), 'filled in');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('take-one: all scripts parse', () => {
  for (const f of scripts.filter((s) => /\.(mjs|js|sh)$/.test(s))) {
    const [cmd, flag] = f.endsWith('.sh') ? ['bash', '-n'] : [process.execPath, '--check'];
    const r = spawnSync(cmd, [flag, join(skill, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});
