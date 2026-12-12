#!/usr/bin/env node
// Thin stdio shim for the one shared memB daemon: each harness keeps its own memb_mcp stdio entry,
// this process only forwards JSON-RPC lines to http://127.0.0.1:<port>/mcp (token from ~/.aos/run/memb.json)
// and exits when stdin closes. Windows and AOS_MEMB_SHARED=0 fall back to the old direct per-session server.
await import('../lib/cli-help-guard.mjs').catch((e) => { if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { fileURLToPath } from 'node:url';
const req = createRequire(import.meta.url);
const lib = (n) => { try { return req(`../lib/${n}`); } catch { return null; } };
const daemonLib = lib('memb-daemon.js'), secretsLib = lib('mcp-secrets.js'), membLlm = lib('memb-llm.js');
const home = os.homedir();
const arg = process.argv[2];
if (arg !== 'memb') { console.error('aos-mcp-shim: usage: aos-mcp-shim memb'); process.exit(2); }
function fallback() { // old direct path through aos-mcp-env (which resolves secrets, --memb-llm and Windows spawn)
    const { py, runPy } = daemonLib ? daemonLib.resolveMembPaths(home) : { py: path.join(home, '.gemini', 'config', 'mcps', 'memb-mcp', '.venv', 'bin', 'python'), runPy: path.join(home, '.gemini', 'config', 'mcps', 'memb-mcp', 'run.py') };
    const launcher = path.join(path.dirname(fileURLToPath(import.meta.url)), 'aos-mcp-env.mjs');
    const child = spawn(process.execPath, [launcher, '--vars', 'GEMINI_API_KEY', '--memb-llm', '--', py, runPy], { stdio: 'inherit', windowsHide: true });
    const kill = () => { try { child.kill('SIGTERM'); } catch { /* gone */ } };
    process.stdin.on('end', kill);
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, kill);
    child.on('error', (e) => { console.error(`aos-mcp-shim: cannot start fallback memB: ${e.code || e.message}`); process.exit(127); });
    child.on('exit', (c, s) => process.exit(s ? 0 : (c ?? 1)));
}
if (!daemonLib || typeof daemonLib.allowDaemonEnv !== 'function' || !daemonLib.membShared({ env: process.env })) { fallback(); await new Promise(() => {}); }
// Daemon env shortcut: keys are captured at first start and kept until idle-stop, so a key change needs a daemon restart.
// Allowlist only (lib/memb-daemon.js): the long-lived shared daemon must not carry the harness env or
// every secrets.env var. resolveMembLlm reads env/secrets/openwiki itself; only its memb-llm output is copied.
const daemonEnv = daemonLib.allowDaemonEnv(process.env);
try {
    if (membLlm) for (const [k, v] of Object.entries(membLlm.resolveMembLlm({ home, env: process.env }))) if (!daemonEnv[k]) daemonEnv[k] = v;
} catch { /* memB keeps its own defaults */ }
let daemon = null, sessionId = null, ready = null;
const ensure = () => (ready ||= daemonLib.ensureDaemon({ home, env: daemonEnv }).then((d) => { daemon = d; return d; }).catch((e) => { ready = null; throw e; }));
const leaseBeat = () => { try { daemonLib.registerClient({ home }); } catch { /* lease is best effort */ } };
leaseBeat();
const beatTimer = setInterval(leaseBeat, 30000); beatTimer.unref();
const dropLease = () => { clearInterval(beatTimer); try { daemonLib.unregisterClient({ home }); } catch { /* gone */ } };
const write = (o) => process.stdout.write(`${typeof o === 'string' ? o : JSON.stringify(o)}\n`);
const errFor = (line, message) => { let id = null; try { id = JSON.parse(line).id ?? null; } catch { /* keep null */ } return { jsonrpc: '2.0', id, error: { code: -32000, message } }; };
// Server-initiated notifications over a GET SSE stream are not forwarded; memB tools are request/response only.
function postOnce(line) {
    return new Promise((resolve, reject) => {
        const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${daemon.token}`, 'Content-Length': Buffer.byteLength(line) };
        if (sessionId) headers['Mcp-Session-Id'] = sessionId;
        const r = http.request({ host: '127.0.0.1', port: daemon.port, path: '/mcp', method: 'POST', headers }, (res) => {
            sessionId = res.headers['mcp-session-id'] || sessionId;
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks).toString('utf8') }));
        });
        r.on('error', reject);
        r.end(line);
    });
}
async function post(line, retry = true) {
    await ensure();
    try { return await postOnce(line); }
    catch (e) {
        // Only ECONNREFUSED proves nothing was sent (refused before connect, so nothing executed).
        // ECONNRESET/EPIPE can strike after the daemon already ran a mutating tools/call: surface the
        // error instead of retrying and duplicating the write.
        if (!retry || e.code !== 'ECONNREFUSED') throw e;
        ready = null; daemon = null; sessionId = null; // daemon died before connect: start a fresh one, retry once
        await ensure();
        return postOnce(line);
    }
}
function emit(resp, line) {
    if (resp.status === 202 || resp.status === 204 || !resp.body) return; // notification accepted
    if (resp.type.includes('text/event-stream')) {
        for (const ev of resp.body.split(/\r?\n\r?\n/)) { const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n'); if (data) write(data); }
        return;
    }
    if (resp.status >= 400) { try { JSON.parse(resp.body); write(resp.body); } catch { write(errFor(line, `memb daemon HTTP ${resp.status}`)); } return; }
    write(resp.body.trim());
}
let chain = ensure().catch((e) => console.error(`aos-mcp-shim: memb daemon unavailable: ${e.message}`));
const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => { if (line.trim()) chain = chain.then(() => post(line)).then((r) => emit(r, line)).catch((e) => write(errFor(line, `memb daemon: ${e.code || e.message}`))); });
rl.on('close', () => { chain.finally(() => { dropLease(); process.exit(0); }); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { dropLease(); process.exit(0); });
