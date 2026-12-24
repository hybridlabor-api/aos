// The two skills adapted from outside sources: every listed guide or job exists, and nothing tells an unattended run to publish.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skills = fileURLToPath(new URL('../skills/', import.meta.url));
const social = join(skills, 'media-eventtech', 'social-media');
const night = join(skills, 'global_config', 'nightshift');
const read = (...p) => readFileSync(join(...p), 'utf8');
const mdFiles = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.md'));

test('social-media: the guide table and the guide folders match', () => {
  const table = read(social, 'SKILL.md').split('## Guides')[1].split('\n## ')[0];
  const listed = table.split('\n').filter((l) => l.startsWith('| ')).slice(1)
    .flatMap((l) => l.split('|')[2].split(',').map((s) => s.trim()));
  const shipped = readdirSync(join(social, 'references'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'tools').map((d) => d.name);
  assert.deepEqual(listed.sort(), shipped.sort());
  for (const g of shipped) assert.ok(existsSync(join(social, 'references', g, 'guide.md')), g);
});

test('social-media: no hidden second skill and no tie to one scheduler vendor', () => {
  for (const f of mdFiles(social)) {
    if (f !== 'SKILL.md') assert.ok(!f.endsWith('SKILL.md'), f);
    assert.doesNotMatch(read(social, f), /woopsocial/i, f);
  }
});

test('nightshift: the job table and the job files match', () => {
  const listed = [...read(night, 'SKILL.md').matchAll(/^\| `([a-z-]+)` \| [A-Z]/gm)].map((m) => m[1])
    .filter((j) => existsSync(join(night, 'references', 'jobs', `${j}.md`)));
  const shipped = readdirSync(join(night, 'references', 'jobs')).filter((f) => !f.startsWith('_')).map((f) => f.slice(0, -3));
  assert.deepEqual(listed.sort(), shipped.sort());
});

test('nightshift: no job pushes, opens a PR, stashes or skips permission prompts', () => {
  for (const f of mdFiles(night)) {
    assert.doesNotMatch(read(night, f), /git push|gh pr (create|merge)|git stash|--dangerously|--yolo|security-advisories/, f);
  }
  assert.match(read(night, 'references', 'jobs', '_common.md'), /Stop at the commit/);
});
