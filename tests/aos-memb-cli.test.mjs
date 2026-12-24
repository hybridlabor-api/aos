// aos-memb thin client: runs the CLI against a fake shared daemon in a temporary HOME. The fake is a
// child process whose file name carries the serve marker, so lib/memb-daemon.js treats it as owned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'aos-memb.mjs');
const HOOK = path.join(ROOT, '.claude', 'hooks', 'memb-inject.mjs');

const FAKE_DAEMON = `
const http = require('node:http');
const fs = require('node:fs');
const token = process.env.FAKE_TOKEN;
const mode = process.env.FAKE_MODE || 'ok';
const send = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
const tool = (name, a) => {
  if (name === 'search_memory') return [{ id: 'm1', memory: 'use pnpm', score: 0.9, metadata: { project_id: a.project_id || 'shop' }, categories: ['tooling_setup'], created_at: '2026-12-01T00:00:00Z' }];
  if (name === 'list_memories') return [{ id: 'm2', memory: 'ship on friday?', metadata: { project_id: a.project_id || 'shop' }, categories: ['architecture_decisions'], created_at: '2026-12-02T00:00:00Z' }];
  if (name === 'add_memory') return a.text.includes('SECRET') ? 'Rejected: secret-like text' : "Successfully added memory to category 'task_learnings'";
  return 'unknown tool';
};
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.headers.authorization !== 'Bearer ' + token) return send(res, 401, { ok: false, error: 'unauthorized' });
    if (req.method === 'GET' && req.url === '/healthz') return send(res, 200, { ok: true });
    if (req.url !== '/mcp') return send(res, 404);
    if (mode === 'hang') return;
    const msg = JSON.parse(body || '{}');
    if (msg.method === 'notifications/initialized') return send(res, 202);
    if (msg.method === 'initialize') return send(res, 200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '0' } } });
    if (msg.method === 'tools/call') {
      const { name, arguments: a } = msg.params;
      fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ name, args: a }) + '\\n');
      const value = tool(name, a);
      const content = Array.isArray(value) ? value.map((v) => ({ type: 'text', text: JSON.stringify(v) })) : [{ type: 'text', text: value }];
      const result = mode === 'content-only' ? { content, isError: false } : { content, isError: false, structuredContent: { result: value } };
      return send(res, 200, { jsonrpc: '2.0', id: msg.id, result });
    }
    send(res, 400);
  });
});
srv.listen(0, '127.0.0.1', () => process.stdout.write(JSON.stringify({ port: srv.address().port }) + '\\n'));
setInterval(() => {}, 1 << 30);
`;

const tmpDirs = [];
const mkTmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aos-memb-test-'))); tmpDirs.push(d); return d; };
const children = [];
test.after(() => {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function runCli(args, { home, env = {}, cwd, input = '', bin = BIN } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [bin, ...args], { cwd: cwd || home, env: { PATH: process.env.PATH, HOME: home, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
        let json = null;
        try { json = JSON.parse(out); } catch { /* help text or invalid output: asserted by the test */ }
        resolve({ code, out, err, json, ms: Date.now() - started });
    });
    child.stdin.end(input);
  });
}

function installMemb(home, version = '2.4.1') {
    const dir = path.join(home, '.gemini', 'config', 'mcps', 'memb-mcp');
    fs.mkdirSync(path.join(dir, '.venv', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.venv', 'bin', 'python'), '', { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'run.py'), '');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }));
}

async function startFake(home, { mode = 'ok' } = {}) {
    const token = crypto.randomBytes(24).toString('hex');
    const scriptDir = mkTmp();
    const script = path.join(scriptDir, 'aos-memb-serve.py'); // name carries the serve marker the ownership check looks for
    fs.writeFileSync(script, FAKE_DAEMON);
    const log = path.join(scriptDir, 'calls.log');
    const child = spawn(process.execPath, [script], { env: { PATH: process.env.PATH, FAKE_TOKEN: token, FAKE_MODE: mode, FAKE_LOG: log }, stdio: ['ignore', 'pipe', 'ignore'] });
    children.push(child);
    const port = await new Promise((resolve, reject) => {
        let buf = '';
        child.stdout.on('data', (d) => { buf += d; if (buf.includes('\n')) resolve(JSON.parse(buf).port); });
        child.on('error', reject);
    });
    const runDir = path.join(home, '.aos', 'run');
    fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(runDir, 'memb.json'), JSON.stringify({ pid: child.pid, port, token, startedAt: new Date().toISOString(), command: script }), { mode: 0o600 });
    const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    return { token, calls, pid: child.pid };
}

const runFile = (home) => path.join(home, '.aos', 'run', 'memb.json');
const newHome = () => { const home = mkTmp(); fs.mkdirSync(path.join(home, '.aos'), { recursive: true }); return home; };

test('help prints usage and exits 0', async () => {
    const r = await runCli(['--help'], { home: newHome() });
    assert.equal(r.code, 0);
    assert.match(r.out, /aos-memb/);
});

test('delete is not a command: refused as usage error, daemon never contacted', async () => {
    const home = newHome();
    installMemb(home);
    const r = await runCli(['delete', 'm1'], { home });
    assert.equal(r.code, 2);
    assert.equal(r.json.ok, false);
    assert.equal(fs.existsSync(runFile(home)), false);
});

test('status never starts the daemon and reports the installed version', async () => {
    const home = newHome();
    installMemb(home, '2.4.1');
    const r = await runCli(['status', '--json'], { home });
    assert.equal(r.code, 0);
    assert.deepEqual(r.json, { ok: true, api: 1, mode: 'shared', installed: true, running: false, version: '2.4.1' });
    assert.equal(fs.existsSync(runFile(home)), false);
});

test('status reports installed=false when memB is absent', async () => {
    const home = newHome();
    const r = await runCli(['status'], { home });
    assert.equal(r.code, 0);
    assert.equal(r.json.installed, false);
    assert.equal(r.json.version, null);
});

test('status reports running=true for a live owned daemon that answers /healthz', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const r = await runCli(['status'], { home });
    assert.equal(r.json.running, true);
    assert.equal(r.out.includes(fake.token), false);
});

test('ids returns the same project ids as the memb-inject hook', async () => {
    const home = newHome();
    const project = path.join(home, 'dev', 'shop');
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: '@acme/shop-service' }));
    const r = await runCli(['ids'], { home, cwd: project });
    assert.equal(r.code, 0);
    const hook = await import(pathToFileURL(HOOK).href);
    const root = hook.findProjectRoot(project, home);
    assert.equal(r.json.root, root);
    assert.deepEqual(r.json.projectIds, [...hook.resolveProjectIdentifiers(root, home)]);
    assert.ok(r.json.projectIds.includes('shop-service'));
});

test('ids finds the memb-inject hook when only the Codex hook dir is installed', async () => {
    const home = newHome();
    // Installed layout: bin and lib under ~/.agents, so the repo's own .claude/hooks cannot be the source.
    const agents = path.join(home, '.agents');
    fs.mkdirSync(path.join(agents, 'bin'), { recursive: true });
    fs.copyFileSync(BIN, path.join(agents, 'bin', 'aos-memb.mjs'));
    fs.cpSync(path.join(ROOT, 'lib'), path.join(agents, 'lib'), { recursive: true });
    const hookDir = path.join(home, '.codex', 'hooks');
    fs.mkdirSync(hookDir, { recursive: true });
    fs.copyFileSync(HOOK, path.join(hookDir, 'memb-inject.mjs'));
    const project = path.join(home, 'dev', 'shop');
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: '@acme/shop-service' }));
    const r = await runCli(['ids'], { home, cwd: project, bin: path.join(agents, 'bin', 'aos-memb.mjs') });
    assert.equal(r.code, 0, r.err);
    const hook = await import(pathToFileURL(path.join(hookDir, 'memb-inject.mjs')).href);
    const root = hook.findProjectRoot(project, home);
    assert.equal(r.json.root, root);
    assert.deepEqual(r.json.projectIds, [...hook.resolveProjectIdentifiers(root, home)]);
    assert.ok(r.json.projectIds.includes('shop-service'));
});

test('list sends the bearer token, maps memories and never prints the token', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const r = await runCli(['list', '--project', 'shop', '--limit', '5'], { home });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, { ok: true, memories: [{ id: 'm2', text: 'ship on friday?', category: 'architecture_decisions', projectId: 'shop', createdAt: '2026-12-02T00:00:00Z' }] });
    assert.deepEqual(fake.calls(), [{ name: 'list_memories', args: { limit: 5, project_id: 'shop' } }]);
    assert.equal(r.out.includes(fake.token) || r.err.includes(fake.token), false);
});

test('list maps a single memory returned as one content block to a one-item array', async () => {
    const home = newHome();
    installMemb(home);
    await startFake(home, { mode: 'content-only' });
    const r = await runCli(['list', '--project', 'shop'], { home });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.memories.length, 1);
    assert.equal(r.json.memories[0].id, 'm2');
});

test('search reads the query from stdin, merges projects and ranks by score', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const r = await runCli(['search', '--stdin', '--project', 'shop', '--project', 'other', '--limit', '3'], { home, input: '  pnpm version \n' });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(fake.calls(), [
        { name: 'search_memory', args: { query: 'pnpm version', limit: 3, project_id: 'shop' } },
        { name: 'search_memory', args: { query: 'pnpm version', limit: 3, project_id: 'other' } },
    ]);
    assert.equal(r.json.memories.length, 1, 'same memory from two projects is returned once');
    assert.equal(r.json.memories[0].score, 0.9);
});

test('add stores stdin text verbatim with inference off', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const text = 'Use `pnpm` 9\n';
    const r = await runCli(['add', '--project', 'shop', '--category', 'bug_fixes', '--stdin'], { home, input: text });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, { ok: true });
    assert.deepEqual(fake.calls(), [{ name: 'add_memory', args: { text, project_id: 'shop', infer: false, category: 'bug_fixes' } }]);
});

test('add reports a secret-filter rejection without echoing the text', async () => {
    const home = newHome();
    installMemb(home);
    await startFake(home);
    const r = await runCli(['add', '--project', 'shop', '--stdin'], { home, input: 'SECRET value 123' });
    assert.equal(r.code, 1);
    assert.equal(r.json.ok, false);
    assert.equal(r.out.includes('SECRET'), false);
});

test('a hung daemon fails with a bounded timeout error', async () => {
    const home = newHome();
    installMemb(home);
    await startFake(home, { mode: 'hang' });
    const r = await runCli(['list', '--project', 'shop'], { home, env: { AOS_MEMB_TIMEOUT_MS: '300' } });
    assert.equal(r.code, 1);
    assert.equal(r.json.ok, false);
    assert.match(r.json.error, /timed out/);
    assert.ok(r.ms < 10000, `took ${r.ms} ms`);
});

test('AOS_MEMB_SHARED=0 is unsupported and never contacts the daemon', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const env = { AOS_MEMB_SHARED: '0' };
    const st = await runCli(['status'], { home, env });
    assert.equal(st.json.mode, 'unsupported');
    const r = await runCli(['list', '--project', 'shop'], { home, env });
    assert.equal(r.code, 2);
    assert.match(r.json.error, /^unsupported:/);
    assert.deepEqual(fake.calls(), []);
});

test('cold start without memB installed fails fast and starts nothing', async () => {
    const home = newHome();
    const r = await runCli(['list', '--project', 'shop'], { home });
    assert.equal(r.code, 1);
    assert.match(r.json.error, /memb daemon not found/);
    assert.equal(fs.existsSync(runFile(home)), false);
});

test('stdin above 64 KiB is refused before any daemon call', async () => {
    const home = newHome();
    installMemb(home);
    const fake = await startFake(home);
    const r = await runCli(['add', '--project', 'shop', '--stdin'], { home, input: 'a'.repeat(70 * 1024) });
    assert.equal(r.code, 2);
    assert.match(r.json.error, /larger than/);
    assert.deepEqual(fake.calls(), []);
});

test('usage errors exit 2: missing --stdin, flag for the wrong command, add without one project', async () => {
    const home = newHome();
    const noStdin = await runCli(['search', '--project', 'shop'], { home, input: 'x' });
    assert.equal(noStdin.code, 2);
    const wrongFlag = await runCli(['list', '--stdin'], { home });
    assert.equal(wrongFlag.code, 2);
    assert.match(wrongFlag.json.error, /does not take --stdin/);
    const noProject = await runCli(['add', '--stdin'], { home, input: 'x' });
    assert.equal(noProject.code, 2);
    assert.match(noProject.json.error, /exactly one --project/);
});
