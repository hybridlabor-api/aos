// Gate off (Settings: Go-gate off): the installer removes only the gate files
// it installed, strips the gate registrations, keeps the other hooks, and
// moves ~/.aos/gate/config.json to ~/.aos/backups. Temp HOME (mkdtemp).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const gateOff = require('../lib/gate-off');

const GATE_FILES = ['go-gate.mjs', 'go-gate-hook.mjs', 'go-token.mjs', 'go-grant.mjs', 'gate-profile.mjs', 'go-gate-daemon.mjs'];
const OTHER_HOOKS = ['aos-hooks.mjs', 'conventional-commits.mjs', 'env-file-protection.mjs', 'memb-inject.mjs', 'rules-inject.mjs', 'trail-relay.mjs', 'a2a-inbox.mjs', 'session-reap.mjs'];

const mkHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gateoff-'));

// Writes `content` (string or object) to file, creating dirs.
const w = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
};

// A realistic "installed while the gate was on" home: gate files in the
// harness hook dirs, the extra copies, the registrations in the claude
// settings, the codex config and the agy hooks.json, the AOS codex rules
// file and the gate profile config.
const buildHome = () => {
    const home = mkHome();
    const claudeHooks = path.join(home, '.claude', 'hooks');
    const codexHooks = path.join(home, '.codex', 'hooks');
    const agyHooks = path.join(home, '.gemini', 'config', 'hooks');
    const aosBin = path.join(home, '.aos', 'bin');
    const agentsLib = path.join(home, '.agents', 'lib');
    const opencodeHooks = path.join(home, '.config', 'opencode', 'plugins', 'aos-hooks');
    for (const d of [claudeHooks, codexHooks, agyHooks, aosBin, agentsLib, opencodeHooks]) fs.mkdirSync(d, { recursive: true });
    // gate files: claude gets all, codex/agy the gate scripts, .aos/bin the
    // go-check copies, ~/.agents/lib the gate-profile copy.
    for (const f of GATE_FILES) w(path.join(claudeHooks, f), 'export const x = 1;\n');
    w(path.join(claudeHooks, 'graph-gate.mjs'), 'export const x = 1;\n');
    for (const f of ['go-gate.mjs', 'graph-gate.mjs']) {
        w(path.join(codexHooks, f), 'export const x = 1;\n');
        w(path.join(agyHooks, f), 'export const x = 1;\n');
    }
    for (const f of ['go-gate.mjs', 'gate-profile.mjs']) w(path.join(aosBin, f), 'export const x = 1;\n');
    for (const f of ['gate-profile.mjs']) w(path.join(agentsLib, f), 'export const x = 1;\n');
    for (const f of GATE_FILES) w(path.join(opencodeHooks, f), 'export const x = 1;\n');
    w(path.join(opencodeHooks, 'graph-gate.mjs'), 'export const x = 1;\n');
    // other hooks stay
    for (const f of OTHER_HOOKS) w(path.join(claudeHooks, f), 'export const x = 1;\n');
    for (const f of ['conventional-commits.mjs', 'env-file-protection.mjs']) {
        w(path.join(codexHooks, f), 'export const x = 1;\n');
        w(path.join(agyHooks, f), 'export const x = 1;\n');
    }
    // claude settings.json: a dispatcher command naming the gate module among
    // the others, plus a standalone go-gate handler.
    w(path.join(home, '.claude', 'settings.json'), {
        hooks: {
            PreToolUse: [{
                matcher: '*',
                hooks: [{ type: 'command', command: 'node "$HOME/.claude/hooks/aos-hooks.mjs" PreToolUse go-gate.mjs conventional-commits.mjs env-file-protection.mjs trail-relay.mjs || exit 2' }],
            }],
            UserPromptSubmit: [{
                hooks: [{ type: 'command', command: 'node "$HOME/.claude/hooks/go-gate.mjs"' }],
            }],
            Stop: [{
                hooks: [{ type: 'command', command: 'node "$HOME/.claude/hooks/aos-hooks.mjs" Stop graph-gate.mjs a2a-inbox.mjs trail-relay.mjs' }],
            }],
        },
    });
    // codex config.toml: AOS:HOOKS blocks, one gate, one not.
    w(path.join(home, '.codex', 'config.toml'), [
        '# AOS:HOOKS:START',
        '[[hooks.PreToolUse]]',
        'command = "node "' + path.join(codexHooks, 'go-gate.mjs') + '"',
        '',
        '[[hooks.PreToolUse.hooks]]',
        'type = "command"',
        '',
        '[[hooks.PreToolUse]]',
        'command = "node "' + path.join(codexHooks, 'conventional-commits.mjs') + '"',
        '',
        '[[hooks.PreToolUse.hooks]]',
        'type = "command"',
        '',
        '[[hooks.Stop]]',
        'command = "node "' + path.join(codexHooks, 'graph-gate.mjs') + '"',
        '',
        '[[hooks.Stop.hooks]]',
        'type = "command"',
        '# AOS:HOOKS:END',
        '',
    ].join('\n'));
    // agy hooks.json: gate named hooks plus foreign ones.
    w(path.join(home, '.gemini', 'config', 'hooks.json'), {
        'aos-go-gate': { PreToolUse: [{ matcher: 'run_command|Bash', hooks: [{ type: 'command', command: 'node "' + path.join(agyHooks, 'go-gate.mjs') + '"' }] }] },
        'aos-graph-gate': { Stop: [{ hooks: [{ type: 'command', command: 'node "' + path.join(agyHooks, 'graph-gate.mjs') + '"' }] }] },
        'aos-conventional-commits': { PreToolUse: [{ matcher: 'run_command|Bash', hooks: [{ type: 'command', command: 'node "' + path.join(agyHooks, 'conventional-commits.mjs') + '"' }] }] },
        'user-hook': { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] },
    });
    // AOS-owned codex rules file.
    w(path.join(home, '.codex', 'rules', 'aos-gate.rules'), '# AOS-OWNED: written by the AOS installer\n');
    // gate profile config + a per-session file (must survive).
    w(path.join(home, '.aos', 'gate', 'config.json'), { version: 1, profile: 'work' });
    w(path.join(home, '.aos', 'gate', 's1.json'), { session: 's1' });
    // v5 settings with the gate off.
    w(path.join(home, '.aos', 'v5-settings.json'), { gate: 'off' });
    return home;
};

test('gate off removal removes only the gate files and their registrations', () => {
    assert.deepStrictEqual(gateOff.GATE_FILES, GATE_FILES, 'graph-gate.mjs is not a gate-off file');
    const home = buildHome();
    const r = gateOff.removeGateOffArtifacts({ home });
    // gate files gone, other hooks kept
    for (const f of GATE_FILES) {
        for (const d of [path.join(home, '.claude', 'hooks'), path.join(home, '.codex', 'hooks'), path.join(home, '.gemini', 'config', 'hooks'), path.join(home, '.aos', 'bin'), path.join(home, '.config', 'opencode', 'plugins', 'aos-hooks')]) {
            assert.ok(!fs.existsSync(path.join(d, f)), `gate file ${f} should be removed from ${d}`);
        }
        assert.ok(!fs.existsSync(path.join(home, '.agents', 'lib', f)), `gate file ${f} should be removed from ~/.agents/lib`);
    }
    // graph-gate is independent of the GO gate: its files stay in every harness dir
    for (const d of [path.join(home, '.claude', 'hooks'), path.join(home, '.codex', 'hooks'), path.join(home, '.gemini', 'config', 'hooks'), path.join(home, '.config', 'opencode', 'plugins', 'aos-hooks')]) {
        assert.ok(fs.existsSync(path.join(d, 'graph-gate.mjs')), `graph-gate.mjs must stay in ${d}`);
    }
    for (const f of OTHER_HOOKS) assert.ok(fs.existsSync(path.join(home, '.claude', 'hooks', f)), `other hook ${f} must stay`);
    for (const f of ['conventional-commits.mjs', 'env-file-protection.mjs']) assert.ok(fs.existsSync(path.join(home, '.codex', 'hooks', f)), `codex other hook ${f} must stay`);
    // claude settings: dispatcher command lost go-gate.mjs, standalone go-gate handler gone
    const settings = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
    const cmds = JSON.stringify(settings);
    assert.ok(!cmds.includes('go-gate.mjs'), 'no go-gate.mjs left in claude settings');
    assert.ok(cmds.includes('graph-gate.mjs'), 'graph-gate.mjs stays in the claude Stop dispatcher command');
    assert.ok(cmds.includes('conventional-commits.mjs'), 'conventional-commits.mjs stays in the dispatcher command');
    assert.ok(cmds.includes('env-file-protection.mjs'), 'env-file-protection.mjs stays in the dispatcher command');
    assert.ok(cmds.includes('trail-relay.mjs'), 'trail-relay.mjs stays in the dispatcher command');
    // codex config: gate blocks gone, the conventional-commits block stays
    const codex = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8');
    assert.ok(!codex.includes('go-gate.mjs'), 'codex config has no go-gate.mjs');
    assert.ok(codex.includes('graph-gate.mjs'), 'codex config keeps the graph-gate block');
    assert.ok(codex.includes('conventional-commits.mjs'), 'codex config keeps the conventional-commits block');
    // agy hooks: gate named hooks gone, others stay
    const agy = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'config', 'hooks.json'), 'utf8'));
    assert.ok(!('aos-go-gate' in agy), 'agy go-gate named hook removed');
    assert.ok('aos-graph-gate' in agy, 'agy graph-gate named hook stays');
    assert.ok('aos-conventional-commits' in agy && 'user-hook' in agy, 'agy other named hooks stay');
    // codex rules file gone
    assert.ok(!fs.existsSync(path.join(home, '.codex', 'rules', 'aos-gate.rules')), 'codex rules file removed');
    // config.json moved to backups; per-session files stay
    assert.ok(!fs.existsSync(path.join(home, '.aos', 'gate', 'config.json')), 'config.json moved');
    assert.ok(fs.existsSync(path.join(home, '.aos', 'gate', 's1.json')), 'per-session gate file stays');
    const backups = fs.readdirSync(path.join(home, '.aos', 'backups')).map((d) => path.join(home, '.aos', 'backups', d));
    assert.equal(backups.length, 1);
    assert.ok(fs.readdirSync(backups[0]).some((f) => f.includes('config.json')), 'config.json in backups');
    // idempotent: a second run removes nothing new
    const r2 = gateOff.removeGateOffArtifacts({ home });
    assert.deepEqual(r2.removedFiles, []);
});

test('dispatcher run with the gate file removed fails open without noise', () => {
    const home = mkHome();
    const hooks = path.join(home, 'hooks');
    fs.cpSync(path.join(__dirname, '..', '.claude', 'hooks'), hooks, { recursive: true });
    fs.unlinkSync(path.join(hooks, 'go-gate.mjs'));
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, [path.join(hooks, 'aos-hooks.mjs'), 'PreToolUse', 'go-gate.mjs'], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, session_id: 's' }),
        encoding: 'utf8',
        env: { ...process.env, HOME: home },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(!/Cannot find module|MODULE_NOT_FOUND/.test(r.stderr), r.stderr);
    assert.equal(r.stderr.trim(), '', r.stderr);
});
