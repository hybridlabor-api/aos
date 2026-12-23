// `gate` setting: validation, Settings menu row + apply, hook registration with the gate on and off. Temp HOME.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gate-'));
process.env.HOME = root;
process.env.USERPROFILE = root;
process.env.AOS_TEST_SANDBOX = '1';
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const p = require('../lib/v5/profile');
const menu = require('../lib/v5/menu');
const installer = require('../installer.js');

const GATE_NAMES = ['go-gate.mjs', 'go-gate-hook.mjs', 'go-token.mjs', 'go-grant.mjs'];
// Names actually wired as hook entries in the new daemon wiring (go-gate.mjs stays owned/dropped but is no longer a wired entry).
const GATE_WIRED = ['go-gate-hook.mjs', 'go-token.mjs', 'go-grant.mjs'];
const GRAPH_GATE = 'graph-gate.mjs';
let n = 0;
const mkHome = () => fs.mkdtempSync(path.join(root, `h${n++}-`));
const cmds = (s) => Object.values(s.hooks).flat().flatMap((e) => (e.hooks || []).map((h) => h.command)).join('\n');

test('validation: on/off kept, anything else is a problem and falls back to on', () => {
    assert.strictEqual(p.sanitizeSettings({ gate: 'off' }, null).settings.gate, 'off');
    assert.strictEqual(p.sanitizeSettings({ gate: 'on' }, null).settings.gate, 'on');
    for (const bad of ['maybe', true, null, 1]) {
        const r = p.sanitizeSettings({ gate: bad }, null);
        assert.strictEqual(r.settings.gate, undefined);
        assert.ok(r.problems.some((x) => x.includes('"gate"')));
    }
    assert.strictEqual(p.gateOf({}), 'on');
    assert.strictEqual(p.gateOf({ gate: 'off' }), 'off');
    assert.strictEqual(p.resolve({ profileGiven: false, noHooks: false, without: [] }, { gate: 'off' }).gateOn, false);
    assert.strictEqual(p.resolve({ profileGiven: false, noHooks: false, without: [] }, {}).gateOn, true);
});

test('only the GO gate hooks are switchable; graph-gate stays', () => {
    assert.deepStrictEqual(p.GATE_HOOKS, GATE_NAMES);
    assert.ok(!p.GATE_HOOKS.includes('conventional-commits.mjs') && !p.GATE_HOOKS.includes('env-file-protection.mjs'));
    assert.ok(!p.GATE_HOOKS.includes(GRAPH_GATE) && p.ALWAYS_HOOKS.includes(GRAPH_GATE), 'graph-gate is independent of the GO gate');
});

function fakeHost(home, extra = {}) {
    const calls = [];
    return {
        calls,
        detectInstallState: () => ({ isInstalled: true, localVersion: '4.0.0', installedModules: [] }),
        resolveTargetPaths: () => ({ targetSkillDir: path.join(home, 'skills'), targetMcpDir: path.join(home, 'mcp') }),
        moduleBasePath: () => path.join(home, '.agents'),
        isNewerVersion: (l, r) => l !== r,
        loadExistingEnv: () => ({}),
        PROVIDER_KEY_ENV_NAMES: {},
        applyInstallOptions: (h) => calls.push(`apply ${p.readSettings(h).gate || 'on'}`),
        activeHarnessKeys: () => new Set(['claudecode']),
        installGlobalHooks: () => calls.push('hooks'),
        ...extra,
    };
}

test('menu: row shows the state, choosing off writes the setting and applies it', async () => {
    const home = mkHome();
    const host = fakeHost(home);
    const out = [];
    let rowLabel; let warning;
    const ui = {
        select: async (msg, options) => {
            if (msg === 'Settings:') { rowLabel = options.find((o) => o.value === 'gate').label; return 'gate'; }
            warning = msg;
            return 'off';
        },
    };
    assert.strictEqual(await menu.settings(host, { home, write: (s) => out.push(s), ui }), 0);
    assert.strictEqual(rowLabel, 'Go-gate (now: on)');
    assert.match(warning, /do you want to activate it/);
    assert.match(out.join(''), /before they push, publish, change a version/);
    assert.strictEqual(p.readSettings(home).gate, 'off');
    assert.deepStrictEqual(host.calls, ['apply off', 'hooks']);

    let label2;
    await menu.settings(host, { home, write: () => {}, ui: { select: async (msg, options) => { label2 = options.find((o) => o.value === 'gate').label; return 'back'; } } });
    assert.strictEqual(label2, 'Go-gate (now: off)');
});

test('menu: unchanged choice writes nothing; host without apply machinery says next update/repair', async () => {
    const home = mkHome();
    const host = fakeHost(home);
    await menu.settings(host, { home, write: () => {}, ui: { select: async (msg) => (msg === 'Settings:' ? 'gate' : 'on') } });
    assert.deepStrictEqual(host.calls, []);
    assert.ok(!fs.existsSync(p.settingsFile(home)) || p.readSettings(home).gate === undefined);

    const bare = fakeHost(home, { installGlobalHooks: undefined });
    const out = [];
    await menu.settings(bare, { home, write: (s) => out.push(s), ui: { select: async (msg) => (msg === 'Settings:' ? 'gate' : 'off') } });
    assert.match(out.join(''), /applied on the next aos update or aos repair/);
    assert.strictEqual(p.readSettings(home).gate, 'off');
});

test('Claude settings.json: gate hooks absent when off, present when on, others stay', () => {
    const home = mkHome();
    const file = path.join(home, 'claude-settings.json');
    p.writeSettings(home, { disabled: [], gate: 'off' });
    installer.applyInstallOptions(home);
    installer.mergeBdbSettingsHooks(file);
    const off = cmds(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const g of GATE_NAMES) assert.ok(!off.includes(g), `${g} must not be registered`);
    assert.ok(off.includes(GRAPH_GATE), 'graph-gate stays registered with the gate off');
    assert.ok(off.includes('conventional-commits.mjs') && off.includes('env-file-protection.mjs'));

    p.writeSettings(home, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home);
    installer.mergeBdbSettingsHooks(file);
    const on = cmds(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const g of [...GATE_WIRED, GRAPH_GATE]) assert.ok(on.includes(g), `${g} must be registered again`);
});

test('Codex config.toml: go-gate stanza follows the setting, graph-gate stays', () => {
    const home = mkHome();
    const file = path.join(home, '.codex', 'config.toml');
    p.writeSettings(home, { disabled: [], gate: 'off' });
    installer.applyInstallOptions(home);
    installer.mergeCodexTomlHooks(file);
    const offToml = fs.readFileSync(file, 'utf8');
    assert.ok(!/go-gate(?:-hook)?\.mjs/.test(offToml), 'go-gate is not registered with the gate off');
    assert.match(offToml, /graph-gate\.mjs/, 'graph-gate stays registered with the gate off');
    p.writeSettings(home, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home);
    installer.mergeCodexTomlHooks(file);
    assert.match(fs.readFileSync(file, 'utf8'), /go-gate-hook\.mjs/);
    assert.match(fs.readFileSync(file, 'utf8'), /graph-gate\.mjs/);
});

test('agy hooks.json: aos-go-gate follows the setting, aos-graph-gate stays', () => {
    const home = mkHome();
    const file = path.join(home, '.gemini', 'config', 'hooks.json');
    const run = (gate) => {
        p.writeSettings(home, { disabled: [], gate });
        installer.applyInstallOptions(home);
        installer.mergeAntigravityHooks(file, { selfCheck: () => ({ status: 0, stdout: '', stderr: '' }) });
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    };
    const off = run('off');
    assert.ok(!off['aos-go-gate'] && off['aos-graph-gate'], 'graph-gate stays registered with the gate off');
    assert.ok(off['aos-conventional-commits'] && off['aos-env-protection']);
    const on = run('on');
    assert.ok(on['aos-go-gate'] && on['aos-graph-gate']);
});

// --- user feedback: an update must never re-enable a gate the user disabled ---

// A Claude settings.json that still wires AOS context/backstop hooks but no gate hook any more.
function wireClaudeWithoutGate(home) {
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({
        hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'node $HOME/.claude/hooks/conventional-commits.mjs', timeout: 10 }] }] },
    }));
}

test('update keeps gate off: setting off, step does nothing, hooks stay unregistered', async () => {
    const home = mkHome();
    wireClaudeWithoutGate(home);
    p.writeSettings(home, { disabled: [], gate: 'off' });
    installer.applyInstallOptions(home);
    let asked = false;
    await installer.gateReenableStep({ home, ask: async () => { asked = true; return true; }, write: () => {} });
    assert.strictEqual(asked, false, 'a gate off by setting is never asked about');
    assert.strictEqual(p.readSettings(home).gate, 'off');
    installer.mergeBdbSettingsHooks(path.join(home, '.claude', 'settings.json'));
    const cmdsTxt = cmds(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')));
    for (const g of GATE_NAMES) assert.ok(!cmdsTxt.includes(g), `${g} must stay unregistered`);
    assert.ok(cmdsTxt.includes(GRAPH_GATE), 'graph-gate stays registered with the gate off');
});

test('non-TTY update: gate hooks removed by hand stay absent, setting untouched, one line says so', async () => {
    const home = mkHome();
    wireClaudeWithoutGate(home);
    p.writeSettings(home, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home);
    const out = [];
    await installer.gateReenableStep({ home, ask: null, write: (s) => out.push(s) });
    assert.match(out.join(''), /not re-registered in Claude Code/);
    assert.match(out.join(''), /gogate|Settings/);
    assert.strictEqual(p.readSettings(home).gate, 'on', 'the setting itself is unchanged');
    assert.ok(installer.gateHoldKeys.has('claudecode'), 'this run holds the gate for claudecode');
    // The merge that the update would run now keeps the gate hooks out of exactly that harness.
    installer.mergeBdbSettingsHooks(path.join(home, '.claude', 'settings.json'));
    const kept = cmds(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')));
    for (const g of GATE_NAMES) assert.ok(!kept.includes(g), `${g} must not be re-added`);
    assert.ok(kept.includes(GRAPH_GATE), 'a go-gate hold never drops graph-gate');
    assert.ok(kept.includes('conventional-commits.mjs'));

    // Per-harness: a harness whose config still has the gate keeps it, even while claudecode is held.
    p.writeSettings(home, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home); // fresh run: clears the hold
    await installer.gateReenableStep({ home, ask: null, write: () => {} });
    const agyFile = path.join(home, '.gemini', 'config', 'hooks.json');
    fs.mkdirSync(path.dirname(agyFile), { recursive: true });
    fs.writeFileSync(agyFile, JSON.stringify({ 'aos-conventional-commits': { PreToolUse: [] }, 'aos-go-gate': { PreToolUse: [] } }));
    installer.mergeAntigravityHooks(agyFile, { selfCheck: () => ({ status: 0, stdout: '', stderr: '' }) });
    const agy = JSON.parse(fs.readFileSync(agyFile, 'utf8'));
    assert.ok(agy['aos-go-gate'], 'Antigravity still registers the gate: the hold is per harness');
    assert.ok(agy['aos-graph-gate'], 'Antigravity keeps graph-gate regardless of a claudecode hold');
});

test('TTY update: asking stores the answer in the gate setting', async () => {
    // No: stored as gate off, hooks stay absent, message says how to turn it back on.
    const home = mkHome();
    wireClaudeWithoutGate(home);
    p.writeSettings(home, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home);
    const out = [];
    await installer.gateReenableStep({ home, ask: async (m) => { assert.match(m, /^The go-gate is off in Claude Code\. Turn it back on\? \(y\/N\)$/); return false; }, write: (s) => out.push(s) });
    assert.strictEqual(p.readSettings(home).gate, 'off');
    assert.match(out.join(''), /Go-gate stays off in Claude Code/);
    installer.mergeBdbSettingsHooks(path.join(home, '.claude', 'settings.json'));
    const off = cmds(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')));
    for (const g of GATE_NAMES) assert.ok(!off.includes(g), `${g} stays absent after the answer no`);
    assert.ok(off.includes(GRAPH_GATE), 'graph-gate stays registered after the answer no');

    // Yes: the setting stays on and the merge re-registers the hooks.
    const home2 = mkHome();
    wireClaudeWithoutGate(home2);
    p.writeSettings(home2, { disabled: [], gate: 'on' });
    installer.applyInstallOptions(home2);
    await installer.gateReenableStep({ home: home2, ask: async () => true, write: () => {} });
    assert.ok(!installer.gateHoldKeys.has('claudecode'));
    installer.mergeBdbSettingsHooks(path.join(home2, '.claude', 'settings.json'));
    const on = cmds(JSON.parse(fs.readFileSync(path.join(home2, '.claude', 'settings.json'), 'utf8')));
    for (const g of [...GATE_WIRED, GRAPH_GATE]) assert.ok(on.includes(g), `${g} is registered again`);
});

test('gateMissing: graph-gate alone does not mask a removed go-gate', () => {
    const home = mkHome();
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: 'node "$HOME/.claude/hooks/aos-hooks.mjs" Stop graph-gate.mjs conventional-commits.mjs' }] }] } }));
    fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true });
    fs.writeFileSync(path.join(home, '.gemini', 'config', 'hooks.json'), JSON.stringify({ 'aos-conventional-commits': {}, 'aos-graph-gate': {} }));
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(home, '.codex', 'config.toml'), '# AOS:HOOKS:START\ncommand = "node graph-gate.mjs"\n# AOS:HOOKS:END\n');
    assert.deepStrictEqual(installer.gateMissingInHarnesses({ home }).sort(), ['antigravity', 'claudecode', 'codex']);
});

test('help text: 3-5 lines and only gogate modes that exist in the hook code', () => {
    const menu = require('../lib/v5/menu');
    const help = menu.GATE_HELP;
    const lines = help.split('\n').filter((l) => l.trim());
    assert.ok(lines.length >= 3 && lines.length <= 5, `help block is 3-5 lines, got ${lines.length}`);

    // The real command surface, read from the hook code: the subcommand list in go-gate.mjs plus `grant` in go-grant.mjs.
    const gateSrc = fs.readFileSync(path.join(__dirname, '..', '.claude', 'hooks', 'go-gate.mjs'), 'utf8');
    const grantSrc = fs.readFileSync(path.join(__dirname, '..', '.claude', 'hooks', 'go-grant.mjs'), 'utf8');
    const parseList = /\["hard", "soft", "off", "status"\]/.test(gateSrc) ? ['hard', 'soft', 'off', 'status'] : null;
    assert.ok(parseList, 'go-gate.mjs no longer parses [hard, soft, off, status] as gogate subcommands - update this test');
    assert.ok(/gogate grant <scope/.test(grantSrc), 'go-grant.mjs no longer documents `gogate grant <scope...>` - update this test');
    const real = new Set([...parseList, 'grant']);

    const used = [...help.matchAll(/gogate (\w+)/g)].map((m) => m[1]);
    assert.ok(used.length >= 3, 'the help names how to control the gate');
    for (const m of used) assert.ok(real.has(m), `help names "gogate ${m}", which is not a real gogate command`);
    assert.ok(!/\bwork\b/.test(help), '"work" is a gate-profile config value, not a gogate command: never name it here');
});

test('help block: shown under the Settings row question, and after update when the gate is off', async () => {
    const home = mkHome();
    const host = fakeHost(home);
    const out = [];
    await menu.settings(host, { home, write: (s) => out.push(s), ui: { select: async (msg, options) => (msg === 'Settings:' ? 'gate' : (options.some((o) => o.value === 'on') ? 'on' : 'back')) } });
    assert.match(out.join(''), /gogate off in the chat/, 'the Settings gate row prints the mode help under the question');

    // (b) after update: the helper update() calls prints the block only when the setting is off.
    const silent = [];
    p.writeSettings(home, { disabled: [], gate: 'on' });
    menu.printGateHelpIfOff(home, (s) => silent.push(s));
    assert.strictEqual(silent.join(''), '');
    p.writeSettings(home, { disabled: [], gate: 'off' });
    menu.printGateHelpIfOff(home, (s) => silent.push(s));
    assert.match(silent.join(''), /gogate hard/);
});

// --- the go-gate is opt-in, for every harness or single ones ---

const ALL = new Set(['claudecode', 'codex', 'antigravity', 'opencode', 'cursor']);
const uiOf = (choice, picked) => {
    const seen = [];
    const rec = (answer) => async (m, options, initial) => { seen.push({ options: options.map((o) => o.value), initial }); return answer; };
    return { seen, select: rec(choice), multi: rec(picked) };
};

test('gateHarnesses: known names kept, nonsense ignored, on for exactly those', () => {
    assert.deepStrictEqual(p.sanitizeSettings({ gate: 'on', gateHarnesses: ['codex', 'nope', 'claudecode'] }, null).settings.gateHarnesses, ['claudecode', 'codex']);
    for (const bad of [[], ['nope'], 'codex', null]) {
        const r = p.sanitizeSettings({ gateHarnesses: bad }, null);
        assert.strictEqual(r.settings.gateHarnesses, undefined);
        assert.ok(r.problems.some((x) => x.includes('"gateHarnesses"')));
    }
    const st = { gate: 'on', gateHarnesses: ['codex'] };
    assert.deepStrictEqual(p.GATE_HARNESSES.filter((k) => p.gateWanted(st, k)), ['codex']);
    assert.deepStrictEqual(p.GATE_HARNESSES.filter((k) => p.gateWanted({}, k)), p.GATE_HARNESSES);
    assert.deepStrictEqual(p.GATE_HARNESSES.filter((k) => p.gateWanted({ ...st, gate: 'off' }, k)), []);
});

test('the question: all, single harnesses, off, back', async () => {
    const { askGate, describeGate } = require('../lib/v5/gate-choice');
    const st = { disabled: [], profile: 'full' };
    let ui = uiOf('some', ['opencode', 'claudecode']);
    let r = await askGate({ ui, st, installed: ALL, initial: 'off' });
    assert.deepStrictEqual(r, { ...st, gate: 'on', gateAsked: true, gateHarnesses: ['claudecode', 'opencode'] });
    assert.strictEqual(describeGate(r), 'on: Claude Code, OpenCode');
    assert.strictEqual(ui.seen[0].initial, 'off');
    assert.deepStrictEqual(ui.seen[1].options, p.GATE_HARNESSES, 'only harnesses that can run the gate are offered');
    ui = uiOf('on');
    r = await askGate({ ui, st: r, installed: ALL });
    assert.strictEqual(ui.seen[0].initial, 'some', 'a stored selection is preselected');
    assert.deepStrictEqual(r, { ...st, gate: 'on', gateAsked: true }, 'on for all drops the old selection');
    assert.strictEqual((await askGate({ ui: uiOf('some', []), st, installed: ALL })).gate, 'off', 'nothing picked is off');
    assert.strictEqual(await askGate({ ui: uiOf('back'), st, installed: ALL }), null);
    ui = uiOf('on');
    await askGate({ ui, st, installed: new Set(['codex']) });
    assert.deepStrictEqual(ui.seen[0].options, ['off', 'on'], 'one harness: no selection step');
});

test('update asks an existing install once and never unattended', async () => {
    const { askGateOnce } = require('../lib/v5/gate-choice');
    const home = mkHome();
    const out = [];
    const ask = (o) => askGateOnce({ home, ui: uiOf('some', ['codex']), installed: ALL, write: (s) => out.push(s), ...o });
    assert.strictEqual(await ask({ unattended: true }), false);
    assert.strictEqual(p.readSettings(home).gate, undefined, 'unattended keeps what is there');
    assert.strictEqual(await ask(), true);
    assert.match(out.join(''), /Go-gate \(optional\)/);
    assert.deepStrictEqual(p.readSettings(home).gateHarnesses, ['codex']);
    assert.strictEqual(await ask({ ui: uiOf('off') }), false, 'asked only once');
    assert.strictEqual(p.readSettings(home).gate, 'on');
});

test('fresh install without a question is off, an existing one keeps its gate', () => {
    const fresh = mkHome();
    installer.persistGateChoice(null, { fresh: true, home: fresh });
    assert.strictEqual(p.readSettings(fresh).gate, 'off');
    const old = mkHome();
    installer.persistGateChoice(null, { fresh: false, home: old });
    assert.strictEqual(p.readSettings(old).gate, undefined);
    const chosen = mkHome();
    p.writeSettings(chosen, { disabled: [], profile: 'full', gate: 'on', gateHarnesses: ['codex'] });
    installer.persistGateChoice({ gate: 'on', gateAsked: true, gateHarnesses: ['opencode'] }, { fresh: true, home: chosen });
    const st = p.readSettings(chosen);
    assert.deepStrictEqual([st.gate, st.gateHarnesses, st.profile], ['on', ['opencode'], 'full']);
});

test('single harness: wired there, nowhere else, and never reported as removed by hand', async () => {
    const home = mkHome();
    p.writeSettings(home, { disabled: [], gate: 'on', gateHarnesses: ['codex'] });
    installer.applyInstallOptions(home);
    const claude = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(claude), { recursive: true });
    installer.mergeBdbSettingsHooks(claude);
    const agy = path.join(home, '.gemini', 'config', 'hooks.json');
    installer.mergeAntigravityHooks(agy, { selfCheck: () => ({ status: 0, stdout: '', stderr: '' }) });
    const codex = path.join(home, '.codex', 'config.toml');
    installer.mergeCodexTomlHooks(codex);
    const text = cmds(JSON.parse(fs.readFileSync(claude, 'utf8')));
    for (const g of GATE_NAMES) assert.ok(!text.includes(g), `${g} must not be in Claude Code`);
    assert.ok(text.includes(GRAPH_GATE));
    assert.ok(!JSON.parse(fs.readFileSync(agy, 'utf8'))['aos-go-gate']);
    assert.match(fs.readFileSync(codex, 'utf8'), /go-gate-hook\.mjs/);
    await installer.gateReenableStep({ home, ask: async () => assert.fail('asked although the choice is stored'), write: () => {} });
    assert.strictEqual(installer.gateHoldKeys.size, 0);
});
