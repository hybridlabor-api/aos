'use strict';
// One shared memB daemon per user, started lazily by the first shim (bin/aos-mcp-shim.mjs) and stopped
// after idleMs without a client lease. The daemon is the installed memB run.py served over MCP
// streamable-http on 127.0.0.1 by bin/aos-memb-serve.py (AOS wrapper; memB itself is not edited):
// random free port + bearer token, both in ~/.aos/run/memb.json (0600, dir 0700). A pid from that
// file is only ever signalled when its command line still shows our serve wrapper ("owned").
// Windows and AOS_MEMB_SHARED=0 keep the old per-session direct entry (membShared()).
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');

const SHIM_FILE = 'aos-mcp-shim.mjs';
const SERVE_FILE = 'aos-memb-serve.py';
const IDLE_MS = 30 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const membShared = ({ platform = process.platform, env = process.env } = {}) =>
    platform !== 'win32' && !['0', 'false', 'off', 'no'].includes(String((env && env.AOS_MEMB_SHARED) ?? '').trim().toLowerCase());

// The daemon is long-lived and shared by every harness, so it never inherits the harness env or the
// whole secrets file: only minimal runtime vars plus the memb-llm keys resolveMembLlm resolved.
// Non-secret MEMB_* vars (MEMB_DATA_DIR, MEMB_USER_ID, MEMB_GROUP_IDS, ...) pass, mirroring the direct
// launcher (bin/aos-mcp-env.mjs spreads process.env); *_KEY/*_TOKEN/*_SECRET stay out except MEMB_LLM_*.
const DAEMON_ENV_VARS = new Set(['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'TMPDIR', 'SHELL', 'TERM', 'TZ', 'SSL_CERT_FILE', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'MEMB_MCP_DIR']);
const MEMB_SECRET_NAME = /_(KEY|TOKEN|SECRET)$/;
function allowDaemonEnv(env = {}) {
    const out = {};
    for (const [k, v] of Object.entries(env && typeof env === 'object' ? env : {})) {
        if (v === undefined) continue;
        if (DAEMON_ENV_VARS.has(k) || k.startsWith('LC_') || k.startsWith('XDG_') || k.startsWith('MEMB_LLM_')
            || (k.startsWith('MEMB_') && !MEMB_SECRET_NAME.test(k))) out[k] = v;
    }
    return out;
}

function daemonPaths(home) {
    const dir = path.join(home, '.aos', 'run');
    return { dir, runFile: path.join(dir, 'memb.json'), lockDir: path.join(dir, 'memb.lock'), clientsDir: path.join(dir, 'memb-clients'), logFile: path.join(dir, 'memb-daemon.log') };
}
const servePyPath = () => path.join(__dirname, '..', 'bin', SERVE_FILE);
const shimPath = (home) => path.join(home, '.agents', 'bin', SHIM_FILE);

// The installed memb-mcp copy the daemon (and the opt-out fallback) runs: explicit MEMB_MCP_DIR first,
// then the gemini mcps dir the installer targets, then the ~/.agents copy some installs use, then the
// other installer targetMcpDir mcps dirs (installer.js resolveTargetPaths): the default platform is
// Claude ('2': ~/.config/Claude on Linux, ~/Library/Application Support/Claude on macOS), so a fresh
// install's only complete copy lives there, not under .gemini.
function resolveMembPaths(home, { platform = process.platform, env = process.env } = {}) {
    const pyName = platform === 'win32' ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
    const dirs = [];
    if (env.MEMB_MCP_DIR) dirs.push(env.MEMB_MCP_DIR);
    dirs.push(path.join(home, '.gemini', 'config', 'mcps', 'memb-mcp'), path.join(home, '.agents', 'mcps', 'memb-mcp'), path.join(home, '.agents', 'memB'));
    if (platform === 'darwin') dirs.push(path.join(home, 'Library', 'Application Support', 'Claude', 'mcps', 'memb-mcp'));
    else if (platform === 'win32') dirs.push(path.join(env.APPDATA || home, 'Claude', 'mcps', 'memb-mcp'));
    else dirs.push(path.join(home, '.config', 'Claude', 'mcps', 'memb-mcp'));
    dirs.push(path.join(home, '.cursor', 'mcps', 'memb-mcp'), path.join(home, '.codex', 'mcps', 'memb-mcp'), path.join(home, '.windsurf', 'mcps', 'memb-mcp'), path.join(home, '.roo', 'mcps', 'memb-mcp'), path.join(home, '.aider', 'mcps', 'memb-mcp'));
    const found = dirs.map((dir) => ({ dir, py: path.join(dir, '.venv', pyName), runPy: path.join(dir, 'run.py') }));
    return found.find((c) => fs.existsSync(c.py) && fs.existsSync(c.runPy)) || found[0];
}

function readRunFile(home) {
    try {
        const r = JSON.parse(fs.readFileSync(daemonPaths(home).runFile, 'utf8'));
        if (!r || !Number.isInteger(r.pid) || r.pid <= 1 || !Number.isInteger(r.port) || !r.token) return null;
        return r;
    } catch { return null; }
}
function writeRunFile(home, run) {
    const p = daemonPaths(home);
    fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(p.dir, 0o700); } catch { /* best effort */ }
    const tmp = `${p.runFile}.${process.pid}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeSync(fd, JSON.stringify(run, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, p.runFile);
    try { fs.chmodSync(p.runFile, 0o600); } catch { /* best effort */ }
}
function removeRunFile(home, pid) {
    const cur = readRunFile(home);
    if (cur && pid !== undefined && cur.pid !== pid) return; // a newer daemon owns the file now
    try { fs.unlinkSync(daemonPaths(home).runFile); } catch { /* already gone */ }
}

const pidAlive = (pid, killFn = (p, s) => process.kill(p, s)) => {
    try { killFn(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
};
const defaultCmdline = (pid) => {
    try { return String(execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 3000 })).trim(); } catch { return ''; }
};
// Owned = alive AND the command line is our serve wrapper. Anything else is never signalled.
function isOwnedRun(run, { killFn, cmdlineFn = defaultCmdline, platform = process.platform } = {}) {
    if (!run || !pidAlive(run.pid, killFn)) return false;
    if (platform === 'win32') return false; // shared mode is POSIX-only; never guess ownership on Windows
    return String(cmdlineFn(run.pid) || '').includes(SERVE_FILE);
}

function healthCheck(run, { timeoutMs = 1500, healthFn } = {}) {
    if (healthFn) return Promise.resolve().then(() => healthFn(run));
    return new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: run.port, path: '/healthz', method: 'GET', headers: { Authorization: `Bearer ${run.token}` }, timeout: timeoutMs }, (res) => { res.resume(); resolve(res.statusCode === 200); });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
        req.end();
    });
}
async function waitHealthy(run, { waitMs = 20000, pollMs = 250, healthFn, deadFn } = {}) {
    const end = Date.now() + waitMs;
    for (;;) {
        if (deadFn && deadFn()) return false; // child already died (e.g. bind failed): stop polling at once
        if (await healthCheck(run, { healthFn })) return true;
        if (Date.now() >= end) return false;
        await sleep(pollMs);
    }
}
function pickPort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer();
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    });
}

// Atomic mkdir lock with holder pid; a stale lock (old + dead holder) is stolen, never waited on forever.
async function acquireLock(home, { lockWaitMs = 20000, staleMs = 30000, now = Date.now, killFn } = {}) {
    const p = daemonPaths(home);
    fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
    const end = now() + lockWaitMs;
    for (;;) {
        try {
            fs.mkdirSync(p.lockDir);
            fs.writeFileSync(path.join(p.lockDir, 'holder.json'), JSON.stringify({ pid: process.pid, at: now() }), { mode: 0o600 });
            return () => { try { const h = JSON.parse(fs.readFileSync(path.join(p.lockDir, 'holder.json'), 'utf8')); if (h.pid === process.pid) fs.rmSync(p.lockDir, { recursive: true, force: true }); } catch { /* gone */ } };
        } catch (e) {
            if (e.code !== 'EEXIST') throw e;
            let holder = null;
            try { holder = JSON.parse(fs.readFileSync(path.join(p.lockDir, 'holder.json'), 'utf8')); } catch { /* racing write */ }
            if (holder && now() - holder.at > staleMs && !pidAlive(holder.pid, killFn)) {
                // Steal by atomically renaming the stale dir aside: only one racing waiter wins the
                // rename, so nobody can delete a fresh lock another waiter just created.
                const aside = `${p.lockDir}.stale-${process.pid}-${now()}-${crypto.randomBytes(4).toString('hex')}`;
                try { fs.renameSync(p.lockDir, aside); } catch { continue; }
                try { fs.rmSync(aside, { recursive: true, force: true }); } catch { /* stolen already */ }
                continue;
            }
            if (now() >= end) throw new Error(`memb daemon start lock not acquired within ${lockWaitMs}ms (${p.lockDir})`);
            await sleep(100);
        }
    }
}

// TERM, wait, then KILL: a hung import that ignores SIGTERM must not survive into a respawn
// against the same memB DB. Resolves true only once the pid is actually gone.
async function terminatePid(pid, { killFn = (p, s) => process.kill(p, s), child = null, graceMs = 1500, pollMs = 50 } = {}) {
    if (!Number.isInteger(pid) || !pidAlive(pid, killFn)) return true;
    const sig = (s) => { try { if (child && typeof child.kill === 'function') child.kill(s); else killFn(pid, s); } catch { /* gone */ } };
    const waitGone = async (ms) => {
        const end = Date.now() + ms;
        while (pidAlive(pid, killFn)) {
            if (Date.now() >= end) return false;
            await sleep(pollMs);
        }
        return true;
    };
    sig('SIGTERM');
    if (await waitGone(graceMs)) return true;
    sig('SIGKILL');
    return waitGone(graceMs);
}

async function ensureDaemon(opts = {}) {
    const home = opts.home || os.homedir();
    const spawnFn = opts.spawnFn || spawn;
    const idleMs = opts.idleMs ?? IDLE_MS;
    const fast = async () => {
        const run = readRunFile(home);
        if (run && isOwnedRun(run, opts) && await healthCheck(run, opts)) return { ...run, started: false };
        return null;
    };
    const ok = await fast();
    if (ok) return ok;
    const release = await acquireLock(home, opts);
    try {
        const again = await fast();
        if (again) return again;
        removeRunFile(home); // dead or foreign pid: the file is stale, the process (if any) is left alone
        const { py, runPy, dir } = resolveMembPaths(home, opts);
        const servePy = opts.servePy || servePyPath();
        const token = opts.token || crypto.randomBytes(32).toString('hex');
        const p = daemonPaths(home);
        fs.mkdirSync(p.clientsDir, { recursive: true, mode: 0o700 });
        const command = opts.command || [py, servePy, runPy];
        if (!opts.command && (!fs.existsSync(py) || !fs.existsSync(runPy) || !fs.existsSync(servePy))) throw new Error(`memb daemon not found: python=${py} run.py=${runPy} serve.py=${servePy} (install memB: aos package install memb)`); // fail fast, never poll 20s for a child that cannot start
        // pickPort() releases the probe port seconds before the python daemon binds it (bind happens
        // after run.py import), so another local process can take it in between and the daemon dies on
        // bind. Retry internally with a fresh port when the child dies before becoming healthy; a
        // pinned opts.port is honoured as-is (one attempt).
        const maxAttempts = opts.port ? 1 : Math.max(1, opts.portAttempts ?? 3);
        for (let attempt = 1; ; attempt++) {
            const port = opts.port || await pickPort();
            const env = { ...allowDaemonEnv(opts.env || process.env), ...allowDaemonEnv(opts.daemonEnv || {}), HOME: home, MEMB_DAEMON_PORT: String(port), MEMB_DAEMON_TOKEN: token, MEMB_CLIENTS_DIR: p.clientsDir, AOS_MEMB_IDLE_SEC: String(Math.max(1, Math.round(idleMs / 1000))) };
            let logFd = null;
            let stdio = ['ignore', 'ignore', 'ignore'];
            if (!opts.spawnFn) { try { logFd = fs.openSync(p.logFile, 'a', 0o600); try { fs.chmodSync(p.logFile, 0o600); } catch { /* best effort */ } stdio = ['ignore', logFd, logFd]; } catch { logFd = null; } }
            const child = spawnFn(command[0], command.slice(1), { env, detached: true, stdio, windowsHide: true });
            if (logFd !== null) try { fs.closeSync(logFd); } catch { /* child holds its own copy */ }
            if (!child || !Number.isInteger(child.pid)) throw new Error(`memb daemon spawn returned no pid (${command[0]} ${command[1] || ''})`);
            if (typeof child.unref === 'function') child.unref();
            let exited = false;
            if (typeof child.once === 'function') { child.once('exit', () => { exited = true; }); child.once('error', () => { exited = true; }); }
            const deadFn = () => exited || !pidAlive(child.pid, opts.killFn);
            const run = { pid: child.pid, port, token, startedAt: new Date().toISOString(), command: command.join(' '), membDir: dir };
            try {
                writeRunFile(home, run);
            } catch (e) {
                // Never leave a detached daemon running untracked (no run file, next shim spawns a second).
                await terminatePid(child.pid, { killFn: opts.killFn, child, graceMs: opts.killGraceMs ?? 1500 });
                throw e;
            }
            if (!await waitHealthy(run, { ...opts, deadFn })) {
                if (deadFn()) {
                    removeRunFile(home, run.pid);
                    if (attempt < maxAttempts) continue; // port was taken (or early death): fresh port, try again
                    throw new Error(`memb daemon died before becoming healthy on 127.0.0.1:${port} (attempt ${attempt}/${maxAttempts}); see ${p.logFile}`);
                }
                // Ownership recheck before signalling by pid (our own child handle counts as owned);
                // escalate TERM->KILL and only drop the run file once the pid is gone, so a hung
                // daemon cannot survive into the caller's next respawn against the same DB.
                const owned = run.pid === child.pid || isOwnedRun(run, opts);
                const gone = owned ? await terminatePid(child.pid, { killFn: opts.killFn, child, graceMs: opts.killGraceMs ?? 1500 }) : !pidAlive(child.pid, opts.killFn);
                if (gone) removeRunFile(home, run.pid);
                throw new Error(`memb daemon did not become healthy on 127.0.0.1:${port} within ${opts.waitMs ?? 20000}ms; see ${p.logFile}`);
            }
            return { ...run, started: true };
        }
    } finally { release(); }
}

// Client leases: one file per shim pid under memb-clients/, refreshed by heartbeat. The python daemon
// watches the same files in-process; stopIfIdle is the JS mirror (status path, tests, opportunistic calls).
function registerClient({ home, pid = process.pid, now = Date.now } = {}) {
    const p = daemonPaths(home);
    fs.mkdirSync(p.clientsDir, { recursive: true, mode: 0o700 });
    const file = path.join(p.clientsDir, `${pid}.json`);
    fs.writeFileSync(file, JSON.stringify({ pid, updatedAt: new Date(now()).toISOString() }), { mode: 0o600 });
    return file;
}
function unregisterClient({ home, pid = process.pid } = {}) {
    try { fs.unlinkSync(path.join(daemonPaths(home).clientsDir, `${pid}.json`)); } catch { /* already gone */ }
}
function listClients({ home, idleMs = IDLE_MS, now = Date.now, killFn } = {}) {
    const dir = daemonPaths(home).clientsDir;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.filter((n) => /^\d+\.json$/.test(n)).map((n) => {
        try {
            const c = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
            const at = Date.parse(c.updatedAt);
            return { pid: c.pid, updatedAt: c.updatedAt, fresh: Number.isFinite(at) && now() - at <= idleMs && pidAlive(c.pid, killFn) };
        } catch { return null; }
    }).filter(Boolean);
}

function stopRun(home, run, opts = {}) {
    const { killFn = (p, s) => process.kill(p, s), signal = 'SIGTERM' } = opts;
    // Recheck ownership at signal time: a recycled/foreign pid is never signalled or unrecorded.
    if (run && pidAlive(run.pid, killFn) && !isOwnedRun(run, opts)) return { stopped: false, reason: 'not-owned', pid: run.pid };
    try { killFn(run.pid, signal); } catch { /* already gone */ }
    removeRunFile(home, run && run.pid);
    return { stopped: true, pid: run && run.pid };
}
function stopDaemon(opts = {}) {
    const home = opts.home || os.homedir();
    const run = readRunFile(home);
    if (!run) return { stopped: false, reason: 'no-daemon' };
    if (!pidAlive(run.pid, opts.killFn)) { removeRunFile(home, run.pid); return { stopped: false, reason: 'gone', pid: run.pid }; }
    if (!isOwnedRun(run, opts)) return { stopped: false, reason: 'not-owned', pid: run.pid }; // never kill a pid we do not own
    return stopRun(home, run, opts);
}
function stopIfIdle(opts = {}) {
    const home = opts.home || os.homedir();
    const idleMs = opts.idleMs ?? IDLE_MS;
    const run = readRunFile(home);
    if (!run) return { stopped: false, reason: 'no-daemon' };
    const clients = listClients({ home, idleMs, now: opts.now, killFn: opts.killFn });
    if (clients.some((c) => c.fresh)) return { stopped: false, reason: 'active', clients };
    const r = stopDaemon(opts);
    return { ...r, clients };
}
function daemonStatus(opts = {}) {
    const home = opts.home || os.homedir();
    const run = readRunFile(home);
    return { running: Boolean(run) && pidAlive(run.pid, opts.killFn), owned: run ? isOwnedRun(run, opts) : false, run, clients: listClients({ home, now: opts.now, killFn: opts.killFn }) };
}

module.exports = {
    SHIM_FILE, SERVE_FILE, IDLE_MS, membShared, allowDaemonEnv, daemonPaths, servePyPath, shimPath, resolveMembPaths,
    readRunFile, writeRunFile, removeRunFile, pidAlive, isOwnedRun, healthCheck, waitHealthy,
    acquireLock, ensureDaemon, terminatePid, registerClient, unregisterClient, listClients, stopDaemon, stopIfIdle, daemonStatus,
};
