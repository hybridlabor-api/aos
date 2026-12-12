'use strict';
// Shared memB daemon + stdio shim (lib/memb-daemon.js, bin/aos-mcp-shim.mjs, bin/aos-memb-serve.py).
// Everything runs in a temp HOME against a fake daemon (node http server): no real memB, no real HOME.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const daemon = require('../lib/memb-daemon.js');
const { wrapServer, unwrap } = require('../lib/mcp-secrets.js');
const { isSessionMcp } = require('../lib/session-reap.js');
const uninstallRecords = require('../lib/uninstall-records.js');

const FAKE_DAEMON = `
const http = require('http');
const srv = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + process.env.MEMB_DAEMON_TOKEN) { res.writeHead(401); return res.end('{}'); }
  if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
  if (req.url === '/mcp' && req.method === 'POST') {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      let m; try { m = JSON.parse(b); } catch { res.writeHead(400); return res.end('{}'); }
      if (m.id === undefined) { res.writeHead(202); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { method: m.method } }));
    }); return;
  }
  res.writeHead(404); res.end('{}');
});
srv.listen(Number(process.env.MEMB_DAEMON_PORT), '127.0.0.1');
`;

function tempHome(t) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-memb-shim-'));
    t.after(() => { try { daemon.stopDaemon({ home }); } catch { /* not running */ } fs.rmSync(home, { recursive: true, force: true }); });
    return home;
}
// A fake memb-mcp install whose "python" is a node script speaking the daemon HTTP contract.
function fakeMemb(home) {
    const dir = path.join(home, 'fake-memb');
    const pyDir = path.join(dir, '.venv', 'bin');
    fs.mkdirSync(pyDir, { recursive: true });
    const py = path.join(pyDir, 'python');
    fs.writeFileSync(py, `#!/usr/bin/env node\n${FAKE_DAEMON}`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'run.py'), '# fake run.py (never imported by the fake python)\n');
    return dir;
}
const fakeSpawn = (file, args, opts) => spawn(file, args, opts);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('membShared: Windows and AOS_MEMB_SHARED=0 opt out', () => {
    assert.equal(daemon.membShared({ platform: 'darwin', env: {} }), true);
    assert.equal(daemon.membShared({ platform: 'win32', env: {} }), false);
    assert.equal(daemon.membShared({ platform: 'linux', env: { AOS_MEMB_SHARED: '0' } }), false);
    assert.equal(daemon.membShared({ platform: 'linux', env: { AOS_MEMB_SHARED: 'off' } }), false);
});

test('resolveMembPaths finds the installer-default Claude mcps copy, not only .gemini', (t) => {
    // Regression: a fresh install targets platform '2' (Claude) by default, so on Linux the only
    // complete memb-mcp copy is ~/.config/Claude/mcps/memb-mcp; resolving to the missing .gemini
    // run.py made `aos status`/`update` report memb broken in shared-daemon mode.
    const writeFakeMemb = (dir) => {
        fs.mkdirSync(path.join(dir, '.venv', 'bin'), { recursive: true });
        fs.writeFileSync(path.join(dir, '.venv', 'bin', 'python'), '#!/usr/bin/env node\n', { mode: 0o755 });
        fs.writeFileSync(path.join(dir, 'run.py'), '# fake run.py\n');
    };
    const home = tempHome(t);
    const gemini = path.join(home, '.gemini', 'config', 'mcps', 'memb-mcp');
    fs.mkdirSync(gemini, { recursive: true });
    fs.writeFileSync(path.join(gemini, 'run.py'), '# run.py without a venv python: incomplete, must not win\n');
    const linuxDir = path.join(home, '.config', 'Claude', 'mcps', 'memb-mcp');
    writeFakeMemb(linuxDir);
    const linux = daemon.resolveMembPaths(home, { platform: 'linux', env: {} });
    assert.equal(linux.dir, linuxDir);
    assert.equal(linux.runPy, path.join(linuxDir, 'run.py'));
    assert.ok(fs.existsSync(linux.py) && fs.existsSync(linux.runPy));

    const home2 = tempHome(t);
    const darwinDir = path.join(home2, 'Library', 'Application Support', 'Claude', 'mcps', 'memb-mcp');
    writeFakeMemb(darwinDir);
    assert.equal(daemon.resolveMembPaths(home2, { platform: 'darwin', env: {} }).dir, darwinDir);
});

test('wrapServer: memb_mcp becomes the shim entry, opt-out keeps the launcher form', () => {
    const cfg = { command: '/py/python', args: ['/x/memb-mcp/run.py'], env: { GEMINI_API_KEY: 'AIza-secret-value', KEEP: '1' } };
    const shim = wrapServer('memb_mcp', cfg, '/h/.agents/bin/aos-mcp-env.mjs');
    assert.equal(shim.command, 'node');
    assert.match(shim.args[0], /aos-mcp-shim\.mjs$/);
    assert.deepEqual(shim.args.slice(1), ['memb']);
    assert.equal(shim.env.GEMINI_API_KEY, undefined, 'no secret value in the entry');
    assert.equal(shim.env.KEEP, '1');
    assert.equal(unwrap(shim).shim, true);
    const direct = wrapServer('memb_mcp', cfg, '/h/.agents/bin/aos-mcp-env.mjs', [], { env: { AOS_MEMB_SHARED: '0' } });
    assert.match(direct.args[0], /aos-mcp-env\.mjs$/);
    assert.ok(direct.args.includes('GEMINI_API_KEY'));
    const win = wrapServer('memb_mcp', cfg, '/h/.agents/bin/aos-mcp-env.mjs', [], { platform: 'win32', env: {} });
    assert.match(win.args[0], /aos-mcp-env\.mjs$/);
    // Shim entry written while shared was on, then AOS_MEMB_SHARED=0: direct form must point at the
    // real gemini mcps python (home is three dirname levels up from ~/.agents/bin/<launcher>).
    const back = wrapServer('memb_mcp', shim, '/h/.agents/bin/aos-mcp-env.mjs', [], { env: { AOS_MEMB_SHARED: '0' } });
    const sep = back.args.indexOf('--');
    assert.equal(back.args[sep + 1], '/h/.gemini/config/mcps/memb-mcp/.venv/bin/python');
    assert.equal(back.args[sep + 2], '/h/.gemini/config/mcps/memb-mcp/run.py');
    assert.ok(back.args.includes('GEMINI_API_KEY'));
});

test('daemon env is allowlisted: no harness secrets reach the shared daemon', async (t) => {
    const picked = daemon.allowDaemonEnv({ PATH: '/bin', HOME: '/h', GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_secret', RANDOM_SECRET: 'x', GEMINI_API_KEY: 'g', MEMB_LLM_API_KEY: 'm', LC_ALL: 'C', MEMB_DATA_DIR: '/data', MEMB_USER_ID: 'ann', MEMB_GROUP_IDS: 'crew', MEMB_API_KEY: 'leak', MEMB_DAEMON_TOKEN: 'leak', MEMB_FOO_SECRET: 'leak' });
    assert.equal(picked.PATH, '/bin');
    assert.equal(picked.GEMINI_API_KEY, 'g');
    assert.equal(picked.MEMB_LLM_API_KEY, 'm');
    assert.equal(picked.MEMB_DATA_DIR, '/data');
    assert.equal(picked.MEMB_USER_ID, 'ann');
    assert.equal(picked.MEMB_GROUP_IDS, 'crew');
    assert.equal(picked.GITHUB_PERSONAL_ACCESS_TOKEN, undefined);
    assert.equal(picked.RANDOM_SECRET, undefined);
    assert.equal(picked.MEMB_API_KEY, undefined, 'non-LLM MEMB_* keys must not reach the shared daemon');
    assert.equal(picked.MEMB_DAEMON_TOKEN, undefined);
    assert.equal(picked.MEMB_FOO_SECRET, undefined);

    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    let seenEnv = null;
    const capturingSpawn = (file, args, opts) => { seenEnv = opts.env; return spawn(file, args, opts); };
    const dataDir = path.join(home, 'memb-data');
    const run = await daemon.ensureDaemon({ home, spawnFn: capturingSpawn, command: [process.execPath, script], waitMs: 8000, env: { ...process.env, GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_secret', GEMINI_API_KEY: 'gkey', MEMB_DATA_DIR: dataDir, MEMB_USER_ID: 'ann', MEMB_GROUP_IDS: 'crew', MEMB_API_KEY: 'leak' } });
    assert.equal(run.started, true);
    assert.equal(seenEnv.GITHUB_PERSONAL_ACCESS_TOKEN, undefined, 'github token must not sit in the long-lived daemon env');
    assert.equal(seenEnv.GEMINI_API_KEY, 'gkey');
    assert.equal(seenEnv.MEMB_DATA_DIR, dataDir, 'MEMB_DATA_DIR set in the parent reaches the daemon child');
    assert.equal(seenEnv.MEMB_USER_ID, 'ann');
    assert.equal(seenEnv.MEMB_GROUP_IDS, 'crew');
    assert.equal(seenEnv.MEMB_API_KEY, undefined, 'non-LLM MEMB_* keys must not reach the daemon child');
    assert.ok(seenEnv.PATH);
});

test('session reaper reaps shims but never the shared daemon', () => {
    assert.ok(isSessionMcp('node /h/.agents/bin/aos-mcp-shim.mjs memb'));
    assert.ok(!isSessionMcp('python /h/.agents/bin/aos-memb-serve.py /h/.gemini/config/mcps/memb-mcp/run.py'));
});

test('ensureDaemon auto-starts via injected spawn and writes a 0600 run file', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js'); // name carries the ownership marker
    fs.writeFileSync(script, FAKE_DAEMON);
    const run = await daemon.ensureDaemon({ home, spawnFn: fakeSpawn, command: [process.execPath, script], waitMs: 8000 });
    assert.equal(run.started, true);
    assert.ok(run.pid > 1 && run.port > 0 && run.token);
    const st = fs.statSync(daemon.daemonPaths(home).runFile);
    assert.equal(st.mode & 0o777, 0o600);
    const again = await daemon.ensureDaemon({ home, spawnFn: fakeSpawn, command: [process.execPath, script] });
    assert.equal(again.started, false);
    assert.equal(again.pid, run.pid);
    assert.equal(daemon.daemonStatus({ home }).running, true);
});

test('stopIfIdle: fresh lease keeps the daemon, expired lease stops only the owned pid', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    const run = await daemon.ensureDaemon({ home, spawnFn: fakeSpawn, command: [process.execPath, script], waitMs: 8000 });
    daemon.registerClient({ home });
    assert.equal(daemon.stopIfIdle({ home, idleMs: 1000 }).stopped, false);
    daemon.unregisterClient({ home });
    const r = daemon.stopIfIdle({ home, idleMs: 1000, now: () => Date.now() + 60000 });
    assert.equal(r.stopped, true);
    assert.equal(r.pid, run.pid);
    await sleep(150);
    assert.equal(daemon.pidAlive(run.pid), false);
});

test('stopDaemon refuses a pid it does not own (never kills)', (t) => {
    const home = tempHome(t);
    daemon.writeRunFile(home, { pid: process.pid, port: 9, token: 'x' });
    const r = daemon.stopDaemon({ home });
    assert.equal(r.stopped, false);
    assert.equal(r.reason, 'not-owned');
});

test('start lock: a stale lock is stolen, a live lock times out', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    const p = daemon.daemonPaths(home);
    fs.mkdirSync(p.lockDir, { recursive: true });
    fs.writeFileSync(path.join(p.lockDir, 'holder.json'), JSON.stringify({ pid: 2147483646, at: Date.now() - 60000 }));
    const run = await daemon.ensureDaemon({ home, spawnFn: fakeSpawn, command: [process.execPath, script], waitMs: 8000 });
    assert.equal(run.started, true);
    daemon.stopDaemon({ home });

    const home2 = tempHome(t);
    const p2 = daemon.daemonPaths(home2);
    fs.mkdirSync(p2.lockDir, { recursive: true });
    fs.writeFileSync(path.join(p2.lockDir, 'holder.json'), JSON.stringify({ pid: process.pid, at: Date.now() }));
    await assert.rejects(daemon.ensureDaemon({ home: home2, spawnFn: fakeSpawn, command: [process.execPath, script], lockWaitMs: 300, waitMs: 1000 }), /lock/);
});

test('start lock: two waiters racing one stale lock cannot both hold it', async (t) => {
    const home = tempHome(t);
    const p = daemon.daemonPaths(home);
    fs.mkdirSync(p.lockDir, { recursive: true });
    fs.writeFileSync(path.join(p.lockDir, 'holder.json'), JSON.stringify({ pid: 2147483646, at: Date.now() - 60000 }));
    const attempt = () => daemon.acquireLock(home, { lockWaitMs: 600, staleMs: 1000 });
    const results = await Promise.allSettled([attempt(), attempt()]);
    const held = results.filter((r) => r.status === 'fulfilled');
    const timedOut = results.filter((r) => r.status === 'rejected' && /lock/.test(r.reason.message));
    assert.equal(held.length, 1, 'exactly one waiter steals the stale lock');
    assert.equal(timedOut.length, 1, 'the other waiter does not delete the fresh lock and waits');
    held[0].value();
    const leftovers = fs.readdirSync(p.dir).filter((n) => n.includes('.stale-'));
    assert.deepEqual(leftovers, [], 'the renamed-aside stale lock was cleaned up');
    const again = await daemon.acquireLock(home, { lockWaitMs: 1000 });
    again();
});

test('ensureDaemon kills the child when writing the run file fails (no untracked daemon)', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    const p = daemon.daemonPaths(home);
    fs.mkdirSync(p.runFile, { recursive: true }); // memb.json as a directory: the rename onto it fails
    let pid = null;
    const capturingSpawn = (file, args, opts) => { const c = spawn(file, args, opts); pid = c.pid; return c; };
    await assert.rejects(daemon.ensureDaemon({ home, spawnFn: capturingSpawn, command: [process.execPath, script], waitMs: 2000, killGraceMs: 300 }));
    assert.ok(pid > 1);
    await sleep(200);
    assert.equal(daemon.pidAlive(pid), false, 'the just-spawned daemon was killed, not left untracked');
});

test('ensureDaemon health timeout escalates TERM to KILL before allowing a respawn', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, "process.on('SIGTERM', () => {});\nsetInterval(() => {}, 1000);\n"); // hung import, ignores TERM, never listens
    let pid = null;
    const capturingSpawn = (file, args, opts) => { const c = spawn(file, args, opts); pid = c.pid; return c; };
    await assert.rejects(
        daemon.ensureDaemon({ home, spawnFn: capturingSpawn, command: [process.execPath, script], waitMs: 800, killGraceMs: 300 }),
        /did not become healthy/,
    );
    assert.ok(pid > 1);
    assert.equal(daemon.pidAlive(pid), false, 'SIGTERM-ignoring daemon was SIGKILLed before the throw');
    assert.equal(fs.existsSync(daemon.daemonPaths(home).runFile), false, 'run file removed only after the pid died');
});

test('ensureDaemon retries with a fresh port when the daemon dies before binding (port race)', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    const ports = [];
    let calls = 0;
    const flakySpawn = (file, args, opts) => {
        calls++;
        ports.push(opts.env.MEMB_DAEMON_PORT);
        if (calls === 1) return spawn(process.execPath, ['-e', 'process.exit(3)'], opts); // bind lost: died at once
        return spawn(file, args, opts);
    };
    const run = await daemon.ensureDaemon({ home, spawnFn: flakySpawn, command: [process.execPath, script], waitMs: 8000 });
    assert.equal(run.started, true);
    assert.equal(calls, 2, 'retried internally instead of stalling every shim on a health timeout');
    assert.notEqual(ports[0], ports[1], 'the retry used a fresh port');
    assert.equal(String(run.port), ports[1]);
});

test('uninstall stops the shared daemon, removes run artifacts, keeps secrets.env; recorded shim files go', async (t) => {
    const home = tempHome(t);
    const script = path.join(home, 'aos-memb-serve.py.js');
    fs.writeFileSync(script, FAKE_DAEMON);
    const run = await daemon.ensureDaemon({ home, spawnFn: fakeSpawn, command: [process.execPath, script], waitMs: 8000 });
    daemon.registerClient({ home });
    const p = daemon.daemonPaths(home);
    fs.writeFileSync(p.logFile, 'log');
    fs.writeFileSync(mcpSecretsPath(home), 'GEMINI_API_KEY="x"\n', { mode: 0o600 });
    function mcpSecretsPath(h) { return path.join(h, '.aos', 'secrets.env'); }

    const dry = uninstallRecords.reverseMembDaemon({ home, dryRun: true });
    assert.ok(dry.some((l) => l.includes('would be stopped')));
    assert.equal(daemon.pidAlive(run.pid), true, 'dry run stops nothing');
    assert.ok(fs.existsSync(p.runFile));

    const lines = uninstallRecords.reverseMembDaemon({ home, dryRun: false });
    assert.ok(lines.some((l) => l.includes('stopped')));
    await sleep(200);
    assert.equal(daemon.pidAlive(run.pid), false, 'daemon stopped by uninstall');
    assert.equal(fs.existsSync(p.runFile), false, 'bearer-token run file removed');
    assert.equal(fs.existsSync(p.clientsDir), false, 'client leases removed');
    assert.equal(fs.existsSync(p.logFile), false, 'daemon log removed');
    assert.ok(fs.existsSync(mcpSecretsPath(home)), 'secrets.env (user data) is kept');

    // Recorded generated files (the installer records the shim/serve/libs) are removed while unedited.
    const shimDest = path.join(home, '.agents', 'bin', 'aos-mcp-shim.mjs');
    fs.mkdirSync(path.dirname(shimDest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'bin', 'aos-mcp-shim.mjs'), shimDest);
    uninstallRecords.recordGeneratedFiles(home, [shimDest]);
    uninstallRecords.reverseGeneratedFiles({ home, dryRun: false });
    assert.equal(fs.existsSync(shimDest), false, 'recorded installed shim file removed by uninstall');
});

test('daemon log is 0600 and a pre-existing run dir is chmodded 0700', async (t) => {
    const home = tempHome(t);
    const membDir = fakeMemb(home);
    const p = daemon.daemonPaths(home);
    fs.mkdirSync(p.dir, { recursive: true, mode: 0o755 });
    fs.writeFileSync(p.logFile, '', { mode: 0o644 });
    const run = await daemon.ensureDaemon({ home, env: { ...process.env, MEMB_MCP_DIR: membDir }, waitMs: 8000 });
    assert.equal(run.started, true);
    assert.equal(fs.statSync(p.dir).mode & 0o777, 0o700, 'run dir tightened even when it pre-existed');
    assert.equal(fs.statSync(p.logFile).mode & 0o777, 0o600, 'daemon log is not world-readable');
});

test('ensureDaemon fails fast when the memb install is missing (no 20s health poll)', async (t) => {
    const home = tempHome(t);
    const started = Date.now();
    await assert.rejects(
        daemon.ensureDaemon({ home, env: { MEMB_MCP_DIR: path.join(home, 'no-such-memb') } }),
        /memb daemon not found/,
    );
    assert.ok(Date.now() - started < 5000, 'rejected immediately instead of polling a dead child for waitMs');
    assert.equal(fs.existsSync(daemon.daemonPaths(home).runFile), false);
});

function runShim(t, home, membDir) {
    const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'aos-mcp-shim.mjs'), 'memb'], {
        env: { ...process.env, HOME: home, MEMB_MCP_DIR: membDir }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = [];
    const waiters = [];
    let buf = '';
    child.stdout.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) { lines.push(line); waiters.splice(0).forEach((w) => w()); } }
    });
    t.after(() => { try { child.stdin.end(); } catch { /* gone */ } try { child.kill('SIGKILL'); } catch { /* gone */ } });
    const nextLine = async (timeoutMs = 15000) => {
        const end = Date.now() + timeoutMs;
        while (!lines.length) {
            if (Date.now() > end) throw new Error('timeout waiting for shim output');
            await new Promise((r) => { waiters.push(r); setTimeout(r, 100); });
        }
        return JSON.parse(lines.shift());
    };
    return { child, nextLine, lines };
}

test('shim forwards JSON-RPC, swallows notifications, auto-starts and reconnects after daemon death', async (t) => {
    const home = tempHome(t);
    const membDir = fakeMemb(home);
    const { child, nextLine } = runShim(t, home, membDir);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
    const init = await nextLine();
    assert.equal(init.id, 1);
    assert.equal(init.result.method, 'initialize');

    const first = daemon.readRunFile(home);
    assert.ok(first && first.pid > 1, 'daemon auto-started and recorded its run file');

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
    const list = await nextLine();
    assert.equal(list.id, 2, 'notification produced no output line');

    process.kill(first.pid, 'SIGTERM'); // our own fake daemon child
    await sleep(300);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_memory' } }) + '\n');
    const call = await nextLine();
    assert.equal(call.id, 3);
    assert.equal(call.result.method, 'tools/call');
    const second = daemon.readRunFile(home);
    assert.ok(second && second.pid !== first.pid, 'a fresh daemon was started on reconnect');

    child.stdin.end(); // shim exits when stdin closes
    const code = await new Promise((r) => child.on('exit', r));
    assert.equal(code, 0);
});

test('shim does not retry a tools/call after ECONNRESET (no duplicated write)', async (t) => {
    const home = tempHome(t);
    const dir = path.join(home, 'fake-memb');
    const pyDir = path.join(dir, '.venv', 'bin');
    fs.mkdirSync(pyDir, { recursive: true });
    const countFile = path.join(home, 'calls.log');
    const script = `#!/usr/bin/env node
const http = require('http'); const fs = require('fs');
const countFile = ${JSON.stringify(countFile)};
const srv = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + process.env.MEMB_DAEMON_TOKEN) { res.writeHead(401); return res.end('{}'); }
  if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
  if (req.url === '/mcp' && req.method === 'POST') {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      let m; try { m = JSON.parse(b); } catch { res.writeHead(400); return res.end('{}'); }
      if (m.method === 'tools/call') {
        const lines = fs.existsSync(countFile) ? fs.readFileSync(countFile, 'utf8').split('\\n').filter(Boolean) : [];
        fs.appendFileSync(countFile, 'call\\n');
        if (lines.length === 0) { req.socket.destroy(); return; } // reset AFTER the call arrived/executed
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { method: m.method } }));
    }); return;
  }
  res.writeHead(404); res.end('{}');
});
srv.listen(Number(process.env.MEMB_DAEMON_PORT), '127.0.0.1');
`;
    fs.writeFileSync(path.join(pyDir, 'python'), script, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'run.py'), '# fake\n');
    const { child, nextLine } = runShim(t, home, dir);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
    assert.equal((await nextLine()).id, 1);
    const first = daemon.readRunFile(home);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_memory' } }) + '\n');
    const failed = await nextLine();
    assert.equal(failed.id, 2);
    assert.ok(failed.error, 'reset after execution surfaces an error instead of retrying');
    await sleep(300);
    const calls = fs.readFileSync(countFile, 'utf8').split('\n').filter(Boolean);
    assert.equal(calls.length, 1, 'the mutating call reached the daemon exactly once');
    assert.equal(daemon.readRunFile(home).pid, first.pid, 'no fresh daemon was spawned for a retry');
    child.stdin.end();
    await new Promise((r) => child.on('exit', r));
});

test('shim with AOS_MEMB_SHARED=0 uses the fallback path, not a daemon', async (t) => {
    const home = tempHome(t);
    // stdio fake memb: the fallback (direct launcher) path must actually serve requests, not just start.
    const membDir = path.join(home, 'fake-memb');
    const pyDir = path.join(membDir, '.venv', 'bin');
    fs.mkdirSync(pyDir, { recursive: true });
    fs.writeFileSync(path.join(pyDir, 'python'), [
        '#!/usr/bin/env node',
        "const rl = require('readline').createInterface({ input: process.stdin });",
        "rl.on('line', (line) => { let m; try { m = JSON.parse(line); } catch { return; } if (m.id === undefined) return; process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { method: m.method } }) + '\\n'); });",
        '',
    ].join('\n'), { mode: 0o755 });
    fs.writeFileSync(path.join(membDir, 'run.py'), '# fake stdio run.py\n');
    const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'aos-mcp-shim.mjs'), 'memb'], {
        env: { ...process.env, HOME: home, MEMB_MCP_DIR: membDir, AOS_MEMB_SHARED: '0' }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    t.after(() => { try { child.stdin.end(); } catch { /* gone */ } try { child.kill('SIGKILL'); } catch { /* gone */ } });
    const firstLine = new Promise((resolve) => { let buf = ''; child.stdout.on('data', (c) => { buf += c; const i = buf.indexOf('\n'); if (i >= 0) resolve(JSON.parse(buf.slice(0, i))); }); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list', params: {} }) + '\n');
    const served = await Promise.race([firstLine, sleep(10000).then(() => { throw new Error('fallback did not serve a response'); })]);
    assert.equal(served.id, 7, 'fallback direct server answered the request');
    assert.equal(served.result.method, 'tools/list');
    assert.equal(fs.existsSync(daemon.daemonPaths(home).runFile), false, 'no daemon run file in opt-out mode');
    child.stdin.end();
});

test('integration: real aos-memb-serve.py + FastMCP fixture through the shim (auth, tools, idle)', async (t) => {
    // Needs a python with mcp/FastMCP + uvicorn (the memb venv). MEMB_TEST_PYTHON wins; otherwise the
    // usual venv locations, then python3. No candidate -> the test skips instead of faking coverage.
    const candidates = [
        process.env.MEMB_TEST_PYTHON,
        path.join(os.homedir(), '.gemini', 'config', 'mcps', 'memb-mcp', '.venv', 'bin', 'python'),
        path.join(os.homedir(), '.agents', 'mcps', 'memb-mcp', '.venv', 'bin', 'python'),
        'python3',
    ].filter(Boolean);
    let py = null;
    for (const c of candidates) {
        if (c.includes('/') && !fs.existsSync(c)) continue;
        const r = spawnSync(c, ['-c', 'import uvicorn\nfrom mcp.server.fastmcp import FastMCP\n'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, timeout: 30000 });
        if (r.status === 0) { py = c; break; }
    }
    if (!py) { t.skip('no python with mcp/FastMCP + uvicorn found (set MEMB_TEST_PYTHON)'); return; }
    if (!py.includes('/')) { const w = spawnSync('which', [py], { encoding: 'utf8' }); if (w.status === 0) py = w.stdout.trim(); }

    const fixtureRunPy = [
        'import sys',
        'sys.dont_write_bytecode = True',
        'try:',
        '    from mcp.server.fastmcp import FastMCP',
        'except ImportError:',
        '    from fastmcp import FastMCP',
        'mcp = FastMCP("aos-test-fixture")',
        '',
        '@mcp.tool()',
        'def add_numbers(a: int, b: int) -> int:',
        '    """Add two numbers."""',
        '    return a + b',
        '',
    ].join('\n');

    // Through the shim: fake venv wrapping the candidate python + fixture run.py in a temp HOME.
    const home = tempHome(t);
    const membDir = path.join(home, 'fake-memb');
    const pyDir = path.join(membDir, '.venv', 'bin');
    fs.mkdirSync(pyDir, { recursive: true });
    // Wrapper script (not a symlink): the venv python must keep its own argv0 so it finds its venv.
    fs.writeFileSync(path.join(pyDir, 'python'), `#!/bin/sh\nexec ${JSON.stringify(py)} "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(membDir, 'run.py'), fixtureRunPy);
    const { child, nextLine } = runShim(t, home, membDir);

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'aos-test', version: '0' } } }) + '\n');
    const init = await nextLine(30000);
    assert.equal(init.id, 1);
    assert.ok(init.result && (init.result.serverInfo || init.result.protocolVersion), 'real FastMCP answered initialize');

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
    const list = await nextLine(30000);
    assert.equal(list.id, 2);
    assert.ok((list.result.tools || []).some((tool) => tool.name === 'add_numbers'), 'fixture tool listed by real FastMCP');

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'add_numbers', arguments: { a: 2, b: 3 } } }) + '\n');
    const call = await nextLine(30000);
    assert.equal(call.id, 3);
    assert.ok(JSON.stringify(call.result).includes('5'), `tools/call result carries 5: ${JSON.stringify(call.result)}`);

    // Bearer auth on the real serve wrapper: no token -> 401, run-file token -> 200 on /healthz.
    const run = daemon.readRunFile(home);
    assert.ok(run && run.port > 0, 'real daemon recorded its run file');
    const probe = (token) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: run.port, path: '/healthz', method: 'GET', headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject); req.end();
    });
    assert.equal(await probe(null), 401, 'unauthenticated probe rejected by the real Guard');
    assert.equal(await probe(run.token), 200, 'authenticated health probe passes');

    child.stdin.end();
    await new Promise((r) => child.on('exit', r));

    // Idle self-stop on the real wrapper: no leases + short idle -> the daemon exits on its own.
    const home2 = tempHome(t);
    const servePy = path.join(ROOT, 'bin', 'aos-memb-serve.py');
    const fixture2 = path.join(home2, 'run.py');
    fs.writeFileSync(fixture2, fixtureRunPy);
    const idleRun = await daemon.ensureDaemon({ home: home2, command: [py, servePy, fixture2], idleMs: 2000, waitMs: 30000 });
    assert.equal(idleRun.started, true);
    const deadline = Date.now() + 15000;
    while (daemon.pidAlive(idleRun.pid) && Date.now() < deadline) await sleep(250);
    assert.equal(daemon.pidAlive(idleRun.pid), false, 'real daemon self-stopped after the idle span with no leases');
});
