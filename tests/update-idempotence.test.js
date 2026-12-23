// `aos update` must not redo unchanged work or undo user choices: Node MCP rebuild, stale hook events, OpenCode gate off.
// Temp HOME and a fake npm on PATH; nothing real is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-idem-'));
const home = path.join(tmp, 'home');
const bin = path.join(tmp, 'bin');
fs.mkdirSync(home); fs.mkdirSync(bin);
process.env.HOME = home;
process.env.USERPROFILE = home;
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
// installGlobalHooks registers the go-gate service: without these shims it re-points the REAL launchd/systemd label at the temp HOME.
const serviceCalls = path.join(tmp, 'service-calls');
for (const name of ['launchctl', 'systemctl']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$0 $@" >> "${serviceCalls}"\nexit 0\n`, { mode: 0o755 });
// The installer resolves uv once per process, so the fake has to be there before the first test.
const uvCalls = path.join(tmp, 'uv-calls');
fs.writeFileSync(path.join(bin, 'uv'), `#!/bin/sh\necho "$@" >> "${uvCalls}"\n[ -f "${path.join(tmp, 'uv-fail')}" ] && exit 1\nexit 0\n`, { mode: 0o755 });
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;

const installer = require('../installer.js');
const p = require('../lib/v5/profile');
const opencode = require('../lib/opencode-profile');
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('Node MCP: unchanged source skips npm install/build, a failed run is retried', { skip: process.platform === 'win32' }, async () => {
    const calls = path.join(tmp, 'npm-calls');
    const fail = path.join(tmp, 'npm-fail');
    put(path.join(bin, 'npm'), `#!/bin/sh\necho "$@" >> "${calls}"\n[ -f "${fail}" ] && exit 1\nmkdir -p node_modules dist\n[ "$1" = install ] && [ ! -f package-lock.json ] && echo {} > package-lock.json\nexit 0\n`);
    fs.chmodSync(path.join(bin, 'npm'), 0o755);
    const mcpDir = path.join(home, 'mcp');
    const target = path.join(mcpDir, 'mcps', 'after-effects-mcp');
    const run = () => installer.installMcpsForTarget({ targetMcpDir: mcpDir, mcpConfigPath: path.join(home, 'mcp.json'), extraMcpConfigPaths: [] },
        { selectedMcps: ['after-effects-mcp'], mode: 'merge', platformValue: '2', creds: {} });
    const count = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').length : 0);
    put(fail, '');
    await run();
    assert.equal(count(), 3, 'install is retried three times and fails');
    fs.rmSync(fail);
    await run();
    assert.equal(count(), 5, 'after a failure: install and build run again');
    await run();
    assert.equal(count(), 5, 'unchanged: nothing runs');
    const marker = JSON.parse(fs.readFileSync(path.join(target, '.aos-copy.json'), 'utf8'));
    assert.ok(marker.files['.aos-built.json'], 'build records stay in the uninstall marker across a skip');
    fs.rmSync(path.join(target, 'node_modules'), { recursive: true });
    await run();
    assert.equal(count(), 7, 'missing node_modules: rebuilt');
});

test('hook merge drops AOS entries from events the template no longer uses, keeps foreign ones', () => {
    const file = path.join(home, 'hooks-merge', 'settings.json');
    const ours = { type: 'command', command: 'node $HOME/.claude/hooks/trail-relay.mjs' };
    const theirs = { type: 'command', command: 'say done' };
    put(file, JSON.stringify({ hooks: { Notification: [{ hooks: [ours] }], PreCompact: [{ hooks: [ours] }, { hooks: [ours, theirs] }], SubagentStop: [] } }));
    installer.mergeBdbSettingsHooks(file);
    const { hooks } = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(!('Notification' in hooks), 'empty event key is removed');
    assert.deepEqual(hooks.PreCompact, [{ hooks: [theirs] }]);
    assert.deepEqual(hooks.SubagentStop, [], 'an event without AOS entries is left alone');
});

test('OpenCode gate off survives an update; a Settings change rewrites the flag', { skip: process.platform === 'win32' }, async () => {
    const h = path.join(tmp, 'oc-home');
    const dir = path.join(h, '.config', 'opencode');
    const flag = () => JSON.parse(fs.readFileSync(opencode.flagPath(dir), 'utf8'));
    opencode.writeProfileFlag(dir, true, true, false);
    p.writeSettings(h, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(h);
    assert.deepEqual(installer.gateMissingInHarnesses({ home: h }), ['opencode']);
    await installer.gateReenableStep({ home: h, ask: null, write: () => {} });
    assert.ok(installer.gateHoldKeys.has('opencode'));
    const hooks = () => installer.installGlobalHooks({ targetHome: h, targetGemini: path.join(h, '.gemini'), harnesses: new Set(['opencode']) });
    hooks();
    assert.equal(flag().gate, false, 'unattended update keeps the gate off');
    installer.applyInstallOptions(h); // what Settings -> Go-gate does before re-applying
    hooks();
    assert.notEqual(flag().gate, false, 'an explicit "on" reaches OpenCode');
});

test('a temp HOME never touches the real go-gate service', { skip: process.platform === 'win32' }, () => {
    const h = path.join(tmp, 'svc-home');
    installer.installGlobalHooks({ targetHome: h, targetGemini: path.join(h, '.gemini'), harnesses: new Set(['claudecode']) });
    assert.ok(fs.existsSync(path.join(h, '.claude', 'hooks', 'go-gate-daemon.mjs')), 'the scripts are still installed');
    assert.ok(!fs.existsSync(serviceCalls), 'no launchctl/systemctl call');
});

test('Python MCP: an unchanged source is pre-warmed once, a failed run is retried', { skip: process.platform === 'win32' }, async () => {
    const calls = uvCalls;
    const fail = path.join(tmp, 'uv-fail');
    const mcpDir = path.join(home, 'mcp-py');
    const run = () => installer.installMcpsForTarget({ targetMcpDir: mcpDir, mcpConfigPath: path.join(home, 'mcp-py.json'), extraMcpConfigPaths: [] },
        { selectedMcps: ['blender-mcp'], mode: 'merge', platformValue: '2', creds: {} });
    const count = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter((l) => l.startsWith('run ')).length : 0);
    put(fail, '');
    await run();
    assert.equal(count(), 1);
    fs.rmSync(fail);
    await run();
    assert.equal(count(), 2, 'after a failure it runs again');
    await run();
    assert.equal(count(), 2, 'unchanged: nothing runs');
});
