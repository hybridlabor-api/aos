'use strict';
// Skill use across harnesses: one tiny fixture log per harness, per-session counting, cache.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const usage = require('../lib/skill-usage');
const lean = require('../lib/lean-skills');

let sqlite = null;
try { sqlite = require('node:sqlite'); } catch { /* Node < 22.13 */ }

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aos-usage-')));
process.on('exit', () => fs.rmSync(HOME, { recursive: true, force: true }));
const now = new Date().toISOString();
const write = (rel, lines) => {
  const file = path.join(HOME, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'));
  return file;
};
const claude = (skill) => ({ timestamp: now, type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill } }] } });
const codex = (input) => ({ timestamp: now, type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input } });
const count = (rows) => rows.map((r) => `${r.harness}:${r.skill}`).sort();

// Long line first: the reader must join chunks.
write('.claude/projects/p/s1.jsonl', ['x'.repeat(3 << 20), claude('tdd'), { timestamp: now, type: 'user', message: { content: 'PRIVATE <command-name>/bdb-aos:pb-ship</command-name>' } }]);
write('.claude/projects/p/s1/subagents/workflows/agent-a.jsonl', [claude('tdd'), claude('debugger')]);
write('.codex/sessions/2026/01/01/rollout-a.jsonl', [
  codex('cat /h/.agents/skills/tdd/SKILL.md /h/.agents/skills/tdd/SKILL.md'),
  { timestamp: now, type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ text: 'skills/python-pro/SKILL.md custom_tool_call' }] } },
]);
write('.gemini/antigravity-cli/brain/b1/.system_generated/logs/transcript.jsonl', [
  { created_at: now, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: { Path: '"/h/.gemini/config/skills/pb-ship/SKILL.md"' } }] },
]);
if (sqlite) {
  fs.mkdirSync(path.join(HOME, '.local/share/opencode'), { recursive: true });
  const db = new sqlite.DatabaseSync(path.join(HOME, '.local/share/opencode/opencode.db'));
  db.exec('CREATE TABLE part (id text PRIMARY KEY, session_id text, time_created integer, data text)');
  const add = db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)');
  const part = (name) => JSON.stringify({ type: 'tool', tool: 'skill', state: { status: 'completed', input: { name } } });
  add.run('0', 'old', Date.now() - 90 * 86400000, part('python-pro'));
  add.run('1', 'o1', Date.now(), part('debugger'));
  add.run('2', 'o1', Date.now(), part('debugger'));
  db.close();
}

const expected = ['agy:pb-ship', 'claude:debugger', 'claude:pb-ship', 'claude:tdd', 'codex:tdd', ...(sqlite ? ['opencode:debugger'] : [])];
const cache = path.join(HOME, '.aos', 'skill-usage.json');

test('one use per session and skill, per harness; subagents join their session', () => {
  assert.deepStrictEqual(count(usage.usageRows(HOME)), expected);
  assert.strictEqual(lean.scanUsage(HOME, ROOT).get('tdd'), 2);
  assert.ok(!fs.readFileSync(cache, 'utf8').includes('PRIVATE'), 'no message text in the cache');
});

test('cache: unchanged files are not read again, changed ones are, a corrupt cache is rebuilt', () => {
  const file = path.join(HOME, '.codex/sessions/2026/01/01/rollout-a.jsonl');
  const c = JSON.parse(fs.readFileSync(cache, 'utf8'));
  c.files[file].uses = [['cached-marker', Date.now()]];
  fs.writeFileSync(cache, JSON.stringify(c));
  assert.ok(count(usage.usageRows(HOME)).includes('codex:cached-marker'));
  fs.appendFileSync(file, `\n${JSON.stringify(codex('sed -n 1,9p ~/.agents/skills/advisor/SKILL.md'))}`);
  assert.ok(count(usage.usageRows(HOME)).includes('codex:advisor'));
  for (const bad of ['{not json', '{"version":1,"files":{"a":{}}}']) {
    fs.writeFileSync(cache, bad);
    assert.ok(count(usage.usageRows(HOME)).includes('claude:tdd'));
  }
});

test('aos-store usage prints the table', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aos-store.mjs'), 'usage'], { env: { ...process.env, HOME, USERPROFILE: HOME }, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /skill\s+total\s+claude\s+codex\s+opencode\s+agy/);
  assert.match(r.stdout, /pb-ship\s+2\s+1\s+0\s+0\s+1/);
});

// OpenCode 2 replaces the `part` table. Its tool blocks are not read yet, so these tests pin the skip.
const tmpHome = (name) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `aos-usage-${name}-`)));
  process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
  return home;
};
const openDb = (home) => {
  const file = path.join(home, '.local/share/opencode/opencode.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return { file, db: new sqlite.DatabaseSync(file) };
};

test('OpenCode 2 migration: cached 1.x counts survive, 2.x rows are not read', { skip: !sqlite }, () => {
  const home = tmpHome('migrated');
  const { file, db } = openDb(home);
  db.exec('CREATE TABLE part (id text PRIMARY KEY, session_id text, time_created integer, data text)');
  db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)').run('1', 'o1', Date.now(), JSON.stringify({ type: 'tool', tool: 'skill', state: { status: 'completed', input: { name: 'debugger' } } }));
  db.close();
  assert.deepStrictEqual(count(usage.usageRows(home)), ['opencode:debugger']);

  const migrated = new sqlite.DatabaseSync(file);
  migrated.exec('DROP TABLE part');
  migrated.exec('CREATE TABLE session_v2 (id text PRIMARY KEY, parent_id text)');
  migrated.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)');
  migrated.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)').run('m1', 'o2', 'assistant', 1, Date.now(), Date.now(),
    JSON.stringify({ content: [{ type: 'tool', name: 'skill', input: { name: 'tdd' }, state: { status: 'completed' } }] }));
  migrated.close();

  assert.deepStrictEqual(count(usage.usageRows(home)), ['opencode:debugger']);
  const cached = JSON.parse(fs.readFileSync(path.join(home, '.aos', 'skill-usage.json'), 'utf8'));
  assert.deepStrictEqual(cached.opencode.uses.map((u) => u[1]), ['debugger']);
});

test('OpenCode 2 db with no 1.x history: no rows, no throw, unreadable db too', { skip: !sqlite }, () => {
  const home = tmpHome('oc2only');
  const { db } = openDb(home);
  db.exec('CREATE TABLE session_v2 (id text PRIMARY KEY, parent_id text)');
  db.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)');
  db.close();
  assert.deepStrictEqual(count(usage.usageRows(home)), []);

  fs.writeFileSync(path.join(home, '.local/share/opencode/opencode.db'), 'not a sqlite file');
  assert.deepStrictEqual(count(usage.usageRows(home)), []);
});
