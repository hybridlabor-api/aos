import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { agentParity, sourceAgents } from '../lib/agent-parity.mjs';

const root = path.resolve(import.meta.dirname, '..');
const touch = (f) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); };

test('every shipped agent has a committed OpenCode and Codex copy; picker agents are mode all', () => {
  for (const slug of sourceAgents(root)) {
    assert.ok(fs.existsSync(path.join(root, '.opencode', 'agents', `${slug}.md`)), `.opencode/agents/${slug}.md`);
    assert.ok(fs.existsSync(path.join(root, '.codex', 'agents', `${slug}.toml`)), `.codex/agents/${slug}.toml`);
  }
  for (const slug of ['godmode-ui-ux', 'godmode-engineering', 'godmode-media-eventtech', 'godmode-shipping']) {
    assert.match(fs.readFileSync(path.join(root, '.opencode', 'agents', `${slug}.md`), 'utf8'), /^mode: all$/m);
  }
});

test('parity reports missing, extra and stale copies with rm lines and deletes nothing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
  const stale = [path.join(home, '.opencode', 'agents', 'advisor.md'), path.join(home, '.codex', 'agents', 'architect.toml.bak'),
    path.join(home, '.codex', 'agents', 'Reviewer.md'), path.join(home, '.gemini', 'config', 'agents', 'Godmode_UI_UX.json')];
  stale.forEach(touch);
  touch(path.join(home, '.config', 'opencode', 'agents', 'architect.md'));
  touch(path.join(home, '.config', 'opencode', 'agents', 'master-session.md'));
  touch(path.join(home, '.config', 'opencode', 'agents', 'not-ours.md'));
  const r = agentParity({ home, root });
  assert.equal(r.harnesses.opencode.count, 3);
  assert.deepEqual(r.harnesses.opencode.extra, ['not-ours']);
  assert.ok(r.harnesses.opencode.missing.includes('advisor') && !r.harnesses.opencode.missing.includes('architect'));
  assert.deepEqual(r.stale.sort(), [...stale].sort());
  assert.equal(r.cleanup.length, 4);
  assert.ok(r.cleanup.every((c) => c.startsWith("rm -- '") && !c.includes(' -r')));
  assert.ok(stale.every((f) => fs.existsSync(f)));
});

test('aos doctor --parity exits 1 on a bare home and prints JSON', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-cli-'));
  const p = spawnSync(process.execPath, [path.join(root, 'bin', 'aos-doctor.mjs'), '--parity', '--json'], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
  assert.equal(p.status, 1);
  assert.equal(JSON.parse(p.stdout).harnesses.codex.count, 0);
});
