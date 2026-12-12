'use strict';
// aos-mcp-env execve path: on POSIX Node with process.execve the launcher image is replaced by the server
// (same pid, server's ppid is this test process); with AOS_MCP_NO_EXECVE=1 the spawn fallback keeps a distinct
// child pid whose ppid is the launcher. Both run in a temp HOME and are killed by the test (our own spawns only).
const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LAUNCHER = path.join(__dirname, '..', 'bin', 'aos-mcp-env.mjs');
const FAKE_SERVER = 'console.log(JSON.stringify({ pid: process.pid, ppid: process.ppid })); setInterval(() => {}, 1000);';
const hasExecve = process.platform !== 'win32' && typeof process.execve === 'function';
// The fake HOME holds no files (no --vars, no --memb-llm), so a plain rmdir is the whole cleanup.
const dropHome = (home) => { try { fs.rmdirSync(home); } catch { /* a leftover empty temp dir is harmless */ } };

// Spawns the launcher on a fake `node -e` server that prints {pid, ppid} and idles. Resolves with the parsed
// first stdout line plus the live stderr text; rejects if no line arrives in time.
function runFakeServer(extraEnv) {
    return new Promise((resolve, reject) => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bdb-mcp-env-'));
        const child = spawn(process.execPath, [LAUNCHER, '--', 'node', '-e', FAKE_SERVER], {
            env: {
                ...process.env,
                HOME: home,
                USERPROFILE: home,
                PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ''}`,
                ...extraEnv,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        let buf = '';
        const timer = setTimeout(() => { cleanup(); reject(new Error(`no server line within 10s; stderr: ${stderr}`)); }, 10000);
        const cleanup = () => {
            clearTimeout(timer);
            try { child.kill('SIGKILL'); } catch { /* already gone */ }
            dropHome(home);
        };
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('error', (e) => { cleanup(); reject(e); });
        child.stdout.on('data', (d) => {
            buf += d;
            const nl = buf.indexOf('\n');
            if (nl < 0) return;
            clearTimeout(timer);
            let info;
            try { info = JSON.parse(buf.slice(0, nl)); } catch (e) { cleanup(); reject(e); return; }
            resolve({ child, info, stderr: () => stderr, cleanup: () => { try { child.kill('SIGTERM'); } catch { /* already gone */ } dropHome(home); } });
        });
    });
}

test('execve replaces the launcher image: server pid is the launcher pid', { skip: hasExecve ? false : 'process.execve unavailable (needs POSIX Node 22.15+/23.11+)' }, async () => {
    const { child, info, stderr, cleanup } = await runFakeServer({});
    try {
        assert.equal(info.pid, child.pid);
        assert.equal(info.ppid, process.pid);
        await new Promise((r) => setTimeout(r, 150));
        assert.ok(!stderr().includes('ExperimentalWarning'), `stderr must stay clean, got: ${stderr()}`);
        assert.ok(!stderr().includes('process.execve'), `stderr must stay clean, got: ${stderr()}`);
    } finally {
        cleanup();
        await new Promise((r) => child.on('exit', r));
    }
});

test('AOS_MCP_NO_EXECVE=1 keeps the spawn fallback: distinct child pid under the launcher', async () => {
    const { child, info, stderr, cleanup } = await runFakeServer({ AOS_MCP_NO_EXECVE: '1' });
    try {
        assert.notEqual(info.pid, child.pid);
        assert.equal(info.ppid, child.pid);
        await new Promise((r) => setTimeout(r, 150));
        assert.ok(!stderr().includes('ExperimentalWarning'), `stderr must stay clean, got: ${stderr()}`);
    } finally {
        cleanup();
        await new Promise((r) => child.on('exit', r));
    }
});

test('an unresolvable command reaches the spawn error path (127), never an execve abort', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bdb-mcp-env-'));
    try {
        const child = spawn(process.execPath, [LAUNCHER, '--', 'bdb-definitely-not-a-real-command-551'], {
            env: { ...process.env, HOME: home, USERPROFILE: home },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        child.stderr.on('data', (d) => { stderr += d; });
        const code = await new Promise((r) => child.on('exit', r));
        assert.equal(code, 127);
        assert.match(stderr, /cannot start bdb-definitely-not-a-real-command-551/);
        assert.ok(!stderr.includes('process.execve failed'), `stderr must not dump an execve abort, got: ${stderr}`);
    } finally {
        dropHome(home);
    }
});
