'use strict';
// aos-gogate is read-only: it prints presets and passes go-grant.mjs --status through. Temp dirs are
// left for the container to discard; nothing here deletes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLI = path.join(__dirname, '..', 'bin', 'aos-gogate.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gogate-'));
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort();

function cli(args, env = {}) {
  const base = { ...process.env, ...env };
  if (!('CLAUDE_CONFIG_DIR' in env)) delete base.CLAUDE_CONFIG_DIR;
  const r = spawnSync(process.execPath, [CLI, ...args], { env: base, encoding: 'utf8' });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr };
}

function fakeGrant(claudeDir, output, exitCode = 7) {
  fs.mkdirSync(path.join(claudeDir, 'hooks'), { recursive: true });
  const source = output === undefined
    ? "console.log('FAKE:' + process.argv.slice(2).join('|'));"
    : `console.log(${JSON.stringify(output)});`;
  fs.writeFileSync(path.join(claudeDir, 'hooks', 'go-grant.mjs'), `${source} process.exit(${exitCode})\n`);
}

test('presets print the exact text to type', () => {
  const home = tmp();
  const want = {
    release: 'gogate grant push-feature,github-write,merge,publish 2h',
    feature: 'gogate grant push-feature,github-write 2h',
    soft: 'gogate soft',
    hard: 'gogate hard',
    status: 'gogate status',
  };
  for (const [name, text] of Object.entries(want)) assert.deepEqual(cli(['preset', name], { HOME: home, USERPROFILE: home }).out, text);
  assert.equal(cli(['preset', 'nope'], { HOME: home, USERPROFILE: home }).status, 1);
  assert.match(cli(['presets'], { HOME: home, USERPROFILE: home }).out, /release\s+gogate grant push-feature,github-write,merge,publish 2h/);
});

test('status works with only a Codex hook dir installed (no ~/.claude)', () => {
  const home = tmp();
  fakeGrant(path.join(home, '.codex'));
  const before = tree(home);
  const r = cli(['status'], { HOME: home, USERPROFILE: home });
  assert.equal(r.status, 7);
  assert.equal(r.out, 'FAKE:--status');
  assert.deepEqual(tree(home), before);
});

test('status without go-gate installed exits 2 and writes nothing', () => {
  const home = tmp();
  const before = tree(home);
  const r = cli(['status'], { HOME: home, USERPROFILE: home });
  assert.equal(r.status, 2);
  assert.match(r.err, /go-gate is not installed/);
  assert.deepEqual(tree(home), before);
});

test('status --json returns structured status for the selected session', () => {
  const home = tmp();
  fakeGrant(path.join(home, '.claude'), [
    'AOS go-gate, session abc: mode hard',
    '  grant push-feature until 2026-12-23T19:00:00.000Z (4 min left)',
    '  grant github-write until 2026-12-23T19:10:00.000Z (14 min left; session = this session id, max 24h, survives --resume)',
    '  ignored: unverified grant',
  ].join('\n'), 0);

  const r = cli(['status', '--session', 'abc', '--json'], { HOME: home, USERPROFILE: home });
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), {
    ok: true,
    sessions: [{
      session: 'abc',
      mode: 'hard',
      grants: [
        { scope: 'push-feature', until: '2026-12-23T19:00:00.000Z', minutesLeft: 4, sessionBound: false },
        { scope: 'github-write', until: '2026-12-23T19:10:00.000Z', minutesLeft: 14, sessionBound: true },
      ],
      ignored: ['unverified grant'],
    }],
  });
});

test('status --json reports the no-session-state case', () => {
  const home = tmp();
  const noState = 'AOS go-gate: no session state; every session runs in soft mode with no grants (behaves like hard).';
  fakeGrant(path.join(home, '.claude'), noState, 0);

  const r = cli(['status', '--json'], { HOME: home, USERPROFILE: home });
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), { ok: true, sessions: [], message: noState });
});

test('status --json reports missing installation and invalid sessions as JSON errors', () => {
  const home = tmp();
  const missing = cli(['status', '--json'], { HOME: home, USERPROFILE: home });
  assert.equal(missing.status, 2);
  assert.deepEqual(JSON.parse(missing.out), { ok: false, error: 'aos-gogate: go-gate is not installed' });

  fakeGrant(path.join(home, '.claude'));
  const invalid = cli(['status', '--session', '--json'], { HOME: home, USERPROFILE: home });
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.out).ok, false);
});

test('status runs go-grant.mjs --status, forwards only --session, writes nothing', () => {
  const home = tmp();
  fakeGrant(path.join(home, '.claude'));
  const before = tree(home);
  const r = cli(['status', '--session', 'abc', '--evil'], { HOME: home, USERPROFILE: home });
  assert.equal(r.status, 7);
  assert.equal(r.out, 'FAKE:--status|--session|abc');
  assert.equal(cli(['status'], { HOME: home, USERPROFILE: home }).out, 'FAKE:--status');
  assert.deepEqual(tree(home), before);
});

test('--session needs a real id', () => {
  const home = tmp();
  fakeGrant(path.join(home, '.claude'));
  assert.equal(cli(['status', '--session'], { HOME: home, USERPROFILE: home }).status, 1);
  assert.equal(cli(['status', '--session', '--status'], { HOME: home, USERPROFILE: home }).status, 1);
});

test('CLAUDE_CONFIG_DIR wins over HOME', () => {
  const home = tmp();
  const config = tmp();
  fakeGrant(config);
  assert.equal(cli(['status'], { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: config }).out, 'FAKE:--status');
});

test('help says the human types the text', () => {
  const r = cli(['--help'], { HOME: tmp() });
  assert.equal(r.status, 0);
  assert.match(r.out, /never records anything/);
});
