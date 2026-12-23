'use strict';
// Interactive wizard order (first-run click-through): platform FIRST, then
// profile/mode, memory, context, team/router, and exactly ONE MCP step last
// (folder MCPs + media/event servers together). Regression pin for the old
// flow, which asked for media MCPs before the platform and then asked for
// MCPs again after the Router step.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'installer.js'), 'utf8');
const MEDIA = ['bdb_grandma3_mcp', 'bdb_resolume_mcp', 'bdb_td_backup', 'bdb_unreal_mcp'];

test('wizard steps run in the desired order: platforms first, one MCP step after Router', () => {
    const m = /const steps = \[\s*stepPlatforms,([\s\S]*?)\];/.exec(SRC);
    assert.ok(m, 'steps array found');
    const order = ['stepPlatforms', ...[...m[1].matchAll(/step\w+/g)].map((x) => x[0])];
    assert.deepEqual(order, [
        'stepPlatforms',
        'stepTier',
        'stepMode',
        'stepCustomPaths',
        'stepMemory',
        'stepContextProfile',
        'stepRouter',
        'stepMcps',
        'stepCredentials',
        'stepUpdates',
        'stepGate',
        'stepReview',
    ]);
});

test('no separate early media-MCP prompt remains; MCP selection happens once, merged', () => {
    assert.doesNotMatch(SRC, /stepMediaServers/);
    assert.doesNotMatch(SRC, /message: 'Media MCP servers/);
    const interactive = SRC.match(/await promptMcpSelection\(ctx\.tier/g) || [];
    assert.strictEqual(interactive.length, 1, 'exactly one interactive MCP prompt call');
    const stepMcps = /const stepMcps = async[\s\S]*?const stepCredentials/.exec(SRC);
    assert.ok(stepMcps, 'stepMcps found');
    assert.match(stepMcps[0], /mediaSet/, 'stepMcps splits gateway media names out of the combined selection');
    assert.match(stepMcps[0], /selectedMediaServers/, 'stepMcps records the media part separately');
    assert.match(stepMcps[0], /mediaOpts/, 'stepMcps passes the media options into the single prompt');
});

test('non-interactive promptMcpSelection is unchanged: media opts add nothing under -y or --mcps', { timeout: 120000 }, () => {
    const run = (extra) => {
        const script = `const i = require('./installer.js'); i.promptMcpSelection('1', { mediaInitial: ${JSON.stringify(MEDIA)}, mediaDetected: [] }).then((s) => console.log('SEL=' + JSON.stringify(s)));`;
        const out = execFileSync(process.execPath, ['-e', script, '--', ...extra], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
        return JSON.parse(/SEL=(.*)/.exec(out)[1]);
    };
    const autoYes = run(['-y']);
    assert.deepEqual(autoYes.filter((m) => MEDIA.includes(m)), [], '-y must not gain gateway media servers from mediaOpts');
    assert.ok(autoYes.includes('memb-mcp'), 'core MCP still selected under -y');
    const mcpsNone = run(['-y', '--mcps=none']);
    assert.deepEqual(mcpsNone.filter((m) => MEDIA.includes(m)), [], '--mcps=none must not gain gateway media servers');
});

test('wizard no longer offers sunsetting modules, SaaS tools, Codenotch, or the status/allow prompt', () => {
    // Sunsetting modules are out of the interactive picker (and --modules=all); their
    // registry/uninstall code in lib/v5/packages.js is deliberately untouched.
    for (const label of [
        'BDB Synapse (3D Codebase Visualizer)',
        'BDB OS Remote Gateway (Zero-Trust Tailscale Multiplexer)',
        'AO Agent Orchestrator (Session telemetry & WebUI)',
        'BDB Creator Extension (Generative 3D, Video & ComfyUI)',
    ]) {
        assert.ok(!SRC.includes(label), `${label} must not be an installer option label`);
    }
    assert.doesNotMatch(SRC, /Install BDB SAAS SERVER MGMT tools/, 'no separate SaaS server-mgmt prompt');
    assert.doesNotMatch(SRC, /allow read-only aos status\/doctor commands without prompts/, 'no status/doctor allow prompt in the wizard');
    assert.doesNotMatch(SRC, /message: 'Install BDB AO Codenotch\?/, 'no Codenotch wizard prompt');
    assert.match(SRC, /codenotchMode\(\) === 'force'/, 'Codenotch installs only when explicitly forced');
    // OpenWiki blank-model prompt must carry an explicit empty placeholder/initial value so
    // Clack never renders a submitted blank as the literal "undefined".
    assert.match(SRC, /Model name \(free text; blank = the OpenWiki daemon's own default\)[^}]*placeholder: '',\s*\n\s*initialValue: enteredModel \|\| ''/, 'model prompt pins placeholder/initialValue to blank');
});

test('Rust + Tauri is default-included under -y (pre-selected interactively, excluded only via --without)', { timeout: 120000 }, () => {
    const run = (script) => {
        const out = execFileSync(process.execPath, ['-e', script, '--', '-y'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
        return JSON.parse(/SEL=(.*)/.exec(out)[1]);
    };
    const script = `const i = require('./installer.js'); const mods = [{ id: 'rustauri', name: 'rustauri', fn: async () => true }, { id: 'memb', name: 'memb', fn: async () => true }]; i.promptOptionalModules([], [], mods).then((s) => console.log('SEL=' + JSON.stringify(s)));`;
    assert.deepEqual(run(script), ['rustauri'], '-y with no --modules still installs Rust + Tauri by default');
    assert.match(SRC, /if \(uninstalled\.some\(\(m\) => m\.id === 'rustauri'\)\) preselect\.push\('rustauri'\)/, 'interactive picker pre-selects rustauri');
});
