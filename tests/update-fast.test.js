// Update-path speed (551): deja pin skip, shared 24 h module-lookup cache (parallel priming), kernel
// copy-only-changed, gateway/hub unchanged no-restart. Offline: injected probes, fake npm/deja, temp HOME.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-upfast-'));
process.env.HOME = ROOT;
process.env.USERPROFILE = ROOT;
delete process.env.XDG_CONFIG_HOME;
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const REPO = path.join(__dirname, '..');
const pk = require('../lib/v5/packages');
const versions = require('../lib/v5/versions');
const pins = require('../lib/v5/pins');
const installer = require('../installer.js');
const gatewayPkg = require('../lib/v5/pkg-gateway');
const hubPkg = require('../lib/v5/pkg-hub');
const gwCfg = require('../lib/gateway/config');

const NOW = 1700000000000;
let seq = 0;
const mkHome = () => fs.mkdtempSync(path.join(ROOT, `h${seq++}-`));
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

// ---- (1) deja: package-level skip -------------------------------------------------------------
function dejaCtx(over = {}) {
    const calls = [];
    const logs = [];
    let tick = 100000;
    const c = {
        home: mkHome(),
        target: pins.DEJA_VERSION,
        now: () => (tick += 100),
        log: (m) => logs.push(m),
        host: { installDeja: async () => { calls.push('installDeja'); } },
        ...over,
    };
    return { c, calls, logs };
}

test('deja at the pin: update skips installDeja and says up to date', async () => {
    const { c, calls, logs } = dejaCtx({ dejaVersion: () => pins.DEJA_VERSION });
    const r = await pk.dejaUpdate(c);
    assert.deepEqual(calls, []);
    assert.strictEqual(r.unchanged, true);
    assert.ok(logs.some((m) => m === `deja ${pins.DEJA_VERSION} up to date`), logs.join('; '));
    assert.ok(logs.some((m) => /^\[timing\] deja: 0\.1s$/.test(m)), logs.join('; '));
});

test('deja older than the pin: update installs', async () => {
    const { c, calls, logs } = dejaCtx({ dejaVersion: () => '0.20.0' });
    await pk.dejaUpdate(c);
    assert.deepEqual(calls, ['installDeja']);
    assert.ok(!logs.some((m) => /up to date/.test(m)));
    assert.ok(logs.some((m) => /^\[timing\] deja: /.test(m)), logs.join('; '));
});

test('deja version unreadable: fail open = reinstall', async () => {
    for (const probe of [() => null, () => { throw new Error('no deja'); }]) {
        const { c, calls } = dejaCtx({ dejaVersion: probe });
        await pk.dejaUpdate(c);
        assert.deepEqual(calls, ['installDeja']);
    }
});

test('deja version from the global package.json also skips', async () => {
    const rootG = mkHome();
    write(path.join(rootG, '@vshulcz', 'deja-vu', 'package.json'), JSON.stringify({ version: pins.DEJA_VERSION }));
    const { c, calls } = dejaCtx({ dejaRoot: rootG });
    const r = await pk.dejaUpdate(c);
    assert.strictEqual(r.skipped, true);
    assert.deepEqual(calls, []);
});

// ---- (1) deja: installer-level skip (the memB path calls installDeja directly) ------------------
function runInstallDeja({ version, withDejaCli = true, presentDir = true }) {
    const home = mkHome();
    const bin = fs.mkdtempSync(path.join(ROOT, 'bin-'));
    const fakeRoot = path.join(home, 'npmroot');
    const callsFile = path.join(home, 'calls.txt');
    if (presentDir) write(path.join(fakeRoot, '@vshulcz', 'deja-vu', 'package.json'), JSON.stringify({ version }));
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "npm $@" >> "$CALLS"\nif [ "$1" = "root" ]; then echo "$FAKE_ROOT"; fi\nexit 0\n', { mode: 0o755 });
    if (withDejaCli) fs.writeFileSync(path.join(bin, 'deja'), `#!/bin/sh\necho "deja-vu ${pins.DEJA_VERSION}"\n`, { mode: 0o755 });
    const code = `
        const i = require(${JSON.stringify(path.join(REPO, 'installer.js'))});
        const ur = require(${JSON.stringify(path.join(REPO, 'lib', 'uninstall-records.js'))});
        ur.recordNpmGlobal(process.env.HOME, '@vshulcz/deja-vu');
        (async () => { const r = await i.installDeja(); console.log('RETURN=' + JSON.stringify(r === undefined ? 'undefined' : r)); })();
    `;
    const r = spawnSync(process.execPath, ['-e', code], {
        encoding: 'utf8', timeout: 60000,
        env: { PATH: bin, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, 'xdg'), CALLS: callsFile, FAKE_ROOT: fakeRoot },
    });
    assert.strictEqual(r.status, 0, r.stderr);
    const calls = fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8') : '';
    return { out: r.stdout + r.stderr, calls, home };
}

test('installer: deja already at the pin (ours) is not reinstalled globally', { skip: process.platform === 'win32' }, () => {
    const { out, calls, home } = runInstallDeja({ version: pins.DEJA_VERSION });
    assert.ok(out.includes(`deja ${pins.DEJA_VERSION} up to date`), out);
    assert.ok(!/install -g/.test(calls), calls);
    assert.ok(/^\[timing\] deja: /m.test(out), out);
    assert.match(fs.readFileSync(path.join(home, 'xdg', 'deja', 'exclude'), 'utf8'), /^secret\n$/m);
});

test('installer: deja older than the pin is reinstalled at the pin', { skip: process.platform === 'win32' }, () => {
    const { out, calls } = runInstallDeja({ version: '0.20.0' });
    assert.ok(calls.includes(`install -g @vshulcz/deja-vu@${pins.DEJA_VERSION}`), calls);
    assert.ok(!out.includes('up to date'), out);
});

test('installer: present but version unreadable (no package.json, no CLI version) reinstalls (fail open)', { skip: process.platform === 'win32' }, () => {
    const home = mkHome();
    const bin = fs.mkdtempSync(path.join(ROOT, 'bin-'));
    const fakeRoot = path.join(home, 'npmroot');
    const callsFile = path.join(home, 'calls.txt');
    fs.mkdirSync(path.join(fakeRoot, '@vshulcz', 'deja-vu'), { recursive: true }); // present, no package.json
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "npm $@" >> "$CALLS"\nif [ "$1" = "root" ]; then echo "$FAKE_ROOT"; fi\nexit 0\n', { mode: 0o755 });
    const code = `
        const i = require(${JSON.stringify(path.join(REPO, 'installer.js'))});
        const ur = require(${JSON.stringify(path.join(REPO, 'lib', 'uninstall-records.js'))});
        ur.recordNpmGlobal(process.env.HOME, '@vshulcz/deja-vu');
        (async () => { await i.installDeja(); })();
    `;
    const r = spawnSync(process.execPath, ['-e', code], {
        encoding: 'utf8', timeout: 60000,
        env: { PATH: bin, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, 'xdg'), CALLS: callsFile, FAKE_ROOT: fakeRoot },
    });
    assert.strictEqual(r.status, 0, r.stderr);
    const calls = fs.readFileSync(callsFile, 'utf8');
    assert.ok(calls.includes(`install -g @vshulcz/deja-vu@${pins.DEJA_VERSION}`), calls);
});

// ---- (2) module lookups: shared 24 h cache, fail open, parallel priming -------------------------
const modWithVersion = (version) => {
    const dir = mkHome();
    write(path.join(dir, 'package.json'), JSON.stringify({ version }));
    return dir;
};

test('checkModuleUpdate fetches once, then serves the shared cache without npm view', () => {
    const home = mkHome();
    const mod = modWithVersion('1.0.0');
    let views = 0;
    const opts = { home, now: NOW, npmViewSync: () => { views++; return '1.2.0\n'; } };
    const first = installer.checkModuleUpdate('@x/mod', mod, opts);
    assert.strictEqual(first.updateAvailable, true);
    assert.strictEqual(first.remoteVer, '1.2.0');
    assert.strictEqual(views, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(versions.cachePath(home), 'utf8'))['@x/mod'], { v: '1.2.0', t: NOW });
    const second = installer.checkModuleUpdate('@x/mod', mod, opts);
    assert.strictEqual(views, 1, 'fresh cache hit must not fetch');
    assert.strictEqual(second.fromCache, true);
    assert.strictEqual(second.updateAvailable, true);
});

test('checkModuleUpdate refetches after the 24 h TTL', () => {
    const home = mkHome();
    const mod = modWithVersion('1.0.0');
    let views = 0;
    const view = () => { views++; return '1.0.0'; };
    installer.checkModuleUpdate('@x/mod', mod, { home, now: NOW, npmViewSync: view });
    const stale = installer.checkModuleUpdate('@x/mod', mod, { home, now: NOW + 25 * 3600 * 1000, npmViewSync: view });
    assert.strictEqual(views, 2);
    assert.strictEqual(stale.updateAvailable, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(versions.cachePath(home), 'utf8'))['@x/mod'], { v: '1.0.0', t: NOW + 25 * 3600 * 1000 });
});

test('checkModuleUpdate fails open: lookup failure keeps the install; a stale entry still proves an update', () => {
    const home = mkHome();
    const mod = modWithVersion('1.0.0');
    const boom = () => { throw new Error('offline'); };
    const failed = installer.checkModuleUpdate('@x/mod', mod, { home, now: NOW, npmViewSync: boom });
    assert.deepEqual({ u: failed.updateAvailable, f: failed.checkFailed }, { u: false, f: true });
    write(versions.cachePath(home), JSON.stringify({ '@x/mod': { v: '2.0.0', t: NOW - 30 * 3600 * 1000 } }));
    const stale = installer.checkModuleUpdate('@x/mod', mod, { home, now: NOW, npmViewSync: boom });
    assert.strictEqual(stale.updateAvailable, true, 'stale remote newer than local is a proven update');
    assert.strictEqual(stale.checkFailed, false);
    assert.strictEqual(stale.remoteVer, '2.0.0');
});

test('the cache checkAll warms is the cache checkModuleUpdate reads', async () => {
    const home = mkHome();
    const mod = modWithVersion('1.0.0');
    await versions.checkAll([{ id: 'x', npm: '@x/mod', local: '1.0.0' }], { home, now: NOW, npmView: async () => '1.5.0', isNewer: (l, r) => l !== r });
    const hit = installer.checkModuleUpdate('@x/mod', mod, {
        home, now: NOW,
        npmViewSync: () => { throw new Error('must not fetch'); },
    });
    assert.strictEqual(hit.fromCache, true);
    assert.strictEqual(hit.remoteVer, '1.5.0');
});

test('primeLatestCache looks up independent packages in parallel and caches them', async () => {
    const home = mkHome();
    let active = 0;
    let peak = 0;
    let views = 0;
    const npmView = async (name) => {
        views++;
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 40));
        active--;
        return name === '@a/x' ? '2.0.0' : '3.0.0';
    };
    const got = await versions.primeLatestCache(['@a/x', '@b/y'], { home, now: NOW, npmView });
    assert.deepEqual(got, { '@a/x': '2.0.0', '@b/y': '3.0.0' });
    assert.ok(peak >= 2, `lookups overlapped (peak ${peak})`);
    const again = await versions.primeLatestCache(['@a/x', '@b/y'], { home, now: NOW, npmView });
    assert.deepEqual(again, got);
    assert.strictEqual(views, 2, 'second prime within the TTL hits the cache');
});

test('downloadOrUpdateModule on a cache hit does not spawn npm and reports its timing', () => {
    const home = mkHome();
    const mod = modWithVersion('1.0.0');
    write(path.join(ROOT, '.aos', 'cache', 'versions.json'), JSON.stringify({ '@x/mod': { v: '1.0.0', t: Date.now() } }));
    const realWrite = process.stdout.write;
    const realPath = process.env.PATH;
    const out = [];
    process.stdout.write = (s) => { out.push(String(s)); return true; };
    process.env.PATH = path.join(ROOT, 'no-npm-bin');
    let ok;
    try { ok = installer.downloadOrUpdateModule('@x/mod', mod, 'Mod'); } finally {
        process.stdout.write = realWrite;
        process.env.PATH = realPath;
    }
    const text = out.join('');
    assert.strictEqual(ok, true);
    assert.match(text, /\[timing\] Mod update check: .*\(cached\)/, text);
    assert.match(text, /Mod is up to date \(v1\.0\.0\)/, text);
    assert.ok(!/could not reach/.test(text), text);
});

// ---- (3) kernel: copy only changed files -------------------------------------------------------
const shaOf = (text) => installer.computeFileHash((() => { const f = path.join(mkHome(), 'f'); write(f, text); return f; })());

test('kernel file conflict: identical target is not recopied, even when its hash is a shipped one', () => {
    const dir = mkHome();
    const src = path.join(dir, 'src.txt');
    const dst = path.join(dir, 'dst.txt');
    write(src, 'same\n');
    write(dst, 'same\n');
    const past = new Date(1000000000000);
    fs.utimesSync(dst, past, past);
    const manifest = {};
    const shipped = new Set([shaOf('same\n')]);
    const r = installer.resolveFileConflict(src, dst, manifest, new Set(), shipped);
    assert.strictEqual(r, 'wrote');
    assert.strictEqual(fs.readFileSync(dst, 'utf8'), 'same\n');
    assert.strictEqual(fs.statSync(dst).mtime.getTime(), past.getTime(), 'identical file keeps its mtime (no copy)');
    assert.strictEqual(manifest[dst].sha256, shaOf('same\n'));
});

test('kernel file conflict: an older shipped copy is overwritten by the changed source', () => {
    const dir = mkHome();
    const src = path.join(dir, 'src.txt');
    const dst = path.join(dir, 'dst.txt');
    write(src, 'new\n');
    write(dst, 'old\n');
    const shipped = new Set([shaOf('old\n')]);
    assert.strictEqual(installer.resolveFileConflict(src, dst, {}, new Set(), shipped), 'wrote');
    assert.strictEqual(fs.readFileSync(dst, 'utf8'), 'new\n');
});

test('kernel file conflict: a user-edited file stays kept, shipped copy lands as .new', () => {
    const dir = mkHome();
    const src = path.join(dir, 'src.txt');
    const dst = path.join(dir, 'dst.txt');
    write(src, 'new\n');
    write(dst, 'orig\nEDITED BY USER\n');
    const manifest = { [dst]: { path: dst, sha256: shaOf('orig\n'), version: '0.0.0', installedAt: '' } };
    const r = installer.resolveFileConflict(src, dst, manifest, installer.buildKnownSourceHashes([dir]), new Set());
    assert.strictEqual(r, 'kept');
    assert.strictEqual(fs.readFileSync(dst, 'utf8'), 'orig\nEDITED BY USER\n');
    assert.strictEqual(fs.readFileSync(`${dst}.new`, 'utf8'), 'new\n');
});

test('plain copy: identical files are skipped, changed files are copied', () => {
    const dir = mkHome();
    const src = path.join(dir, 'src');
    const dst = path.join(dir, 'dst');
    write(path.join(src, 'a.txt'), 'x\n');
    write(path.join(dst, 'a.txt'), 'x\n');
    const past = new Date(1000000000000);
    fs.utimesSync(path.join(dst, 'a.txt'), past, past);
    installer.copyDirRecursiveSync(src, dst, []);
    assert.strictEqual(fs.statSync(path.join(dst, 'a.txt')).mtime.getTime(), past.getTime(), 'no rewrite when identical');
    write(path.join(src, 'a.txt'), 'y\n');
    installer.copyDirRecursiveSync(src, dst, []);
    assert.strictEqual(fs.readFileSync(path.join(dst, 'a.txt'), 'utf8'), 'y\n');
});

// Runs after the plain-copy test: from here on a session manifest is active in this process.
test('session source hashes build lazily, on first need (init does not walk the trees)', () => {
    const dir = mkHome();
    const tree = path.join(dir, 'tree'); // does not exist at init time
    installer.initSessionManifest({}, [tree]);
    write(path.join(tree, 'file1'), 'A\n');
    const payload = path.join(dir, 'payload');
    const target = path.join(dir, 'target');
    write(path.join(payload, 'f'), 'B\n');
    write(path.join(target, 'f'), 'A\n');
    installer.copyDirRecursiveSync(payload, target, []);
    // disk 'A' is a known current-source hash (built lazily now that tree exists): default overwrite, no .new.
    assert.strictEqual(fs.readFileSync(path.join(target, 'f'), 'utf8'), 'B\n');
    assert.ok(!fs.existsSync(path.join(target, 'f.new')));
});

// ---- (3) gateway: unchanged means no reinstall and no restart ----------------------------------
const gwCtx = (home, extra = {}) => {
    const calls = [];
    const logs = [];
    const ctx = {
        home,
        run: async (cmd, args) => { calls.push([cmd, ...args]); return { status: 0, stdout: '' }; },
        serviceRunner: true,
        dryRun: false,
        platform: 'darwin',
        log: (m) => logs.push(m),
        nodePath: '/opt/node/bin/node',
        aosRoot: REPO,
        uid: 501,
        env: {},
        sleep: async () => {},
        statusFn: async () => ({ running: true, port: gwCfg.GATEWAY_PORT }),
        ...extra,
    };
    return { ctx, calls, logs };
};
const pinGatewayOnDisk = (home) => {
    const d = path.join(gwCfg.gatewayDir(home), 'node_modules', '@1mcp', 'agent');
    write(path.join(d, 'package.json'), JSON.stringify({ version: pins.GATEWAY_1MCP_PIN.split('@').pop() }));
};

test('gateway unchanged: poll finds it running, no npm install and no restart', async () => {
    const home = mkHome();
    await gatewayPkg.install(gwCtx(home).ctx);
    pinGatewayOnDisk(home);
    const statusArgs = [];
    let probes = 0;
    const { ctx, calls, logs } = gwCtx(home, {
        statusFn: async (arg) => { statusArgs.push(arg); probes++; return { running: probes >= 3, port: gwCfg.GATEWAY_PORT }; },
    });
    const res = await gatewayPkg.update(ctx);
    assert.strictEqual(res.unchanged, true);
    assert.strictEqual(probes, 3, 'polled until the forwarder answered, then stopped');
    assert.ok(statusArgs.every((a) => a && a.forwarderOnly === true), 'forwarder-only (light) probes');
    assert.deepEqual(calls.filter((c) => c[0] === 'npm' || c[0] === 'launchctl'), [], 'no reinstall, no restart');
    assert.ok(logs.some((m) => /gateway unchanged/.test(m)), logs.join('; '));
    assert.ok(logs.some((m) => /^\[timing\] gateway update: /.test(m)), logs.join('; '));
});

// ---- (3) gateway status: light mode probes only the forwarder ----------------------------------
test('gatewayStatus light: answers from the forwarder alone, no upstream probe', async () => {
    const mod = await import(pathToFileURL(path.join(REPO, 'bin', 'aos-gateway.mjs')).href);
    const fw = http.createServer((req, res) => {
        res.writeHead(200, { 'x-aos-gateway': '1', 'content-type': 'application/json' });
        res.end('{}');
    });
    const slow = http.createServer((req, res) => { setTimeout(() => res.end('{}'), 4000); });
    await Promise.all([
        new Promise((r) => fw.listen(0, '127.0.0.1', r)),
        new Promise((r) => slow.listen(0, '127.0.0.1', r)),
    ]);
    try {
        const t0 = Date.now();
        const s = await mod.gatewayStatus({ dir: mkHome(), port: fw.address().port, upstreamPort: slow.address().port, light: true });
        const elapsed = Date.now() - t0;
        assert.strictEqual(s.running, true);
        assert.strictEqual(s.port, fw.address().port);
        assert.deepEqual(s.upstreams, []);
        assert.ok(elapsed < 2000, `light status did not wait on the slow upstream (${elapsed} ms)`);
    } finally {
        await Promise.all([fw, slow].map((srv) => new Promise((r) => srv.close(r))));
    }
});

// ---- (3) hub: unchanged service definition means no rewrite or restart --------------------------
test('hub unchanged: identical service file + answering hub = no rewrite, no restart', async () => {
    const home = mkHome();
    const base = { home, platform: 'darwin', nodePath: '/opt/node/bin/node', aosRoot: REPO, uid: 501, env: {}, sleep: async () => {}, hubPort: 1 };
    const first = gwCtx(home, base);
    const installed = await hubPkg.install(first.ctx);
    assert.strictEqual(installed.ok, true);
    const plist = path.join(home, 'Library', 'LaunchAgents', 'com.bdb.aos.hub.plist');
    const before = fs.readFileSync(plist, 'utf8');

    const hub = http.createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'aos-hub' }));
    });
    await new Promise((r) => hub.listen(0, '127.0.0.1', r));
    try {
        const second = gwCtx(home, { ...base, hubPort: hub.address().port });
        const res = await hubPkg.update(second.ctx);
        assert.strictEqual(res.unchanged, true);
        assert.deepEqual(second.calls, [], 'no launchctl calls on an unchanged hub');
        assert.strictEqual(fs.readFileSync(plist, 'utf8'), before);
        assert.ok(second.logs.some((m) => /hub unchanged/.test(m)), second.logs.join('; '));
        assert.ok(second.logs.some((m) => /^\[timing\] hub update: /.test(m)), second.logs.join('; '));

        fs.appendFileSync(plist, '<!-- drift -->\n');
        const third = gwCtx(home, { ...base, hubPort: hub.address().port });
        const changed = await hubPkg.update(third.ctx);
        assert.notStrictEqual(changed.unchanged, true);
        assert.strictEqual(fs.readFileSync(plist, 'utf8'), before, 'drifted definition rewritten');
        assert.ok(third.calls.some((c) => c[0] === 'launchctl'), 'changed hub restarts via launchctl');
    } finally {
        await new Promise((r) => hub.close(r));
    }
});
