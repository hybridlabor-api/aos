import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import profile from '../lib/v5/profile.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'aos-skills.mjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-skills-cli-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));

function writeSkill(dir, name) {
  const skill = path.join(dir, name);
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: test\n---\n');
}

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('status --json reports settings and read-only skill counts', () => {
  profile.writeSettings(home, { skillLibrary: 'smart', skillGroups: ['library'] });
  writeSkill(path.join(home, '.agents', 'skills'), 'first');
  writeSkill(path.join(home, '.agents', 'skills'), 'second');
  writeSkill(path.join(home, '.claude', 'skills'), 'only-one');
  writeSkill(path.join(home, '.aos', 'library', 'skills'), 'library-skill');

  const result = run(['status', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.ok, true);
  assert.equal(data.mode, 'smart');
  assert.deepEqual(data.groups, ['library']);
  assert.equal(data.installed, 2);
  assert.equal(data.library, 1);
  assert.equal(data.tokens, 125);
  assert.ok(data.availableGroups.includes('library'));
});

test('unsupported commands return one JSON error object', () => {
  const result = run(['lean', '--json']);
  assert.notEqual(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { ok: false, error: 'usage: aos-skills status --json' });
});
