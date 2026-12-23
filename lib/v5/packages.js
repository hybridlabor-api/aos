'use strict';
// Package registry. Contract: { id, name, npm, detect(ctx) -> {installed, version}, install(ctx), update(ctx),
// verify(ctx) -> {ok, detail}, repair?(ctx) }. ctx = { host, home, run, state }; host is installer.js's exports
// (injected so tests and lib/ never require installer.js themselves).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync, execFileSync } = require('child_process');
const cliSpawn = require('../cli-spawn');
const uninstallRecords = require('../uninstall-records.js');

const WIN = process.platform === 'win32';
const readVersion = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || null; } catch { return null; } };
const exits0 = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, stdio: 'ignore', timeout: 30000, windowsHide: true }); return !r.error && r.status === 0; };
const { takeLockedReason } = require('../rename-retry.js');
const must = (ok, what) => { if (ok === false) throw new Error(takeLockedReason() || `${what} reported a failure`); return ok; };
// A host step may return a warning string instead of true; it reaches the step line through c.log.
const creatorWarn = (c, r) => { if (typeof r === 'string') (c.log || console.warn)(`warning: ${r}`); };
// quickUpdate* return the list of failed sub-steps; empty or non-array means ok.
const mustList = (r, what) => { if (Array.isArray(r) && r.length) throw new Error(`${what}: ${r.join('; ')}`); };

const { isTestSandbox } = require('./profile');

function checkLaunchdLoaded(c, label, plist) {
    const hasPlist = fs.existsSync(plist);
    if (!hasPlist && !c.launchctl) return { ok: true, loaded: false, plistExists: false };
    if (process.platform !== 'darwin' && !c.launchctl) return { ok: true, loaded: true, plistExists: hasPlist };
    const checker = c.launchctl || (() => {
        if (isTestSandbox(c.home) && !c.serviceRunner) return { status: 0, stdout: '' };
        return spawnSync('launchctl', ['list', label], { encoding: 'utf8', stdio: 'pipe', timeout: 10000 });
    });
    const r = checker(label) || checker();
    if (!r || r.status !== 0) {
        if (!hasPlist) return { ok: true, loaded: false, plistExists: false };
        return { ok: false, loaded: false, plistExists: true, detail: 'service not loaded' };
    }
    const m = /"LastExitStatus"\s*=\s*(-?\d+);/.exec(String(r.stdout || ''));
    if (m && Number(m[1]) !== 0) return { ok: false, loaded: true, plistExists: hasPlist, exitStatus: Number(m[1]), detail: `last exit status: ${m[1]}` };
    return { ok: true, loaded: true, plistExists: hasPlist };
}

async function bootstrapLaunchd(c, label, plist) {
    if (!fs.existsSync(plist)) return false;
    if (typeof c.bootstrapLaunchd === 'function') return c.bootstrapLaunchd(label, plist);
    if (isTestSandbox(c.home) && !c.serviceRunner) return true;
    const uid = c.uid || (typeof process.getuid === 'function' ? process.getuid() : 501);
    const domain = `gui/${uid}`;
    const target = `${domain}/${label}`;
    const runner = typeof c.serviceRunner === 'function'
        ? c.serviceRunner
        : (cmd, args) => (c.run ? c.run(cmd, args, { soft: true }) : spawnSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', windowsHide: true }));
    try {
        const k = await runner('launchctl', ['kickstart', '-k', target]);
        if (k && (k.status === 0 || k.code === 0 || !k.error)) return true;
    } catch { /* proceed to bootstrap */ }
    try {
        const b = await runner('launchctl', ['bootstrap', domain, plist]);
        return !b || b.status === 0 || b.code === 0 || !b.error;
    } catch { return false; }
}

const registry = [];
const register = (entry) => { const i = registry.findIndex((e) => e.id === entry.id); if (i >= 0) registry[i] = entry; else registry.push(entry); return entry; };

// ---- kernel: skills, plugin migration (rules/hooks are the Harnesses step) ----------------------
const kernelUpdate = (c) => mustList(c.host.quickUpdateKernel(c.state), 'Kernel');
register({
    id: 'kernel', name: 'AOS kernel', npm: '@hybridlabor-api/aos',
    detect: (c) => { const s = c.host.detectInstallState(); return { installed: s.isInstalled, version: s.localVersion }; },
    install: kernelUpdate,
    update: kernelUpdate,
    repair: kernelUpdate,
    verify: (c) => {
        // The primary target is whatever the install wrote for the detected harnesses (Claude Code only on a
        // Claude-only machine), not always Antigravity; ~/.agents/skills is written for every install.
        const value = typeof c.host.defaultPlatformValue === 'function' ? c.host.defaultPlatformValue() : '1';
        const dir = c.host.resolveTargetPaths(value, null).targetSkillDir;
        const shared = path.join(c.home, '.agents', 'skills');
        let n = 0;
        for (const d of [dir, shared]) { try { n = Math.max(n, fs.readdirSync(d).length); } catch { /* missing */ } }
        return n ? { ok: true, detail: `${n} skills` } : { ok: false, detail: `no skills in ${dir}` };
    },
});

// ---- memB ---------------------------------------------------------------------------------------
const membDir = (c) => path.join(c.host.moduleBasePath(), 'memB');
const venvPython = (dir, platform = process.platform) => (platform === 'win32' ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python'));
const mcpCopyDir = (c) => path.join(c.host.resolveTargetPaths('1', null).targetMcpDir, 'mcps', 'memb-mcp');

// fs.existsSync is false for a dangling link, which is exactly the broken state this has to catch.
const venvBroken = (dir) => { const py = venvPython(dir); return !fs.existsSync(py) || !exits0(py, ['-c', 'import sys'], dir); };

function copyProblem(c) {
    const copy = mcpCopyDir(c);
    if (!fs.existsSync(copy)) return null;
    const want = readVersion(membDir(c));
    const have = readVersion(copy);
    return want && have !== want ? `memb-mcp copy ${have || 'unversioned'} != memB ${want}` : null;
}

function syncMcpCopy(c) {
    if (!fs.existsSync(mcpCopyDir(c))) return;
    must(c.host.downloadOrUpdateModule('@hybridlabor-api/memb', mcpCopyDir(c), 'memB MCP'), 'memb-mcp copy sync');
}

// A runnable venv whose imports fail: { detail, dir } of the venv whose requirements need reinstalling.
function depProblem(c) {
    const dir = membDir(c);
    let reqs = '';
    try { reqs = fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf8'); } catch { /* none */ }
    if (/(^|\n)\s*mcp\s*([<>=!~;[]|$)/.test(reqs) && !exits0(venvPython(dir), ['-c', 'import mcp'], dir)) return { detail: 'import mcp fails', dir };
    const copy = mcpCopyDir(c);
    const py = venvPython(copy);
    if (fs.existsSync(copy) && fs.existsSync(py) && !exits0(py, ['-c', 'import run'], copy)) return { detail: 'memb-mcp import run fails', dir: copy };
    // run.py does `from memb import Memory`; `import run` alone does not prove the server can start.
    if (fs.existsSync(copy) && fs.existsSync(py) && !exits0(py, ['-c', 'from memb import Memory'], copy)) return { detail: 'memb-mcp: `from memb import Memory` fails (entry run.py)', dir: copy };
    return null;
}

// The WebUI LaunchAgent runs server.py with the memB venv; fastapi/uvicorn are installed by installMemB, not
// requirements.txt, so a replaced memB tree (new .venv) loses them and the agent exits 256 forever.
function webuiProblem(c) {
    const dir = membDir(c);
    if (!fs.existsSync(path.join(dir, 'src', 'backend', 'server.py'))) return null;
    return exits0(venvPython(dir), ['-c', 'from fastapi import FastAPI; import uvicorn'], dir) ? null : 'memB WebUI: fastapi/uvicorn missing in the memB venv';
}

// Config files the installers write MCP entries into (relative to home).
const MCP_CONFIG_FILES = [
    ['.claude.json'], ['.gemini', 'config', 'mcp_config.json'], ['.gemini', 'antigravity-cli', 'mcp_config.json'],
    ['.codex', 'config.toml'], ['.config', 'opencode', 'opencode.jsonc'], ['.config', 'opencode', 'opencode.json'],
];
const MEMB_PY_RE = /(?<![\w~.$}])(?:[A-Za-z]:)?[\\/][^\s"'`,\]]*?[\\/]memb-mcp[\\/]\.venv[\\/](?:bin[\\/]python|Scripts[\\/]python\.exe)/g;
const MEMB_SHIM_RE = /(?<![\w~.$}])(?:[A-Za-z]:)?[\\/][^\s"'`,\]]*?[\\/]aos-mcp-shim\.mjs/g;

// A shim entry names no python, so the venv check above passes vacuously for it: check the shim
// file itself and the run.py the shared daemon would start (lib/memb-daemon.js resolveMembPaths).
function membShimProblem(c, file, shim) {
    if (!fs.existsSync(shim)) return `memb_mcp config points at a missing shim: ${file} -> ${shim}`;
    let runPy = null;
    try { runPy = require('../memb-daemon.js').resolveMembPaths(c.home).runPy; } catch { return null; }
    if (runPy && !fs.existsSync(runPy)) return `memb_mcp config points at a missing memb run.py: ${file} -> ${runPy} (shim ${shim})`;
    return null;
}

// Read-only: only the matched venv/shim paths are ever surfaced, never file contents.
function harnessProblem(c) {
    const files = MCP_CONFIG_FILES.map((p) => path.join(c.home, ...p));
    try { files.push(path.join(c.host.resolveTargetPaths('1', null).targetMcpDir, 'mcp_config.json')); } catch { /* host without target paths */ }
    for (const file of new Set(files)) {
        let text;
        try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
        for (const m of text.match(MEMB_PY_RE) || []) {
            const py = m.replace(/\\\\/g, '\\');
            if (!fs.existsSync(py)) return `memb_mcp config points at a missing venv python: ${file} -> ${py}`;
        }
        for (const m of text.match(MEMB_SHIM_RE) || []) {
            const shim = m.replace(/\\\\/g, '\\');
            const problem = membShimProblem(c, file, shim);
            if (problem) return problem;
        }
    }
    return null;
}

const venvTools = {
    create(c, dir) {
        if (c.host.ensurePythonVenv) { c.host.ensurePythonVenv(dir); return; }
        const uv = c.host.uvBin();
        // --clear: a venv whose interpreter is gone (python upgraded, or copied from a package) is "already there" to uv.
        const venvPath = require('path').join(dir, '.venv');
        try { c.run(uv, ['venv', '--clear', '--seed', venvPath], { cwd: dir }); } catch { c.run(WIN ? 'python' : 'python3', ['-m', 'venv', '--clear', venvPath], { cwd: dir }); }
    },
    install(c, dir) {
        const py = venvPython(dir);
        if (!fs.existsSync(path.join(dir, 'requirements.txt'))) return;
        const uv = c.host.uvBin();
        if (c.run(uv, ['--version'], { soft: true }).status === 0) c.run(uv, ['pip', 'install', '--python', py, '-r', 'requirements.txt'], { cwd: dir });
        else c.run(py, ['-m', 'pip', 'install', '-r', 'requirements.txt', '--timeout', '30', '--no-input'], { cwd: dir });
    },
};

register({
    id: 'memb', name: 'memB', npm: '@hybridlabor-api/memb',
    detect: (c) => ({ installed: Boolean(readVersion(membDir(c))), version: readVersion(membDir(c)) }),
    install: async (c) => { must(await c.host.installMemB(false), 'memB install'); syncMcpCopy(c); },
    update: async (c) => { must(await c.host.installMemB(false), 'memB update'); syncMcpCopy(c); },
    verify(c) {
        const dir = membDir(c);
        if (venvBroken(dir)) return { ok: false, detail: 'venv python missing or not runnable' };
        const dep = depProblem(c);
        if (dep) return { ok: false, detail: dep.detail };
        const hp = harnessProblem(c);
        if (hp) return { ok: false, detail: hp };
        const wp = webuiProblem(c);
        if (wp) return { ok: false, detail: wp };
        if (process.platform === 'darwin' || c.launchctl) {
            const plist = path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.memb.webui.plist');
            const chk = checkLaunchdLoaded(c, 'com.bdb.memb.webui', plist);
            if (!chk.ok) return { ok: false, detail: chk.exitStatus ? `memb WebUI LaunchAgent last exit status: ${chk.exitStatus}` : chk.detail };
        }
        const p = copyProblem(c);
        return p ? { ok: false, detail: p } : { ok: true, detail: readVersion(dir) || '' };
    },
    // Rename, never delete: the old venv stays as .venv.broken-<ts> for the user to remove.
    async repair(c) {
        const dir = membDir(c);
        const tools = c.venv || venvTools;
        const rebuild = async (d) => {
            const venv = path.join(d, '.venv');
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            try { fs.lstatSync(venv); fs.renameSync(venv, `${venv}.broken-${stamp}`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
            await tools.create(c, d);
            await tools.install(c, d);
        };
        if (venvBroken(dir)) {
            await rebuild(dir);
        } else {
            const dep = depProblem(c);
            if (dep) {
                await tools.install(c, dep.dir);
                const again = dep.dir !== dir && depProblem(c);
                if (again && again.dir === dep.dir) {
                    await rebuild(dep.dir);
                    const last = depProblem(c);
                    if (last && last.dir === dep.dir) throw new Error(`memB repair: ${last.detail}`);
                }
            }
        }
        if (copyProblem(c)) syncMcpCopy(c);
        // installMemB reinstalls fastapi+uvicorn into the venv and reloads the WebUI LaunchAgent.
        if (webuiProblem(c)) must(await c.host.installMemB(false), 'memB WebUI dependency repair');
        const plist = path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.memb.webui.plist');
        if (fs.existsSync(plist) && (process.platform === 'darwin' || c.launchctl)) {
            await bootstrapLaunchd(c, 'com.bdb.memb.webui', plist);
        }
    },
});

// ---- Synapse ------------------------------------------------------------------------------------
const synapseDir = (c) => path.join(c.host.moduleBasePath(), 'bdb-synapse');
const synapseUpdate = async (c) => must(await c.host.installSynapse(), 'Synapse install');
register({
    id: 'synapse', name: 'Synapse', npm: '@hybridlabor-api/bdb-synapse',
    detect: (c) => ({ installed: Boolean(readVersion(synapseDir(c))), version: readVersion(synapseDir(c)) }),
    install: synapseUpdate,
    update: synapseUpdate,
    verify(c) {
        const bin = c.host.findSynapseBinary(synapseDir(c));
        if (!bin) return { ok: false, detail: 'no synapse binary' };
        // The synapse binary has no --version ("unknown command"); --help exits 0 and proves it starts.
        if (!exits0(bin, ['--help'])) return { ok: false, detail: 'synapse --help fails' };
        const plist = path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.synapse.plist');
        const chk = checkLaunchdLoaded(c, 'com.bdb.synapse', plist);
        if (!chk.ok) return { ok: false, detail: chk.exitStatus ? `synapse LaunchAgent last exit status: ${chk.exitStatus}` : chk.detail };
        return { ok: true, detail: readVersion(synapseDir(c)) || '' };
    },
    async repair(c) {
        const plist = path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.synapse.plist');
        if (fs.existsSync(plist) && (process.platform === 'darwin' || c.launchctl)) {
            await bootstrapLaunchd(c, 'com.bdb.synapse', plist);
        } else {
            await synapseUpdate(c);
        }
    },
});

// ---- OpenWiki -----------------------------------------------------------------------------------
// openwiki has no --version ("Unknown option"); --help exits 0 and its banner reads "OpenWiki v0.5.0".
// cliSpawn resolves npm's .cmd shim on Windows; a bare spawnSync('openwiki') there fails with ENOENT.
const owIsSemver = (v) => /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(String(v || '').trim());
const parseOwVersion = (text) => {
    const s = String(text || '');
    const m = s.match(/OpenWiki v?(\d+\.\d+\.\d+\S*)/) || s.match(/\bv?(\d+\.\d+\.\d+)\b/);
    return m ? m[1] : (s.trim() ? 'ok' : null);
};
const owVersion = (probe) => {
    if (typeof probe === 'string') return probe || null;
    if (typeof probe === 'function') { try { const v = probe(); return typeof v === 'string' && v ? v : null; } catch { return null; } }
    const r = cliSpawn.run('openwiki', ['--help'], { timeout: 15000 });
    if (r.error || r.status !== 0) return null;
    const v = parseOwVersion(r.stdout);
    if (owIsSemver(v)) return v;
    // Banner without a version: the global package.json is one cheap read, far cheaper than a reinstall.
    try {
        const root = cliSpawn.run('npm', ['root', '-g'], { timeout: 10000 });
        const gv = !root.error && root.status === 0 ? readVersion(path.join(String(root.stdout).trim(), 'openwiki')) : null;
        if (owIsSemver(gv)) return gv;
    } catch { /* fall through to the 'ok' sentinel */ }
    return v || 'ok';
};
const owIsNewer = (local, remote, host) => {
    if (!owIsSemver(local) || !owIsSemver(remote)) return false;
    if (host && typeof host.isNewerVersion === 'function') return host.isNewerVersion(local, remote);
    const l = String(local).split('-')[0].split('.').map(Number);
    const r = String(remote).split('-')[0].split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((r[i] || 0) > (l[i] || 0)) return true; if ((l[i] || 0) > (r[i] || 0)) return false; }
    return false;
};
// Latest-version lookup, cached 6 h in the shared cache dir: a repeated update must not hit the network.
// Fail open: any lookup error resolves null, and the caller skips the upgrade instead of blocking the update.
const OW_LATEST_TTL = 6 * 3600 * 1000;
const owLatestCachePath = (home) => path.join(home, '.aos', 'cache', 'openwiki-latest.json');
async function owLatest(c) {
    const home = c.home || homeDir;
    const now = typeof c.now === 'function' ? c.now() : (typeof c.now === 'number' ? c.now : Date.now());
    try {
        const hit = JSON.parse(fs.readFileSync(owLatestCachePath(home), 'utf8'));
        if (hit && owIsSemver(hit.v) && now - hit.t < OW_LATEST_TTL) return hit.v;
    } catch { /* no usable cache */ }
    try {
        let v = null;
        if (typeof c.owLatest === 'function') v = await c.owLatest();
        else if (typeof c.npmViewLatest === 'function') v = await c.npmViewLatest('openwiki');
        else if (typeof c.run === 'function') {
            const r = await c.run('npm', ['view', 'openwiki', 'version'], { timeout: 15000 });
            v = r && !r.error && (r.status === undefined || r.status === 0) ? String(r.stdout || '').trim().split(/\s+/)[0] : null;
        }
        if (!owIsSemver(v)) return null;
        try {
            fs.mkdirSync(path.dirname(owLatestCachePath(home)), { recursive: true });
            fs.writeFileSync(owLatestCachePath(home), JSON.stringify({ v, t: now }));
        } catch { /* cache is optional */ }
        return v;
    } catch { return null; }
}
// The CLI itself is upgraded first: refreshing only the daemon left it outdated, so every update redid the work.
// No prompt: a missing key is a Settings action, so the daemon refresh simply reports "skipped".
// Only a strictly older install is upgraded; a failed upgrade keeps the working install and warns, a failed
// first install (no CLI answering) still throws so the step reports Broken.
const owUpdate = async (c) => {
    const say = (m) => { if (typeof c.log === 'function') c.log(m); };
    const haveRaw = owVersion(c.owVersion);
    const have = owIsSemver(haveRaw) ? haveRaw : null;
    let want = owIsSemver(c.target) ? String(c.target).trim() : null;
    if (!want) {
        want = await owLatest(c);
        if (!want) {
            say('WARN OpenWiki not upgraded: version lookup failed, upgrade skipped');
            return { unchanged: true, skipped: true };
        }
    }
    if (have && !owIsNewer(have, want, c.host)) {
        say(`OpenWiki ${have} up to date`);
        return { unchanged: true, skipped: true };
    }
    try {
        await c.run('npm', ['install', '-g', `openwiki@${want}`]);
    } catch (e) {
        if (haveRaw !== null) {
            const reason = String((e && e.message) || e).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || 'install failed';
            say(`WARN OpenWiki not upgraded: ${reason.slice(0, 200)}`);
            return { unchanged: true, skipped: true };
        }
        throw e;
    }
    return (await c.host.refreshOpenWikiSilently({ changed: true })) ? '' : 'no key stored, daemon not refreshed';
};
register({
    id: 'openwiki', name: 'OpenWiki', npm: 'openwiki',
    detect: (c) => { const v = owVersion(); return { installed: v !== null || fs.existsSync(path.join(c.home, '.openwiki', '.env')), version: v || null }; },
    install: async (c) => { if (!(await c.host.refreshOpenWikiSilently({ key: c.openwikiKey }))) throw new Error('skipped: no key'); },
    update: owUpdate,
    verify: (c) => {
        const v = owVersion();
        if (v === null) return { ok: false, detail: 'openwiki CLI does not respond' };
        if (c && c.home) {
            const plist = path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.openwiki.daemon.plist');
            const chk = checkLaunchdLoaded(c, 'com.bdb.openwiki.daemon', plist);
            if (!chk.ok) return { ok: false, detail: chk.detail };
        }
        return { ok: true, detail: v };
    },
    repair: async (c) => {
        const plist = c && c.home ? path.join(c.home, 'Library', 'LaunchAgents', 'com.bdb.openwiki.daemon.plist') : null;
        if (plist && fs.existsSync(plist) && (process.platform === 'darwin' || c.launchctl)) {
            await bootstrapLaunchd(c, 'com.bdb.openwiki.daemon', plist);
        } else {
            await owUpdate(c);
        }
    },
});

// ---- Remote Gateway -----------------------------------------------------------------------
register({
    id: 'remote', name: 'BDB OS Remote', npm: '@hybridlabor-api/bdb-os-remote',
    detect: (c) => { const d = path.join(c.host.moduleBasePath(), 'bdb-os-remote'); return { installed: fs.existsSync(d), version: readVersion(d) }; },
    install: async (c) => must(await c.host.installOSRemoteGateway(), 'Remote install'),
    update: async (c) => must(await c.host.installOSRemoteGateway(), 'Remote update'),
    verify: (c) => {
        // The module ships bin/cli.js (npm bins bdb-remote/bdb-os-remote); nothing installs a `remote` binary.
        const d = path.join(c.host.moduleBasePath(), 'bdb-os-remote');
        return exits0(process.execPath, [path.join(d, 'bin', 'cli.js'), '--version']) ? { ok: true, detail: readVersion(d) || '' } : { ok: false, detail: 'bdb-os-remote bin/cli.js --version fails' };
    },
});

// ---- Agent Orchestrator -------------------------------------------------------------------
const homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir();
const aoBin = () => (WIN ? path.join(process.env.LOCALAPPDATA || homeDir, 'Programs', 'ao', 'ao.exe') : path.join(homeDir, '.local', 'bin', 'ao'));
register({
    id: 'ao', name: 'Agent Orchestrator', npm: '@hybridlabor-api/bdb-agent-orchestrator',
    detect: (c) => { const d = path.join(c.host.moduleBasePath(), 'bdb-agent-orchestrator'); return { installed: fs.existsSync(d), version: readVersion(d) }; },
    install: async (c) => must(await c.host.installOSAgentWorkspace(), 'AO install'),
    update: async (c) => must(await c.host.installOSAgentWorkspace(), 'AO update'),
    verify: (c) => exits0(aoBin(), ['--version']) ? { ok: true, detail: readVersion(path.join(c.host.moduleBasePath(), 'bdb-agent-orchestrator')) || '' } : { ok: false, detail: 'ao --version fails' },
});

// ---- Creator Extension -------------------------------------------------------------------
const creatorPkg = register({
    id: 'creator', name: 'Creator Extension', npm: '@hybridlabor-api/bdb-dev-creator-extension',
    detect: (c) => { const d = path.join(c.host.moduleBasePath(), 'bdb-dev-creator-extension'); return { installed: fs.existsSync(d), version: readVersion(d) }; },
    install: async (c) => creatorWarn(c, must(await c.host.installCreatorExtension(), 'Creator Extension install')),
    // c.target = npm version the outdated check compared against; same comparison, so an equal version skips the reinstall.
    update: async (c) => {
        if (c.target) {
            const have = readVersion(path.join(c.host.moduleBasePath(), 'bdb-dev-creator-extension'));
            if (have && !c.host.isNewerVersion(have, c.target) && creatorPkg.verify(c).ok) return;
        }
        creatorWarn(c, must(await c.host.installCreatorExtension(), 'Creator Extension update'));
    },
    verify: (c) => {
        const dir = path.join(c.host.moduleBasePath(), 'bdb-dev-creator-extension');
        const installerScript = path.join(dir, 'installer.js');
        return fs.existsSync(installerScript) ? { ok: true, detail: readVersion(dir) || '' } : { ok: false, detail: 'installer.js not found' };
    },
});

// ---- Hardware & PCB -----------------------------------------------------------------------
register({
    id: 'hardware', name: 'Hardware & PCB', npm: '@hybridlabor-api/bdb-hardware-pcb',
    detect: (c) => { const d = path.join(c.host.moduleBasePath(), 'bdb-hardware-pcb'); return { installed: fs.existsSync(d), version: readVersion(d) }; },
    install: async (c) => must(await c.host.installHardwarePcb(), 'Hardware & PCB install'),
    update: async (c) => must(await c.host.installHardwarePcb(), 'Hardware & PCB update'),
    verify: (c) => {
        const dir = path.join(c.host.moduleBasePath(), 'bdb-hardware-pcb');
        const installerScript = path.join(dir, 'installer.js');
        return fs.existsSync(installerScript) ? { ok: true, detail: readVersion(dir) || '' } : { ok: false, detail: 'installer.js not found' };
    },
});

// ---- Rust + Tauri (optional; skills ship inside the kernel under vendor/rustauri, no download) --
const rustauriSkills = ['tauri-pilot', 'rust-pro'];
const agentsSkillFile = (c, s) => path.join(c.home, '.agents', 'skills', s, 'SKILL.md');
const nonEmptyFile = (f) => { try { return fs.statSync(f).size > 0; } catch { return false; } };
const tauriPilotOnPath = (home) => [...String(process.env.PATH || '').split(path.delimiter), path.join(home, '.cargo', 'bin')]
    .some((d) => d && (WIN ? ['.exe', ''] : ['']).some((ext) => fs.existsSync(path.join(d, `tauri-pilot${ext}`))));
register({
    id: 'rustauri', name: 'Rust + Tauri', npm: null,
    detect: (c) => {
        const installed = rustauriSkills.every((s) => fs.existsSync(agentsSkillFile(c, s)));
        return { installed, version: installed ? readVersion(c.host.rustauriSourceDir()) : null };
    },
    install: async (c) => must(await c.host.installRustauri(), 'Rust + Tauri install'),
    update: async (c) => must(await c.host.installRustauri(), 'Rust + Tauri update'),
    uninstall: (c) => uninstallRecords.reverseRustauri({
        home: c.home,
        dryRun: c.dryRun,
        runCargo: (crate) => spawnSync('cargo', ['uninstall', crate], { stdio: 'ignore', timeout: 10 * 60 * 1000, windowsHide: true }).status === 0,
    }),
    // The skills are the package; the tauri-pilot CLI (also the MCP server) needs cargo and only warns when missing.
    verify: (c) => {
        const missing = rustauriSkills.find((s) => !nonEmptyFile(agentsSkillFile(c, s)));
        if (missing) return { ok: false, detail: `${missing} missing` };
        const version = readVersion(c.host.rustauriSourceDir()) || '';
        if (tauriPilotOnPath(c.home)) return { ok: true, detail: version };
        return { ok: true, detail: `${version} (warning: tauri-pilot CLI not found on PATH or in ~/.cargo/bin, so the tauri-pilot MCP server cannot start; install it with: ${c.host.TAURI_PILOT_INSTALL_CMD})`.trim() };
    },
});

// ---- StyleSeed (optional; Toss design-language skills ship inside the kernel under vendor/styleseed) --
const styleseedSkills = ['ui-component', 'ui-page', 'ui-pattern', 'ui-review', 'ui-tokens', 'ux-audit', 'ux-feedback', 'ux-flow'];
register({
    id: 'styleseed', name: 'StyleSeed', npm: null,
    detect: (c) => {
        const installed = styleseedSkills.every((s) => fs.existsSync(agentsSkillFile(c, s)));
        return { installed, version: installed ? readVersion(c.host.styleseedSourceDir()) : null };
    },
    install: async (c) => must(await c.host.installStyleseed(), 'StyleSeed install'),
    update: async (c) => must(await c.host.installStyleseed(), 'StyleSeed update'),
    verify: (c) => {
        const missing = styleseedSkills.find((s) => !nonEmptyFile(agentsSkillFile(c, s)));
        return missing ? { ok: false, detail: `${missing} missing` } : { ok: true, detail: readVersion(c.host.styleseedSourceDir()) || '' };
    },
});

// ---- B3 Blender Studio (optional; Blender motion-studio skills ship inside the kernel under vendor/b3-blender-studio) --
const b3BlenderStudioSkills = ['blender-2d5-set-builder', 'cartoon-studio', 'code-motion-hybrid', 'farm-3d-studio'];
register({
    id: 'b3-blender-studio', name: 'B3 Blender Studio', npm: null,
    detect: (c) => {
        const installed = b3BlenderStudioSkills.every((s) => fs.existsSync(agentsSkillFile(c, s)));
        return { installed, version: installed ? readVersion(c.host.b3BlenderStudioSourceDir()) : null };
    },
    install: async (c) => must(await c.host.installB3BlenderStudio(), 'B3 Blender Studio install'),
    update: async (c) => must(await c.host.installB3BlenderStudio(), 'B3 Blender Studio update'),
    verify: (c) => {
        const missing = b3BlenderStudioSkills.find((s) => !nonEmptyFile(agentsSkillFile(c, s)));
        return missing ? { ok: false, detail: `${missing} missing` } : { ok: true, detail: readVersion(c.host.b3BlenderStudioSourceDir()) || '' };
    },
});

// ---- Dev Tool Installer -------------------------------------------------------------------
register({
    id: 'installer', name: 'Dev Tool Installer', npm: '@hybridlabor-api/bdb-dev-tool-installer',
    detect: (c) => { const d = path.join(c.host.moduleBasePath(), 'bdb-dev-tool-installer'); return { installed: fs.existsSync(d), version: readVersion(d) }; },
    install: async (c) => must(await c.host.installDevToolInstaller(), 'Dev Tool Installer install'),
    update: async (c) => must(await c.host.installDevToolInstaller(), 'Dev Tool Installer update'),
    verify: (c) => {
        const dir = path.join(c.host.moduleBasePath(), 'bdb-dev-tool-installer');
        return fs.existsSync(dir) ? { ok: true, detail: readVersion(dir) || '' } : { ok: false, detail: 'not installed' };
    },
});

// ---- deja (Deja Vu) -----------------------------------------------------------------------
const dejaVersion = (timeout = 15000) => {
    const r = cliSpawn.run('deja', ['--version'], { timeout });
    return !r.error && r.status === 0 ? (String(r.stdout).match(/\d+\.\d+\.\d+/) || [''])[0] : null;
};
// Installed version for the update skip: injected probe first, then the global package.json, then the CLI
// (short timeout: this only decides whether the pin install can be skipped). Null = unreadable = reinstall.
const dejaVersionOf = (c = {}) => {
    const clean = (v) => { const m = String(v || '').match(/\d+\.\d+\.\d+/); return m ? m[0] : null; };
    if (typeof c.dejaVersion === 'function') { try { return clean(c.dejaVersion()); } catch { return null; } }
    if (typeof c.dejaVersion === 'string') return clean(c.dejaVersion);
    if (typeof c.dejaRoot === 'string' && c.dejaRoot) { const v = readVersion(path.join(c.dejaRoot, '@vshulcz', 'deja-vu')); if (v) return clean(v); }
    return dejaVersion(8000);
};
// c.target = the pin the version check compared against; an install already at the pin skips the global
// npm install (the pin compare alone is not enough: installDeja also runs on every memB install).
const dejaUpdate = async (c) => {
    const say = (m) => { if (typeof c.log === 'function') c.log(m); };
    const nowOf = () => (typeof c.now === 'function' ? c.now() : (typeof c.now === 'number' ? c.now : Date.now()));
    const t0 = nowOf();
    const pin = typeof c.target === 'string' && /^\d+\.\d+\.\d+$/.test(c.target.trim()) ? c.target.trim() : DEJA_VERSION;
    const have = dejaVersionOf(c);
    if (have && have === pin) {
        say(`deja ${have} up to date`);
        say(`[timing] deja: ${((nowOf() - t0) / 1000).toFixed(1)}s`);
        return { unchanged: true, skipped: true };
    }
    must(await c.host.installDeja(), 'deja update');
    say(`[timing] deja: ${((nowOf() - t0) / 1000).toFixed(1)}s`);
};
register({
    id: 'deja', name: 'deja', npm: '@vshulcz/deja-vu', pin: () => DEJA_VERSION,
    detect: () => { const v = dejaVersion(); return { installed: v !== null, version: v }; },
    install: async (c) => must(await c.host.installDeja(), 'deja install'),
    update: dejaUpdate,
    verify: () => dejaVersion() !== null ? { ok: true, detail: dejaVersion() } : { ok: false, detail: 'deja CLI does not respond' },
});

// ---- Token Saver --------------------------------------------------------------------------
// install.py registers a Claude plugin (settings.json enabledPlugins) and a core copy at ~/.token-saver/src/cli.py.
const TS_PLUGIN_KEY = 'token-saver@token-saver-marketplace';
// Microsoft Store Python virtualizes %APPDATA% writes into its package's LocalCache\Roaming.
const storePythonCli = (env = process.env, fsx = fs, home = null) => {
    const localAppData = (env && env.LOCALAPPDATA) || (env && env.USERPROFILE && path.join(env.USERPROFILE, 'AppData', 'Local')) || (home ? path.join(home, 'AppData', 'Local') : '');
    const pkgs = path.join(localAppData, 'Packages');
    try {
        const entries = fsx.readdirSync(pkgs).filter((n) => n.startsWith('PythonSoftwareFoundation.Python.'));
        if (typeof fsx.statSync === 'function') {
            const mtimes = new Map();
            for (const d of entries) {
                try {
                    const s = fsx.statSync(path.join(pkgs, d));
                    mtimes.set(d, (s && s.mtimeMs) || (s && s.mtime && s.mtime.getTime ? s.mtime.getTime() : 0) || 0);
                } catch {
                    mtimes.set(d, 0);
                }
            }
            entries.sort((a, b) => {
                const diff = (mtimes.get(b) || 0) - (mtimes.get(a) || 0);
                return diff !== 0 ? diff : b.localeCompare(a, undefined, { numeric: true });
            });
        } else {
            entries.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        }
        for (const d of entries) {
            const f = path.join(pkgs, d, 'LocalCache', 'Roaming', 'token-saver', 'src', 'cli.py');
            if (fsx.existsSync(f)) return f;
        }
    } catch { /* no Store Python */ }
    return null;
};
const tsCliPath = (home, env = process.env, isWin = process.platform === 'win32') => (
    isWin
        ? path.join((env && env.APPDATA) || path.join(home, 'AppData', 'Roaming'), 'token-saver', 'src', 'cli.py')
        : path.join(home, '.token-saver', 'src', 'cli.py')
);
const findTokenSaverCli = (c = {}, fsx = c.fs || fs) => {
    const home = c.home || homeDir;
    const env = c.env || process.env;
    const isWin = c.platform ? c.platform === 'win32' : (process.platform === 'win32');
    if (!isWin) return tsCliPath(home, env, false);
    const normal = tsCliPath(home, env, true);
    if (fsx.existsSync(normal)) return normal;
    const store = storePythonCli(env, fsx, home);
    if (store && fsx.existsSync(store)) return store;
    return normal;
};
const tokenSaverVerify = (c = {}) => {
    const home = c.home || homeDir;
    const env = c.env || process.env;
    const fsx = c.fs || fs;
    const isWin = c.platform ? c.platform === 'win32' : (process.platform === 'win32');
    const cli = findTokenSaverCli(c, fsx);
    // stats prints box-drawing chars; a piped Windows child defaults to cp1252 and dies with UnicodeEncodeError.
    const run = (cmd, args, e = env) => (c.cliSpawnRun || cliSpawn.run)(cmd, args, { timeout: 10000, env: { ...e, PYTHONIOENCODING: 'utf-8' } });
    let r = run('token-saver', ['stats']);
    let viaPython = false;
    if (r.error && r.error.code === 'ENOENT' && fsx.existsSync(cli)) {
        // cli.py does `from src import ...`: the folder above src/ must be importable, a script path only adds src/ itself.
        r = run(isWin ? 'python' : 'python3', [cli, 'stats'], { ...env, PYTHONPATH: [path.dirname(path.dirname(cli)), env.PYTHONPATH].filter(Boolean).join(path.delimiter) });
        viaPython = true;
    }
    if (r.error && r.error.code === 'ENOENT' && viaPython) return { ok: false, detail: `${cli} exists but ${isWin ? 'python' : 'python3'} could not be started (not on PATH)` };
    if (r.error) return { ok: false, detail: r.error.code === 'ENOENT' ? `CLI missing (token-saver not on PATH, no ${cli})` : `CLI failed (${r.error.code || r.error.message})` };
    if (r.status !== 0) return { ok: false, detail: `CLI failed (exit ${r.status})` };
    const settings = claudeSettings(home, env);
    let on = false;
    try { on = JSON.parse(fsx.readFileSync(settings, 'utf8')).enabledPlugins[TS_PLUGIN_KEY] === true; } catch { /* unreadable or absent */ }
    // The installer never edits PATH on Windows, so a working python <cli> is enough; PATH is only a note.
    return on ? { ok: true, detail: viaPython ? `CLI runs via ${cli} (not on PATH), hook registered` : 'CLI runs, hook registered' } : { ok: false, detail: `hook not registered in ${settings}` };
};
const onPath = (name, env = process.env, fsx = fs, isWin = process.platform === 'win32') => String((env && env.PATH) || '').split(path.delimiter).filter(Boolean)
    .some((d) => (isWin ? ['.exe', '.cmd', '.bat', ''] : ['']).some((ext) => fsx.existsSync(path.join(d, name + ext))));
const claudeSettings = (home, env = process.env) => path.join((env && env.CLAUDE_CONFIG_DIR) ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(home, '.claude'), 'settings.json');
function tokenSaverDetect(c = {}) {
    const home = c.home || homeDir;
    const env = c.env || process.env;
    const fsx = c.fs || fs;
    const isWin = c.platform ? c.platform === 'win32' : (process.platform === 'win32');
    let plugin = false;
    try { plugin = JSON.parse(fsx.readFileSync(claudeSettings(home, env), 'utf8')).enabledPlugins[TS_PLUGIN_KEY] === true; } catch { /* unreadable or absent */ }
    const cli = findTokenSaverCli(c, fsx);
    return { installed: onPath('token-saver', env, fsx, isWin) || fsx.existsSync(cli) || plugin, version: null };
}
register({
    id: 'token-saver', name: 'Token Saver', npm: '@hybridlabor-api/heimdall-token-saver',
    detect: tokenSaverDetect,
    install: async (c) => must(await c.host.installTokenSaver(), 'Token Saver install'),
    update: async (c) => must(await c.host.installTokenSaver(), 'Token Saver update'),
    verify: (c) => tokenSaverVerify(c),
});

// ---- Codenotch (macOS/Windows) ----------------------------------------------------------
const codenotchWinReg = (args) => execFileSync('reg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
const codenotchWinVersion = (reg = codenotchWinReg) => { const i = require('../codenotch').readWinInstall(reg); return i ? i.version : null; };
const codenotchVersion = (reg) => {
    if (process.platform !== 'darwin' && process.platform !== 'win32') return null;
    if (process.platform === 'darwin') {
        const appPath = path.join(process.env.HOME || os.homedir(), 'Applications', 'Codenotch.app');
        if (!fs.existsSync(appPath)) return null;
        try {
            const plist = path.join(appPath, 'Contents', 'Info.plist');
            const v = spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plist], { encoding: 'utf8', timeout: 5000 });
            return !v.error && v.status === 0 ? v.stdout.trim() : null;
        } catch { return null; }
    }
    return codenotchWinVersion(reg);
};
register({
    id: 'codenotch', name: 'Codenotch', npm: null,
    detect: () => { const v = codenotchVersion(); return { installed: v !== null, version: v }; },
    install: async (c) => must(await c.host.maybeInstallCodenotch(), 'Codenotch install'),
    update: async (c) => must(await c.host.maybeInstallCodenotch(), 'Codenotch update'),
    verify: () => { const v = codenotchVersion(); return v ? { ok: true, detail: v } : { ok: false, detail: 'Codenotch app not installed or version not readable' }; },
});

// ---- MCP gateway (block 3): default profile installs it; minimal excludes it via profile.js ----
const gateway = require('./pkg-gateway');
const { DEJA_VERSION, GATEWAY_1MCP_PIN } = require('./pins');
// aosRoot is the persistent ~/.agents tree (bin/, lib/), never the npx cache the installer runs from.
const gwCtx = (c) => ({ ...c, dryRun: !!c.dryRun, platform: process.platform, log: c.log || (() => {}), nodePath: process.execPath, aosRoot: path.join(c.home, '.agents'), uid: typeof process.getuid === 'function' ? process.getuid() : undefined, env: process.env });
register({
    id: gateway.id, name: gateway.name,
    // No npm version of its own: update regenerates mcp.json, presets and harness entries on every run (idempotent, F13).
    alwaysUpdate: true,
    plan: async (c) => {
        const on = gateway.detect(gwCtx(c));
        if (on && c.kernelChanged) return { changed: true, reason: 'kernel/harnesses updated' };
        return { changed: !on, reason: on ? `current (${GATEWAY_1MCP_PIN.split('@').pop()})` : 'not installed' };
    },
    detect: (c) => { const on = gateway.detect(gwCtx(c)); return { installed: on, version: on ? GATEWAY_1MCP_PIN.split('@').pop() : null }; },
    install: (c) => gateway.install(gwCtx(c)),
    update: (c) => gateway.update(gwCtx(c)),
    restart: (c) => gateway.restart(gwCtx(c)),
    verify: (c) => gateway.verify(gwCtx(c), { tries: 60 }), // ~30 s, then a restart grace window (F15/F15b)
    present: (c) => gateway.present(gwCtx(c)),
    uninstall: (c) => gateway.uninstall(gwCtx(c)),
});

// ---- AOS Hub service: same default-profile treatment as the gateway ----
const hubPkg = require('./pkg-hub');
const hubCtx = (c) => ({ ...c, dryRun: !!c.dryRun, platform: process.platform, log: c.log || (() => {}), nodePath: process.execPath, aosRoot: path.join(c.home, '.agents'), uid: typeof process.getuid === 'function' ? process.getuid() : undefined, env: process.env });
register({
    id: hubPkg.id, name: hubPkg.name,
    // No npm version of its own: update regenerates the service definition (idempotent).
    alwaysUpdate: true,
    plan: async (c) => {
        const r = hubPkg.detectRow(hubCtx(c));
        if (r.installed && c.kernelChanged) return { changed: true, reason: 'kernel/harnesses updated' };
        return { changed: !r.installed, reason: r.installed ? 'current' : 'not installed' };
    },
    detect: (c) => hubPkg.detectRow(hubCtx(c)),
    install: (c) => hubPkg.install(hubCtx(c)),
    update: (c) => hubPkg.update(hubCtx(c)),
    verify: (c) => hubPkg.verify(hubCtx(c)),
    present: (c) => hubPkg.present(hubCtx(c)),
    uninstall: (c) => hubPkg.uninstall(hubCtx(c)),
});

// ---- Claude Code mods: fleet (plan 7a), sessions, alert --------------------------------------------
// pkg-fleet reads `claude --version` from stdout, so it gets its own run that pipes output
// instead of the step's log-only run.
const fleet = require('./pkg-fleet');
// cli-spawn resolves claude to its real file on Windows (claude.cmd shim goes through cmd.exe); raw spawnSync cannot run it.
const fleetRun = (cmd, args = [], o = {}) => cliSpawn.run(cmd, args, { timeout: 10000, ...o });
// HOME follows c.home so plugin commands act on the same ~/.claude the files are read from.
const fleetCtx = (c) => ({ ...c, dryRun: !!c.dryRun, log: c.log || (() => {}), env: process.env, run: (cmd, args, o) => fleetRun(cmd, args, { env: { ...process.env, HOME: c.home, USERPROFILE: c.home }, ...o }) });
const retireControlMod = (c) => fleet.retireControl(fleetCtx(c));
// c.manual (Settings -> Install): an explicit request must not report a skip as success.
const modOutcome = (mod, r, c) => {
    if (!r.ok && !r.skipped && !r.optedOut) throw new Error(r.error || r.reason || `${mod.id} install failed`);
    if (c.manual && r.optedOut) throw new Error(mod.id === 'fleet' ? 'opted out (AOS_NO_FLEET / enabledPlugins false)' : 'opted out (enabledPlugins false)');
    if (c.manual && r.skipped) throw new Error(r.hint || (/^Claude Code/.test(r.reason) ? `Claude Code ≥ ${fleet.MIN_VERSION} not found` : r.reason));
    return r.hint ? `skipped: ${r.hint}` : r.reason || (r.changed ? 'enabled' : 'unchanged');
};
// Fresh install and `aos update`: all mods in one settings.json write. Per entry: { entry, msg } or { entry, error }.
async function enableClaudeMods(c, entries) {
    const mods = entries.map((e) => fleet.mods.find((m) => m.id === e.id));
    const rs = await fleet.enable({ ...fleetCtx(c), clearOptOut: !!c.clearOptOut }, mods);
    return rs.map((r, i) => { try { return { entry: entries[i], msg: modOutcome(mods[i], r, c) }; } catch (error) { return { entry: entries[i], error }; } });
}
for (const mod of fleet.mods) {
    register({
        id: mod.id, name: mod.name, claudeMod: mod.KEY,
        detect: (c) => mod.detect(fleetCtx(c)),
        // Also without an AOS version change: a missing or outdated install is repaired by the next update.
        alwaysUpdate: true,
        plan: (c) => (mod.stale(fleetCtx(c)) ? { changed: true, reason: 'mod missing or outdated' } : { changed: false }),
        install: async (c) => modOutcome(mod, await mod.install({ ...fleetCtx(c), clearOptOut: !!c.clearOptOut }), c),
        update: async (c) => { const r = await mod.update(fleetCtx(c)); if (!r.ok && !r.skipped && !r.optedOut) throw new Error(r.error || r.reason || `${mod.id} update failed`); },
        verify: (c) => mod.verify(fleetCtx(c)),
        uninstall: (c) => mod.uninstall(fleetCtx(c)),
    });
}

const syncMembMcp = (c) => { if (copyProblem(c)) syncMcpCopy(c); };

module.exports = { fleetRun, storePythonCli, codenotchVersion, codenotchWinVersion, tokenSaverVerify, tokenSaverDetect, findTokenSaverCli, registry, register, syncMembMcp, enableClaudeMods, retireControlMod, mustList, venvTools, venvBroken, venvPython, readVersion, owUpdate, owVersion, owLatest, owIsSemver, parseOwVersion, dejaUpdate, dejaVersionOf };
