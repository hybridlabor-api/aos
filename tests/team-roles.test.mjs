import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { checkModelNames } from '../scripts/validate-skills.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'team-roles-home-'));
process.env.HOME = tmpHome;
process.env.USERPROFILE = tmpHome;
test.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

const { parseAgentsMd } = require('../installer.js');
const { BLOCK: ROUTING_BLOCK } = require('../lib/routing-rules.js');

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, 'persona has a closed frontmatter block');
  const map = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (kv) map[kv[1]] = kv[2];
  }
  return { keys: Object.keys(map), map };
}

test('scout.md and tester.md exist with valid frontmatter, <= 80 lines, and no fixed model names', () => {
  for (const slug of ['scout', 'tester']) {
    const file = path.join(ROOT, '.claude', 'agents', `${slug}.md`);
    assert.ok(fs.existsSync(file), `${slug}.md exists`);
    const text = fs.readFileSync(file, 'utf8');
    const fm = frontmatter(text);
    assert.equal(fm.map.name, slug);
    assert.ok(fm.map.description && fm.map.description.length > 10);
    assert.ok(!/^allowed-tools:/m.test(text), `${slug}: no allowed-tools frontmatter`);
    assert.ok(!/mcp__/.test(text), `${slug}: no hard-coded mcp__ tool ids`);
    assert.ok(text.split('\n').length <= 80, `${slug}: <= 80 lines`);
    assert.deepEqual(checkModelNames(text), [], `${slug}: no fixed model names`);
  }
});

test('scout.md is read-only with DONE <task-id> sentinel and worktree guard', () => {
  const text = fs.readFileSync(path.join(ROOT, '.claude', 'agents', 'scout.md'), 'utf8');
  const fm = frontmatter(text);
  assert.equal(fm.map.tools, '[Read, Grep, Glob]');
  assert.match(text, /read-only/i);
  assert.match(text, /DONE <task-id>/);
  assert.match(text, /git rev-parse --git-dir/);
  assert.match(text, /aos-router test scout --json/);
  assert.match(text, /Never invoke other agents/);
});

test('tester.md is black-box, never edits product code, skipped != pass, DONE <task-id> <commit>', () => {
  const text = fs.readFileSync(path.join(ROOT, '.claude', 'agents', 'tester.md'), 'utf8');
  const fm = frontmatter(text);
  assert.equal(fm.map.tools, undefined, 'tester has no read-only tools restriction');
  assert.match(text, /Never edit product code/i);
  assert.match(text, /test-<task-id>/);
  assert.match(text, /Skipped is not pass/i);
  assert.match(text, /DONE <task-id> <commit>/);
  assert.match(text, /git rev-parse --git-dir/);
  assert.match(text, /routed via `reviewer`/);
  assert.match(text, /exact commit SHA/i);
  assert.match(text, /Never invoke other agents/);
});

test('scout and tester are registered in .agents/AGENTS.md and parsed by installer', () => {
  const text = fs.readFileSync(path.join(ROOT, '.agents', 'AGENTS.md'), 'utf8');
  assert.deepEqual(checkModelNames(text), [], '.agents/AGENTS.md has no fixed model names');
  const parsed = parseAgentsMd(text);
  const bySlug = new Map(parsed.map((a) => [a.name.toLowerCase().replace(/_/g, '-'), a]));
  for (const slug of ['scout', 'tester']) {
    assert.ok(bySlug.has(slug), `${slug} parsed from .agents/AGENTS.md`);
    assert.ok(bySlug.get(slug).role && bySlug.get(slug).role.length > 20, `${slug} has a real Role line`);
  }
  assert.match(text, /Dual-pass merge gate:/);
  assert.match(text, /Two-fix failure cap:/);
});

test('routing-rules BLOCK instructs aos-router lookup without model names', () => {
  assert.match(ROUTING_BLOCK, /aos-router test <role> --json/);
  assert.match(ROUTING_BLOCK, /route `tester` via `reviewer`/);
  assert.deepEqual(checkModelNames(ROUTING_BLOCK), []);
});

test('fabric-swarm, fabric-graph, factory, and factory-watchdog carry T2/T5/T6/T8/T9/T10 rules', () => {
  const swarm = fs.readFileSync(path.join(ROOT, 'skills/basic/fabric-swarm/SKILL.md'), 'utf8');
  const graph = fs.readFileSync(path.join(ROOT, 'skills/basic/fabric-graph/SKILL.md'), 'utf8');
  const factory = fs.readFileSync(path.join(ROOT, 'skills/global_config/factory/SKILL.md'), 'utf8');
  const watchdog = fs.readFileSync(path.join(ROOT, 'skills/global_config/factory-watchdog/SKILL.md'), 'utf8');

  for (const [name, text] of [['fabric-swarm', swarm], ['fabric-graph', graph]]) {
    assert.match(text, /BOARD\.md/, `${name}: documents BOARD.md`);
    assert.match(text, /single-writer/i, `${name}: single-writer rule`);
    assert.match(text, /DONE <task-id> <commit>/, `${name}: completion sentinel`);
    assert.match(text, /exact same commit SHA/i, `${name}: dual-pass exact commit rule`);
    assert.match(text, /after two fixes/i, `${name}: two-fix failure cap`);
  }
  assert.match(graph, /CHARTER\.md/);
  assert.match(graph, /Mistakes we already made/);

  for (const [name, text] of [['factory', factory], ['factory-watchdog', watchdog]]) {
    assert.match(text, /10 minutes/, `${name}: stuck limit`);
    assert.match(text, /15 minutes/, `${name}: wind-down limit`);
    assert.match(text, /never pre-approves `git push`, `gh pr merge`, `npm publish`/, `${name}: GO gate non-override`);
  }
  assert.match(factory, /non-gated local commands only/i);
});
