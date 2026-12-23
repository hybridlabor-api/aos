// Design plugin (bdb-aos-design): choice, per-harness install/refresh, Codex list timeout, recorded-only uninstall.
// Fake runners and temp homes only; no real claude, codex or agy.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('../lib/codex-plugin-install');
const agy = require('../lib/agy-plugin-install');
const pm = require('../lib/plugin-migration');
const ur = require('../lib/uninstall-records');

const ROOT = path.join(__dirname, '..');
const V = require('../package.json').version;
const tmps = [];
after(() => { for (const d of tmps) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-design-')); tmps.push(d); return d; };

// Stateful stand-in for `codex plugin ...` with the bdb-aos marketplace configured.
function fakeCodex({ marketplace = true, installed = null, enabled = true, timeout = false, failAdd = false } = {}) {
  const calls = [];
  const st = { installed };
  const run = (cmd, args) => {
    calls.push(args.join(' '));
    if (args[1] === 'list') {
      if (timeout) return { status: 127, stdout: '', stderr: 'timed out after 30 s' };
      const src = { sourceType: 'local', source: ROOT };
      const row = (id) => ({ pluginId: id, name: id.split('@')[0], marketplaceName: 'bdb-aos', marketplaceSource: src });
      const installed = st.installed ? [{ ...row('bdb-aos-design@bdb-aos'), version: st.installed, enabled }] : [];
      const available = marketplace ? [row('bdb-aos@bdb-aos'), ...(st.installed ? [] : [row('bdb-aos-design@bdb-aos')])] : [];
      return { status: 0, stdout: JSON.stringify({ installed, available: marketplace ? available : [] }), stderr: '' };
    }
    if (args[1] === 'add') { if (failAdd) return { status: 1, stdout: '', stderr: 'boom' }; st.installed = V; }
    if (args[1] === 'remove') st.installed = null;
    return { status: 0, stdout: 'ok', stderr: '' };
  };
  return { run, calls };
}
const designCodex = (f, extra = {}) => cp.installCodexDesignPlugin({ home: tmp(), version: V, run: f.run, hasCodex: () => true, ...extra });

test('choice: non-interactive without flag or stored answer never asks and never installs', async () => {
  const saved = [];
  const lines = [];
  const want = await pm.applyDesignPluginChoice({ settings: {}, save: (s) => saved.push(s), flag: undefined, interactive: false, ask: () => { throw new Error('must not ask'); }, step: (m) => lines.push(m) });
  assert.equal(want, false);
  assert.deepEqual(saved, []);
  assert.match(lines.join('\n'), /not installed \(not asked/);
});

test('choice: the flag stores its answer; a stored answer is used without asking', async () => {
  const saved = [];
  assert.equal(await pm.applyDesignPluginChoice({ settings: {}, save: (s) => saved.push(s), flag: true, interactive: false, ask: () => { throw new Error('no'); } }), true);
  assert.deepEqual(saved, [{ designPlugin: true }]);
  assert.equal(await pm.applyDesignPluginChoice({ settings: { designPlugin: true }, save: () => { throw new Error('no save'); }, interactive: false, ask: () => { throw new Error('no'); } }), true);
});

test('choice: asked once when interactive; a cancelled prompt is not stored', async () => {
  const saved = [];
  let asked = 0;
  assert.equal(await pm.applyDesignPluginChoice({ settings: {}, save: (s) => saved.push(s), interactive: true, ask: async () => { asked++; return true; } }), true);
  assert.deepEqual(saved, [{ designPlugin: true }]);
  assert.equal(asked, 1);
  const cancelled = [];
  assert.equal(await pm.applyDesignPluginChoice({ settings: {}, save: (s) => cancelled.push(s), interactive: true, ask: async () => undefined }), false);
  assert.deepEqual(cancelled, []);
});

test('parseDesignPluginFlag: --design-plugin and --no-design-plugin, last one wins', () => {
  assert.equal(pm.parseDesignPluginFlag(['node', 'x', '--design-plugin']), true);
  assert.equal(pm.parseDesignPluginFlag(['node', 'x', '--design-plugin', '--no-design-plugin']), false);
  assert.equal(pm.parseDesignPluginFlag(['node', 'x']), undefined);
});

test('Codex design: not chosen and not installed means no add at all', () => {
  const f = fakeCodex();
  const r = designCodex(f, { wanted: false });
  assert.ok(r.ok);
  assert.deepEqual(r.lines, []);
  assert.ok(!f.calls.some((c) => c.startsWith('plugin add')));
});

test('Codex design: chosen fresh install adds the plugin and records ownership', () => {
  const h = tmp();
  const f = fakeCodex();
  const r = designCodex(f, { home: h, wanted: true });
  assert.ok(r.ok && r.changed);
  assert.ok(f.calls.includes('plugin add bdb-aos-design@bdb-aos'));
  assert.ok(!f.calls.some((c) => c.includes('marketplace add')));
  assert.deepEqual(JSON.parse(fs.readFileSync(cp.statePath(h, 'bdb-aos-design'), 'utf8')), { installedPlugin: true, version: V });
});

test('Codex design: a plugin the user disabled stays disabled, nothing is added', () => {
  const f = fakeCodex({ installed: '0.0.1', enabled: false });
  const r = designCodex(f, { wanted: true });
  assert.ok(!f.calls.some((c) => c.startsWith('plugin add')));
  assert.match(r.lines.join('\n'), /leaving it disabled/);
});

test('Codex design: a list timeout is a warning with the manual commands, not a throw', () => {
  const f = fakeCodex({ timeout: true });
  const r = designCodex(f, { wanted: true });
  assert.equal(r.ok, false);
  const text = r.lines.join('\n');
  assert.match(text, /timed out after 30 s/);
  assert.match(text, /run: codex plugin add bdb-aos-design@bdb-aos/);
});

test('Codex design: no bdb-aos marketplace is reported when a design plugin was chosen', () => {
  const f = fakeCodex({ marketplace: false });
  const r = designCodex(f, { wanted: true });
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /marketplace bdb-aos NOT|not configured/);
});

test('Codex design: missing codex is skipped quietly unless chosen', () => {
  const quiet = cp.installCodexDesignPlugin({ home: tmp(), version: V, wanted: false, hasCodex: () => false, run: () => { throw new Error('no run'); } });
  assert.ok(quiet.ok);
  assert.deepEqual(quiet.lines, []);
  const chosen = cp.installCodexDesignPlugin({ home: tmp(), version: V, wanted: true, hasCodex: () => false, run: () => { throw new Error('no run'); } });
  assert.ok(chosen.ok);
  assert.match(chosen.lines.join('\n'), /codex not found/);
});

test('Codex design: uninstall removes only the plugin AOS recorded, never the marketplace', () => {
  const h = tmp();
  designCodex(fakeCodex(), { home: h, wanted: true });
  const f = fakeCodex({ installed: V });
  const r = cp.uninstallCodexPlugin({ home: h, run: f.run, hasCodex: () => true, plugin: 'bdb-aos-design' });
  assert.deepEqual(f.calls, ['plugin remove bdb-aos-design@bdb-aos']);
  assert.match(r.lines.join('\n'), /Codex design plugin: codex plugin remove bdb-aos-design@bdb-aos ok/);
  assert.ok(!fs.existsSync(cp.statePath(h, 'bdb-aos-design')));
});

test('Codex design: a design plugin the user installed before AOS is never removed', () => {
  const f = fakeCodex({ installed: V });
  designCodex(f, { wanted: true });
  const h = tmp();
  const calls = [];
  cp.uninstallCodexPlugin({ home: h, run: (c, a) => { calls.push(a.join(' ')); return { status: 0 }; }, hasCodex: () => true, plugin: 'bdb-aos-design' });
  assert.deepEqual(calls, []);
});

test('Codex bdb-aos: a list timeout reports the failure with manual commands and does not throw', () => {
  const f = fakeCodex({ timeout: true });
  const r = cp.installCodexPlugin({ home: tmp(), pkgRoot: ROOT, version: V, run: f.run, hasCodex: () => true });
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /plugin list FAILED \(timed out after 30 s\)[\s\S]*run: codex plugin marketplace add/);
});

// Claude CLI stand-in: `table` maps an argument string to a result.
function fakeClaude(table) {
  const calls = [];
  const cli = (args) => { calls.push(args.join(' ')); return table[args.join(' ')] || { ok: true, stdout: '', stderr: '' }; };
  return { cli, calls };
}
const MKT = '  ❯ bdb-marketplace\n    Source: GitHub (hybridlabor-api/aos)\n';

test('Claude design: a disabled plugin stays disabled (no enable call)', () => {
  const c = fakeClaude({
    'plugin marketplace list': { ok: true, stdout: MKT },
    'plugin list': { ok: true, stdout: '  ❯ bdb-aos-design@bdb-marketplace\n    Status: disabled\n    Version: 0.0.1\n' },
  });
  const r = pm.ensureClaudePlugin({ cli: c.cli, version: V, mayReplace: false, plugin: 'bdb-aos-design', keepDisabled: true });
  assert.ok(r.ok);
  assert.ok(!c.calls.some((x) => x.startsWith('plugin enable') || x.startsWith('plugin update')));
  assert.match(r.lines.join('\n'), /leaving it disabled/);
});

test('Claude design: not installed yet means a plugin install of bdb-aos-design@bdb-marketplace', () => {
  const c = fakeClaude({ 'plugin marketplace list': { ok: true, stdout: MKT } });
  const r = pm.ensureClaudePlugin({ cli: c.cli, version: V, mayReplace: false, plugin: 'bdb-aos-design' });
  assert.ok(r.ok);
  assert.ok(c.calls.includes('plugin install bdb-aos-design@bdb-marketplace'));
});

test('Claude design: a missing claude CLI is reported as not found, so the caller can skip it', () => {
  const r = pm.ensureClaudePlugin({ cli: () => ({ ok: false, missing: true }), version: V, mayReplace: false, plugin: 'bdb-aos-design' });
  assert.equal(r.ok, false);
  assert.match(r.lines.join(' '), /CLI was not found/);
});

// agy stand-in: `list` answers with the given imports and opt-in config; install/uninstall record their args.
function fakeAgy({ imports = [], installStatus = 0, installErr = '' } = {}) {
  const calls = [];
  const runner = (args) => {
    calls.push(args.join(' '));
    if (args[1] === 'list') return { status: 0, stdout: JSON.stringify({ imports }), stderr: '' };
    if (args[1] === 'install') return { status: installStatus, stdout: '', stderr: installErr };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { runner, calls };
}

test('agy design: not chosen and not installed does nothing', () => {
  const f = fakeAgy();
  const r = agy.runDesign({ srcDir: ROOT, home: tmp(), wanted: false, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(r.status, 'skipped');
  assert.deepEqual(f.calls, ['plugin list']);
});

test('agy design: chosen installs the checkout directory and records it', () => {
  const h = tmp();
  const f = fakeAgy();
  const r = agy.runDesign({ srcDir: ROOT, home: h, wanted: true, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(r.status, 'installed');
  assert.deepEqual(f.calls, ['plugin list', `plugin install ${path.join(ROOT, 'plugins', 'bdb-aos-design')}`]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h, '.agents', '.bdb-agy-design-plugin.json'), 'utf8')).plugin, 'bdb-aos-design');
});

test('agy design: a disabled plugin stays disabled', () => {
  const h = tmp();
  fs.mkdirSync(path.join(h, '.gemini', 'config'), { recursive: true });
  fs.writeFileSync(path.join(h, '.gemini', 'config', 'config.json'), JSON.stringify({ plugins: { 'bdb-aos-design': { enabled: false } } }));
  const f = fakeAgy({ imports: [{ name: 'bdb-aos-design' }] });
  const r = agy.runDesign({ srcDir: ROOT, home: h, wanted: true, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(r.status, 'disabled');
  assert.ok(!f.calls.some((c) => c.startsWith('plugin install')));
});

test('agy design: a failed install is status failed, ending in the manual command', () => {
  const f = fakeAgy({ installStatus: 1, installErr: 'agy: refused' });
  const warned = [];
  const r = agy.runDesign({ srcDir: ROOT, home: tmp(), wanted: true, runner: f.runner, log: { step() {}, warn: (m) => warned.push(m) } });
  assert.equal(r.status, 'failed');
  assert.match(r.lines[r.lines.length - 1], /Run manually: agy plugin install .*bdb-aos-design  &&  agy plugin enable bdb-aos-design$/);
  assert.equal(warned.length, 1);
});

test('agy design: a package without plugins/bdb-aos-design is a failure only when chosen', () => {
  const empty = tmp();
  const f = fakeAgy();
  const quiet = agy.runDesign({ srcDir: empty, home: tmp(), wanted: false, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(quiet.status, 'skipped');
  const loud = agy.runDesign({ srcDir: empty, home: tmp(), wanted: true, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(loud.status, 'failed');
  assert.match(loud.lines[0], /missing from this package/);
  assert.deepEqual(f.calls, []);
});

test('agy design uninstall: removes only the design plugin it recorded', () => {
  const h = tmp();
  agy.runDesign({ srcDir: ROOT, home: h, wanted: true, runner: fakeAgy().runner, log: { step() {}, warn() {} } });
  const f = fakeAgy();
  const r = agy.uninstall({ home: h, design: true, runner: f.runner, log: { step() {}, warn() {} } });
  assert.equal(r.status, 'uninstalled');
  assert.deepEqual(f.calls, ['plugin uninstall bdb-aos-design']);
  assert.ok(!fs.existsSync(path.join(h, '.agents', '.bdb-agy-design-plugin.json')));
});

test('uninstall records: the design plugin is recorded apart from bdb-aos and reversed alone', () => {
  const h = tmp();
  const seen = [];
  const cli = ur.recordingCli(h, (args) => { seen.push(args.join(' ')); return { ok: true, stdout: '', stderr: '' }; });
  cli(['plugin', 'install', 'bdb-aos-design@bdb-marketplace']);
  assert.deepEqual(ur.readRecords(h).claude, { designPlugin: true });
  const calls = [];
  ur.reverseClaude({ home: h, dryRun: false, runner: (args) => { calls.push(args.join(' ')); return { ok: true, stdout: '', stderr: '' }; }, injected: true, env: {} });
  assert.deepEqual(calls, ['plugin uninstall bdb-aos-design@bdb-marketplace']);
  assert.equal(ur.readRecords(h).claude.designPlugin, undefined);
  assert.equal(seen.length, 1);
});
