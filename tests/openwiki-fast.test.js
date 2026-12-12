// OpenWiki update speed (551): semver-gated install, 6 h cached latest lookup, failed-upgrade warning,
// daemon/visualizer already-current skip, and the stored-key lookup. Offline: injected run + temp HOME.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-owfast-'));
process.env.HOME = ROOT;
process.env.USERPROFILE = ROOT;
for (const k of ['OPENROUTER_API_KEY', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'GEMINI_API_KEY', 'OPENWIKI_PROVIDER', 'GROQ_API_KEY']) delete process.env[k];
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const pk = require('../lib/v5/packages');
const versions = require('../lib/v5/versions');
const menu = require('../lib/v5/menu');
const installer = require('../installer.js');
const { isNewerVersion } = require('../lib/update-check');

let n = 0;
const mkHome = () => fs.mkdtempSync(path.join(ROOT, `h${n++}-`));
const NOW = 1700000000000;

function owCtx(over = {}) {
    const calls = [];
    const logs = [];
    const c = {
        home: mkHome(),
        owVersion: () => '0.9.0',
        now: NOW,
        log: (m) => logs.push(m),
        host: {
            isNewerVersion,
            refreshOpenWikiSilently: async (opts) => { calls.push(['refresh', opts]); return true; },
        },
        run: async (cmd, args) => { calls.push([cmd, ...args]); return { status: 0, stdout: '', stderr: '' }; },
        ...over,
    };
    return { c, calls, logs };
}
const installs = (calls) => calls.filter((x) => x[0] === 'npm' && x.includes('install'));

test('up-to-date install skips the npm install and the daemon refresh', async () => {
    const { c, calls, logs } = owCtx({ target: '0.9.0' });
    const r = await pk.owUpdate(c);
    assert.deepEqual(installs(calls), []);
    assert.ok(!calls.some((x) => x[0] === 'refresh'), 'daemon/visualizer not reinstalled when nothing changed');
    assert.strictEqual(r.unchanged, true);
    assert.ok(logs.some((m) => m.includes('OpenWiki 0.9.0 up to date')), logs.join('; '));
});

test('newer install than the target also skips', async () => {
    const { c, calls } = owCtx({ target: '0.9.0', owVersion: () => '0.10.0' });
    const r = await pk.owUpdate(c);
    assert.deepEqual(installs(calls), []);
    assert.strictEqual(r.skipped, true);
});

test('older install upgrades to the exact target and refreshes as changed', async () => {
    const { c, calls } = owCtx({ target: '0.9.0', owVersion: () => '0.8.0' });
    const r = await pk.owUpdate(c);
    assert.deepEqual(installs(calls), [['npm', 'install', '-g', 'openwiki@0.9.0']]);
    assert.ok(calls.some((x) => x[0] === 'refresh' && x[1] && x[1].changed === true));
    assert.strictEqual(r, '');
});

test('missing install still installs when the target is known', async () => {
    const { c, calls } = owCtx({ target: '0.9.0', owVersion: () => null });
    await pk.owUpdate(c);
    assert.deepEqual(installs(calls), [['npm', 'install', '-g', 'openwiki@0.9.0']]);
});

test('lookup failure skips the upgrade and never blocks (fail open)', async () => {
    const { c, calls, logs } = owCtx({ owVersion: () => '0.8.0', owLatest: async () => { throw new Error('offline'); } });
    const r = await pk.owUpdate(c);
    assert.deepEqual(installs(calls), []);
    assert.strictEqual(r.skipped, true);
    assert.ok(logs.some((m) => /^WARN OpenWiki not upgraded: version lookup failed/.test(m)), logs.join('; '));
});

test('latest lookup is cached in ~/.aos/cache and reused within 6 h', async () => {
    let views = 0;
    const seen = [];
    const { c } = owCtx({
        owVersion: () => '0.8.0',
        run: async (cmd, args) => {
            seen.push([cmd, ...args]);
            if (args[0] === 'view') { views++; return { status: 0, stdout: '0.9.0\n', stderr: '' }; }
            return { status: 0, stdout: '', stderr: '' };
        },
    });
    await pk.owUpdate(c);
    await pk.owUpdate(c);
    assert.strictEqual(views, 1, 'second update within 6 h reuses the cache');
    const cacheFile = path.join(c.home, '.aos', 'cache', 'openwiki-latest.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(cacheFile, 'utf8')), { v: '0.9.0', t: NOW });
    const stale = { v: '0.9.0', t: NOW - 7 * 3600 * 1000 };
    fs.writeFileSync(cacheFile, JSON.stringify(stale));
    await pk.owUpdate(c);
    assert.strictEqual(views, 2, 'lookup repeats after the 6 h TTL');
});

test('a failed lookup through run() also skips (non-zero view exit)', async () => {
    const { c, calls } = owCtx({
        owVersion: () => '0.8.0',
        run: async (cmd, args) => { calls.push([cmd, ...args]); if (args[0] === 'view') throw new Error('npm error network'); return { status: 0, stdout: '' }; },
    });
    const r = await pk.owUpdate(c);
    assert.strictEqual(r.skipped, true);
    assert.deepEqual(installs(calls), []);
});

test('failed upgrade of a working install is a warning; old install kept, daemon not refreshed', async () => {
    const { c, calls, logs } = owCtx({
        target: '0.9.0',
        owVersion: () => '0.8.0',
        run: async () => { throw new Error('npm error code EBADENGINE\nnode-gyp: no Python found'); },
    });
    const r = await pk.owUpdate(c);
    assert.strictEqual(r.skipped, true);
    assert.ok(logs.some((m) => m === 'WARN OpenWiki not upgraded: npm error code EBADENGINE'), logs.join('; '));
    assert.ok(!calls.some((x) => x[0] === 'refresh'), 'no daemon refresh against a half-upgraded CLI');
});

test('failed first-time install still throws (step reports Broken)', async () => {
    const { c } = owCtx({
        target: '0.9.0',
        owVersion: () => null,
        run: async () => { throw new Error('npm error build failed'); },
    });
    await assert.rejects(() => pk.owUpdate(c), /npm error build failed/);
});

test('banner parsing finds a version anywhere, else the ok sentinel', () => {
    assert.strictEqual(pk.parseOwVersion('OpenWiki v0.5.0'), '0.5.0');
    assert.strictEqual(pk.parseOwVersion('some header\nOpenWiki version 0.9.0 released'), '0.9.0');
    assert.strictEqual(pk.parseOwVersion('no version here'), 'ok');
    assert.strictEqual(pk.parseOwVersion(''), null);
});

test('versions check: a non-semver local (ok) is never declared outdated', async () => {
    const home = mkHome();
    const rows = await versions.checkAll(
        [{ id: 'openwiki', npm: 'openwiki', local: 'ok' }, { id: 'openwiki2', npm: 'openwiki', local: '0.8.0' }],
        { home, now: NOW, npmView: async () => '0.9.0', isNewer: isNewerVersion },
    );
    assert.strictEqual(rows[0].outdated, false);
    assert.strictEqual(rows[1].outdated, true);
});

// ---- installer: stored OpenWiki key (promptCredentials must not re-ask) ------------------------------
const runInstallerHome = (h, code) => {
    const r = spawnSync(process.execPath, ['-e', `const i = require(${JSON.stringify(path.join(__dirname, '..', 'installer.js'))}); (async () => { ${code} })();`], {
        encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, HOME: h, USERPROFILE: h },
    });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout + r.stderr;
};
const writeHome = (h, rel, text) => {
    const p = path.join(h, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, { mode: 0o600 });
};

test('key only in ~/.openwiki/.env (no provider line) is found; the unattended path reuses it', () => {
    const h = mkHome();
    writeHome(h, '.openwiki/.env', 'GEMINI_API_KEY=sk-TESTONLY-ow\n');
    writeHome(h, '.aos/secrets.env', 'GITHUB_PERSONAL_ACCESS_TOKEN=ghp_TESTONLY\n');
    // stdout is piped in the child, so isAutoYes is true there: promptCredentials must return, never prompt.
    const out = runInstallerHome(h, `const e = i.loadExistingEnv(null); const c = await i.promptCredentials(null); console.log('RESULT=' + JSON.stringify({ envGemini: e.GEMINI_API_KEY, gemini: c.gemini, github: c.github }));`);
    const line = out.split('\n').find((l) => l.startsWith('RESULT='));
    assert.ok(line, out);
    assert.deepEqual(JSON.parse(line.slice(7)), { envGemini: 'sk-TESTONLY-ow', gemini: 'sk-TESTONLY-ow', github: 'ghp_TESTONLY' });
});

test('CLI-named key in ~/.openwiki/.env merges even when the provider is already known elsewhere', () => {
    const h = mkHome();
    writeHome(h, '.aos/secrets.env', 'OPENWIKI_PROVIDER=groq\n');
    writeHome(h, '.openwiki/.env', 'OPENWIKI_PROVIDER=openai-compatible\nOPENAI_COMPATIBLE_BASE_URL=https://api.groq.com/openai/v1\nOPENAI_COMPATIBLE_API_KEY=gsk_TESTONLY\n');
    const out = runInstallerHome(h, `const e = i.loadExistingEnv(null); console.log('RESULT=' + JSON.stringify({ provider: e.OPENWIKI_PROVIDER, groq: e.GROQ_API_KEY }));`);
    const line = out.split('\n').find((l) => l.startsWith('RESULT='));
    assert.ok(line, out);
    assert.deepEqual(JSON.parse(line.slice(7)), { provider: 'groq', groq: 'gsk_TESTONLY' });
});

// ---- installer: daemon/visualizer already-current skip ----------------------------------------------
function stamp(home, v) {
    fs.mkdirSync(path.join(home, '.openwiki'), { recursive: true });
    fs.writeFileSync(path.join(home, '.openwiki', '.aos-openwiki-version'), `${v}\n`);
}

test('daemon: registered + loaded + stamped current version = current; any mismatch reinstalls', async () => {
    const h = mkHome();
    const plist = path.join(h, 'Library', 'LaunchAgents', 'com.bdb.openwiki.daemon.plist');
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.writeFileSync(plist, '<plist/>');
    stamp(h, '0.9.0');
    const base = { home: h, platform: 'darwin', loaded: () => true, version: '0.9.0' };
    assert.strictEqual(await installer.openWikiDaemonCurrent(base), true);
    assert.strictEqual(await installer.openWikiDaemonCurrent({ ...base, loaded: () => false }), false);
    assert.strictEqual(await installer.openWikiDaemonCurrent({ ...base, version: '0.10.0' }), false, 'CLI version changed: restart kept');
    assert.strictEqual(await installer.openWikiDaemonCurrent({ home: mkHome(), platform: 'darwin', loaded: () => true, version: '0.9.0' }), false, 'not registered');
    const unstamped = mkHome();
    fs.mkdirSync(path.join(unstamped, 'Library', 'LaunchAgents'), { recursive: true });
    fs.writeFileSync(path.join(unstamped, 'Library', 'LaunchAgents', 'com.bdb.openwiki.daemon.plist'), '<plist/>');
    assert.strictEqual(await installer.openWikiDaemonCurrent({ home: unstamped, platform: 'darwin', loaded: () => true, version: '0.9.0' }), false, 'no stamp (installed by an older AOS): reinstall once');
});

test('daemon registration is detected on linux (systemd timer) too', () => {
    const h = mkHome();
    const timer = path.join(h, '.config', 'systemd', 'user', 'openwiki-daemon.timer');
    fs.mkdirSync(path.dirname(timer), { recursive: true });
    fs.writeFileSync(timer, '[Timer]\n');
    assert.strictEqual(installer.openWikiDaemonRegistered(h, 'linux'), true);
    assert.strictEqual(installer.openWikiDaemonRegistered(mkHome(), 'linux'), false);
});

test('visualizer: registered + listening + stamped current version = current', async () => {
    const h = mkHome();
    const plist = path.join(h, 'Library', 'LaunchAgents', 'com.bdb.openwiki-visualize.plist');
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.writeFileSync(plist, '<plist/>');
    stamp(h, '0.9.0');
    const base = { home: h, platform: 'darwin', listening: async () => true, version: '0.9.0' };
    assert.strictEqual(await installer.openWikiVisualizerCurrent(base), true);
    assert.strictEqual(await installer.openWikiVisualizerCurrent({ ...base, listening: async () => false }), false);
    assert.strictEqual(await installer.openWikiVisualizerCurrent({ ...base, version: '0.8.0' }), false);
});

// ---- menu integration: failed OpenWiki upgrade warns, whole update not Broken -----------------------
const runningVersion = require('../package.json').version;

function owMachine(home, { stubVersion, run, refreshCalls }) {
    const host = {
        detectInstallState: () => ({ isInstalled: true, localVersion: runningVersion, installedModules: [] }),
        resolveTargetPaths: () => ({ targetSkillDir: path.join(home, '.agents', 'skills'), targetMcpDir: path.join(home, 'mcp') }),
        moduleBasePath: () => path.join(home, '.agents'),
        quickUpdateKernel: () => [],
        quickUpdateHarnesses: () => [],
        refreshOpenWikiSilently: async () => { refreshCalls.push(1); return true; },
        isNewerVersion,
        loadExistingEnv: () => ({}),
        PROVIDER_KEY_ENV_NAMES: { google: 'GEMINI_API_KEY' },
        saveManifest: () => {},
        flushSessionManifest: () => {},
        findSynapseBinary: () => null,
        uvBin: () => 'uv',
        downloadOrUpdateModule: () => true,
        installMemB: async () => true,
        installSynapse: async () => true,
        installDeja: async () => true,
    };
    fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
    fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({
        disabled: ['gateway', 'hub', 'deja', 'memb', 'synapse', 'remote', 'ao', 'creator', 'hardware', 'rustauri', 'styleseed', 'installer', 'token-saver', 'codenotch', 'fleet', 'sessions', 'alert', 'control'],
    }));
    const out = [];
    return {
        host,
        opts: {
            home,
            write: (s) => out.push(s),
            logFile: path.join(home, 'test.log'),
            hubAnswers: async () => false,
            run,
            npmView: async (name) => (name === 'openwiki' ? '0.9.0' : runningVersion),
        },
        text: () => out.join(''),
    };
}

async function withOpenwikiStub(version, fn) {
    const bin = fs.mkdtempSync(path.join(ROOT, 'owbin-'));
    const script = path.join(bin, process.platform === 'win32' ? 'openwiki.cmd' : 'openwiki');
    fs.writeFileSync(script, process.platform === 'win32' ? `@echo OpenWiki v${version}\r\n` : `#!/bin/sh\necho "OpenWiki v${version}"\n`, { mode: 0o755 });
    const prevPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${prevPath || ''}`;
    try { return await fn(); } finally { process.env.PATH = prevPath; }
}

test('menu update: failed OpenWiki upgrade is a ⚠ warning step, update stays all-ok', async () => {
    const home = mkHome();
    const refreshCalls = [];
    const runCalls = [];
    const run = async (cmd, args) => {
        runCalls.push([cmd, ...args]);
        throw new Error('npm error code EBADENGINE\nbetter-sqlite3: no Python found');
    };
    const code = await withOpenwikiStub('0.8.0', async () => {
        const m = owMachine(home, { stubVersion: '0.8.0', run, refreshCalls });
        const c = await menu.update(m.host, m.opts);
        assert.match(m.text(), /⚠ OpenWiki WARN OpenWiki not upgraded: npm error code EBADENGINE/);
        assert.doesNotMatch(m.text(), /Broken:/);
        return c;
    });
    assert.strictEqual(code, 0);
    assert.strictEqual(installs(runCalls).length, 1);
    assert.strictEqual(refreshCalls.length, 0, 'working install untouched: no daemon refresh');
});

test('menu update: up-to-date OpenWiki runs no npm install at all', async () => {
    const home = mkHome();
    const refreshCalls = [];
    const runCalls = [];
    const run = async (cmd, args) => { runCalls.push([cmd, ...args]); return { status: 0, stdout: '', stderr: '' }; };
    const code = await withOpenwikiStub('0.9.0', async () => {
        const m = owMachine(home, { stubVersion: '0.9.0', run, refreshCalls });
        const c = await menu.update(m.host, m.opts);
        assert.match(m.text(), /✔ OpenWiki 0\.9\.0/);
        return c;
    });
    assert.strictEqual(code, 0);
    assert.deepEqual(installs(runCalls), []);
});
