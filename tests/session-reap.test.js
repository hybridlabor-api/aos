const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawn } = require('child_process');
const { findSessionRoot, descendants, reapSessionMcps, processTable } = require('../lib/session-reap');

// Fake process table: two Claude sessions, each with launchers; one foreign launcher outside any session.
const T = [
    { pid: 100, ppid: 1, cmd: '/usr/local/bin/claude' },
    { pid: 101, ppid: 100, cmd: 'sh -c node hook.mjs' },
    { pid: 102, ppid: 101, cmd: 'node /h/.claude/hooks/session-reap.mjs' },
    { pid: 110, ppid: 100, cmd: 'node /h/.agents/bin/aos-mcp-env.mjs --vars A -- npx -y srv' },
    { pid: 111, ppid: 110, cmd: 'npx -y srv' },
    { pid: 112, ppid: 100, cmd: 'node /x/other-server.js' },
    { pid: 200, ppid: 1, cmd: '/usr/local/bin/claude' },
    { pid: 210, ppid: 200, cmd: 'node /h/.agents/bin/aos-mcp-env.mjs --vars A -- npx -y srv' },
    { pid: 300, ppid: 1, cmd: 'node /h/.agents/bin/aos-mcp-env.mjs -- npx -y orphan' },
];

test('session root is the nearest harness ancestor', () => {
    assert.equal(findSessionRoot(T, 102), 100);
    assert.equal(findSessionRoot(T, 300), null);
});

test('descendants walks the tree and survives a cycle', () => {
    assert.deepEqual(descendants(T, 110).map((r) => r.pid), [111]);
    const cyc = [{ pid: 5, ppid: 6, cmd: 'a' }, { pid: 6, ppid: 5, cmd: 'b' }];
    assert.deepEqual(descendants(cyc, 5).map((r) => r.pid), [6]);
});

test('reap signals only launchers of this session, never other sessions, orphans or plain servers', () => {
    const killed = [];
    const r = reapSessionMcps({ table: T, startPid: 102, selfPid: 102, kill: (p) => killed.push(p) });
    assert.deepEqual(r, [110]);
    assert.deepEqual(killed, [110]);
});

test('no harness ancestor: nothing is signalled', () => {
    const killed = [];
    assert.deepEqual(reapSessionMcps({ table: T, startPid: 300, kill: (p) => killed.push(p) }), []);
    assert.deepEqual(killed, []);
});

test('processTable parses ps rows and is empty on win32 or error', () => {
    assert.deepEqual(processTable({ run: () => '  12   1 /bin/x --a\n' }), [{ pid: 12, ppid: 1, cmd: '/bin/x --a' }]);
    assert.deepEqual(processTable({ platform: 'win32' }), []);
    assert.deepEqual(processTable({ run: () => { throw new Error('x'); } }), []);
});

test('aos-mcp-env exits when its parent is gone (parent exits on its own, nothing is killed by the test)', async () => {
    const launcher = path.join(__dirname, '..', 'bin', 'aos-mcp-env.mjs');
    // Parent starts the launcher with a long-running child, prints the launcher pid, then exits by itself.
    const parentSrc = `const {spawn}=require('child_process');
        const l=spawn(process.execPath,[${JSON.stringify(launcher)},'--','node','-e','setInterval(()=>{},1000)'],{stdio:'ignore',detached:true,env:{...process.env,AOS_MCP_PARENT_POLL_MS:'200'}});
        l.unref(); console.log(l.pid); setTimeout(()=>process.exit(0),3000);`;
    const parent = spawn(process.execPath, ['-e', parentSrc], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    parent.stdout.on('data', (d) => { out += d; });
    await new Promise((r) => parent.on('exit', r));
    const pid = Number(out.trim());
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const end = Date.now() + 10000;
    while (alive() && Date.now() < end) await new Promise((r) => setTimeout(r, 200));
    const stillAlive = alive();
    if (stillAlive) process.kill(pid, 'SIGKILL'); // our own spawn, failure path only
    assert.equal(stillAlive, false);
});
