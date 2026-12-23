// V30: Codex hooks live in ~/.codex/config.toml only. AOS entries found in hooks.json are moved out
// (foreign ones stay, the original is kept as a backup), and a second run changes nothing.
// Temp dirs only; the one test that spawns a process runs in a container.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { mergeCodexTomlHooks } = require('../installer.js');

const DOCTOR = path.join(__dirname, '..', 'bin', 'aos-doctor.mjs');
const CONTAINER = process.env.AOS_TEST_SANDBOX === 'container';
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aos-v30-'));
const entry = (command, matcher) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command }] });
// Legacy pre-daemon spelling: the hooks.json migration must still recognise it. New stanzas name go-gate-hook.mjs (installer.js codexGateSnippet).
const AOS_GATE = 'node "/h/.codex/hooks/go-gate.mjs"';
const FOREIGN = 'node /mine/foreign-hook.js';
const baks = (dir) => fs.readdirSync(dir).filter((n) => n.startsWith('hooks.json.aos-bak-'));

test('install writes the hooks to config.toml and creates no hooks.json', () => {
    const dir = path.join(mk(), '.codex');
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    const toml = fs.readFileSync(path.join(dir, 'config.toml'), 'utf8');
    assert.match(toml, /\[features\]\nhooks = true/);
    assert.match(toml, /go-gate-hook\.mjs/);
    assert.strictEqual(fs.existsSync(path.join(dir, 'hooks.json')), false);
});

test('an old startcycle-dispatch.mjs entry outside the block is migrated away; a foreign one with that name stays', () => {
    const dir = path.join(mk(), '.codex');
    fs.mkdirSync(dir, { recursive: true });
    const old = JSON.stringify(`node "${path.join(dir, 'workflows', 'startcycle-dispatch.mjs')}"`);
    const foreign = JSON.stringify('node "/mine/startcycle-dispatch.mjs"');
    fs.writeFileSync(path.join(dir, 'config.toml'), `[[hooks.UserPromptSubmit]]\n[[hooks.UserPromptSubmit.hooks]]\ntype = "command"\ncommand = ${old}\n\n[[hooks.UserPromptSubmit]]\n[[hooks.UserPromptSubmit.hooks]]\ntype = "command"\ncommand = ${foreign}\n`);
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    const toml = fs.readFileSync(path.join(dir, 'config.toml'), 'utf8');
    assert.ok(!toml.includes(path.join(dir, 'workflows', 'startcycle-dispatch.mjs').replace(/\\/g, '\\\\')), toml);
    assert.match(toml, /\/mine\/startcycle-dispatch\.mjs/);
    assert.ok(toml.split('fabric-dispatch.mjs').length - 1 <= 1, 'at most one fabric-dispatch entry: the fresh AOS block');
});

test('AOS entries in hooks.json are migrated: foreign entries stay, the original is backed up', () => {
    const dir = path.join(mk(), '.codex');
    fs.mkdirSync(dir, { recursive: true });
    const original = JSON.stringify({ hooks: {
        PreToolUse: [entry(AOS_GATE, '^Bash$'), entry(FOREIGN, '*')],
        Stop: [entry('node "/h/.codex/hooks/graph-gate.mjs"')],
    } }, null, 2) + '\n';
    fs.writeFileSync(path.join(dir, 'hooks.json'), original);
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    const after = JSON.parse(fs.readFileSync(path.join(dir, 'hooks.json'), 'utf8'));
    assert.deepStrictEqual(after, { hooks: { PreToolUse: [entry(FOREIGN, '*')] } });
    const found = baks(dir);
    assert.strictEqual(found.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(dir, found[0]), 'utf8'), original);
    assert.match(fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'), /go-gate-hook\.mjs/);
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'), /foreign-hook/);
});

test('hooks.json with only AOS entries is renamed to a backup, not removed', () => {
    const dir = path.join(mk(), '.codex');
    fs.mkdirSync(dir, { recursive: true });
    const original = JSON.stringify({ hooks: { PreToolUse: [entry(AOS_GATE, '^Bash$')] } });
    fs.writeFileSync(path.join(dir, 'hooks.json'), original);
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    assert.strictEqual(fs.existsSync(path.join(dir, 'hooks.json')), false);
    const found = baks(dir);
    assert.strictEqual(found.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(dir, found[0]), 'utf8'), original);
});

test('a second run is byte-identical and makes no new backup', () => {
    const dir = path.join(mk(), '.codex');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.toml'), '[model]\nname = "x"\n\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ntype = "command"\ncommand = "node /mine/foreign-hook.js"\n');
    fs.writeFileSync(path.join(dir, 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [entry(AOS_GATE), entry(FOREIGN)] } }));
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    const read = () => [fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'), fs.readFileSync(path.join(dir, 'hooks.json'), 'utf8')];
    const first = read();
    const before = baks(dir);
    const mtime = fs.statSync(path.join(dir, 'config.toml')).mtimeMs;
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    assert.deepStrictEqual(read(), first);
    assert.deepStrictEqual(baks(dir), before);
    assert.strictEqual(fs.statSync(path.join(dir, 'config.toml')).mtimeMs, mtime);
    assert.match(first[0], /foreign-hook\.js/);
});

test('a block that Codex moved ahead of other tables does not grow on re-runs', () => {
    const dir = path.join(mk(), '.codex');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'config.toml');
    mergeCodexTomlHooks(f);
    const block = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, `${block}\n[projects."/x"]\ntrust_level = "trusted"\n`);
    mergeCodexTomlHooks(f);
    const settled = fs.readFileSync(f, 'utf8');
    mergeCodexTomlHooks(f);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), settled);
    assert.match(settled, /trust_level = "trusted"/);
});

test('the doctor source carries the one-time review notice and the both-files report', () => {
    const src = fs.readFileSync(DOCTOR, 'utf8');
    assert.match(src, /run \/hooks/);
    assert.match(src, /hooks in both hooks\.json and config\.toml/);
});

test('merge reports a changed AOS hook stanza only when it changed, and snapshots it in ~/.aos', () => {
    const home = mk();
    const f = path.join(home, '.codex', 'config.toml');
    const rec = path.join(home, '.aos', 'codex-hooks.json');
    assert.strictEqual(mergeCodexTomlHooks(f), true, 'new stanza');
    assert.match(JSON.parse(fs.readFileSync(rec, 'utf8')).hookHash, /^[0-9a-f]{64}$/);
    fs.rmSync(rec);
    assert.strictEqual(mergeCodexTomlHooks(f), false, 'unchanged stanza keeps its trust');
    assert.strictEqual(fs.existsSync(rec), false, 'no snapshot when nothing changed');
    // Codex drops the marker comments and adds its trust entries on rewrite: still unchanged.
    const stripped = fs.readFileSync(f, 'utf8').replace(/^# AOS:HOOKS:(START|END)\n/gm, '');
    fs.writeFileSync(f, `${stripped}\n[hooks.state]\n"pre_tool_use:0:0" = { trusted_hash = "sha256:aa11" }\n`);
    assert.strictEqual(mergeCodexTomlHooks(f), false);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(go-gate-hook\.mjs[^\n]*\n)timeout = 30/, '$1timeout = 31'));
    assert.strictEqual(mergeCodexTomlHooks(f), true, 'an edited go-gate stanza is rewritten, so it changed');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(rec, 'utf8')).trustedHashes, ['sha256:aa11']);
});

test('the trust reminder has the exact text and is printed after the outro, only when the stanza changed', () => {
    const { CODEX_TRUST_REMINDER } = require('../installer.js');
    assert.strictEqual(
        CODEX_TRUST_REMINDER,
        'Codex: open Codex, run /hooks and trust the AOS go-gate hook — until then the gate does not run in Codex.\nNon-interactive opt-in: pass --dangerously-bypass-hook-trust to codex.'
    );
    const src = fs.readFileSync(path.join(__dirname, '..', 'installer.js'), 'utf8');
    assert.match(src, /if \(mergeCodexTomlHooks\(path\.join\(targetHome, '\.codex', 'config\.toml'\)\)\) codexHooksChanged = true;/);
    const print = src.indexOf('if (codexHooksChanged) console.log(');
    assert.ok(print > src.indexOf('outro(`🎉 Installation complete!'));
    assert.ok(print > src.indexOf('outro(`⚠️ Installation incomplete'));
});

function doctorReview(setup) {
    const home = mk();
    setup(home);
    const r = spawnSync(process.execPath, [DOCTOR, '--json'], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8', timeout: 120000 });
    assert.ok(r.stdout, `doctor crashed: ${r.stderr}`);
    return JSON.parse(r.stdout).results.find((x) => x.name === 'Codex hook review');
}
const SPAWN = { skip: !CONTAINER && 'needs AOS_TEST_SANDBOX=container (spawns the doctor)' };

test('doctor review row: no trust change since the hook change is informational, never a false warning', SPAWN, () => {
    const row = doctorReview((home) => mergeCodexTomlHooks(path.join(home, '.codex', 'config.toml')));
    assert.ok(row && row.ok, JSON.stringify(row));
    assert.match(row.detail, /trust state is not readable from here.*run \/hooks and trust the AOS go-gate hook/);
});

test('doctor review row: trust entries changed after the hook change is OK', SPAWN, () => {
    const row = doctorReview((home) => {
        const f = path.join(home, '.codex', 'config.toml');
        mergeCodexTomlHooks(f);
        fs.appendFileSync(f, '\n[hooks.state]\n"pre_tool_use:0:0" = { trusted_hash = "sha256:bb22" }\n');
    });
    assert.ok(row && row.ok, JSON.stringify(row));
    assert.match(row.detail, /re-trusted after the last hook change/);
});

test('doctor review row: without an install snapshot it never claims trust', SPAWN, () => {
    const row = doctorReview((home) => {
        const f = path.join(home, '.codex', 'config.toml');
        mergeCodexTomlHooks(f);
        fs.rmSync(path.join(home, '.aos', 'codex-hooks.json'));
        fs.appendFileSync(f, '\n[hooks.state]\n"pre_tool_use:0:0" = { trusted_hash = "sha256:cc33" }\n');
    });
    assert.ok(row && row.ok, JSON.stringify(row));
    assert.doesNotMatch(row.detail, /re-trusted/, 'without a snapshot the doctor must not claim a re-trust');
});

test('doctor warns about the /hooks review and about hooks in both files', { skip: !CONTAINER && 'needs AOS_TEST_SANDBOX=container (spawns the doctor)' }, () => {
    const home = mk();
    const dir = path.join(home, '.codex');
    mergeCodexTomlHooks(path.join(dir, 'config.toml'));
    fs.writeFileSync(path.join(dir, 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [entry(AOS_GATE)] } }));
    const r = spawnSync(process.execPath, [DOCTOR, '--json'], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8', timeout: 120000 });
    const rows = JSON.parse(r.stdout).results;
    const review = rows.find((x) => x.name === 'Codex hook review');
    const both = rows.find((x) => x.name === 'Codex hooks in two files');
    assert.ok(review && review.ok && /\/hooks/.test(review.detail));
    assert.ok(both && both.warningOnly && /hooks in both hooks\.json and config\.toml/.test(both.detail));
});
