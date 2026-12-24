#!/usr/bin/env node
// Thin JSON client of the one shared memB daemon (lib/memb-daemon.js). Every command prints one JSON
// object. The bearer token, run file and raw daemon error bodies are never printed. No delete command.
await import('../lib/cli-help-guard.mjs').catch((e) => { if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const req = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = 1;
const STDIN_MAX = 64 * 1024;
const MAX_PROJECTS = 10;
const DEFAULT_TIMEOUT_MS = 30000;
const COLD_START_MS = 40000; // only a spawning call waits this long; status never spawns
const RPC_PROTOCOL = '2025-03-26';
const USAGE = `usage: aos-memb <command> [options]
  status                                        daemon state (never starts the daemon)
  ids                                           memB project ids for the current directory
  list   [--project <id>]... [--limit 50]       list memories
  search [--project <id>]... [--limit 10] --stdin   search memories; query read from stdin
  add    --project <id> [--category <c>] --stdin    store stdin text verbatim (no LLM inference)
Options: --json is accepted (output is always JSON). Env: AOS_MEMB_TIMEOUT_MS (per request, default 30000).
The shared daemon is unavailable on Windows and with AOS_MEMB_SHARED=0.`;
const ALLOWED = { status: [], ids: [], list: ['project', 'limit'], search: ['project', 'limit', 'stdin'], add: ['project', 'category', 'stdin'] };
const VALUE_FLAGS = { '--project': 'project', '--limit': 'limit', '--category': 'category' };

class CliError extends Error {
    constructor(message, exit = 1) { super(message); this.exit = exit; }
}
const usage = (message) => new CliError(message, 2);

function parseArgs(rest, command) {
    const opts = { projects: [] };
    const given = new Set();
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--json') continue;
        if (a === '--stdin') { given.add('stdin'); continue; }
        const eq = a.indexOf('=');
        const name = eq > 0 ? a.slice(0, eq) : a;
        if (!Object.hasOwn(VALUE_FLAGS, name)) throw usage(`unknown option: ${name}`);
        const value = eq > 0 ? a.slice(eq + 1) : rest[++i];
        if (value === undefined || (eq < 0 && value.startsWith('--'))) throw usage(`${name} needs a value`);
        const key = VALUE_FLAGS[name];
        given.add(key);
        if (key === 'project') opts.projects.push(value); else opts[key] = value;
    }
    for (const g of given) if (!ALLOWED[command].includes(g)) throw usage(`${command} does not take ${g === 'stdin' ? '--stdin' : '--' + g}`);
    opts.stdin = given.has('stdin');
    return opts;
}

function intOpt(value, fallback, max) {
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) throw usage(`--limit must be an integer 1-${max}`);
    return n;
}

function projectIds(opts) {
    if (opts.projects.length > MAX_PROJECTS) throw usage(`at most ${MAX_PROJECTS} --project values`);
    for (const p of opts.projects) if (!p.trim() || p.length > 128) throw usage('--project must be 1-128 characters');
    return opts.projects.length ? opts.projects : [undefined];
}

function readStdin(maxBytes = STDIN_MAX, timeoutMs = 10000) {
    if (process.stdin.isTTY) return Promise.reject(usage('pipe the text on stdin'));
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        const timer = setTimeout(() => { process.stdin.destroy(); reject(usage('stdin timed out')); }, timeoutMs);
        process.stdin.on('data', (c) => {
            size += c.length;
            if (size > maxBytes) { clearTimeout(timer); process.stdin.destroy(); reject(usage(`stdin is larger than ${maxBytes} bytes`)); return; }
            chunks.push(c);
        });
        process.stdin.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks).toString('utf8')); });
        process.stdin.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
}

function readVersion(dir) {
    try {
        const v = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
        return typeof v === 'string' ? v : null;
    } catch { return null; }
}

async function status(home, env, daemonLib) {
    const shared = daemonLib.membShared({ env });
    const { py, runPy, dir } = daemonLib.resolveMembPaths(home, { env });
    const st = daemonLib.daemonStatus({ home });
    const running = shared && st.owned && st.run ? await daemonLib.healthCheck(st.run, { timeoutMs: 500 }) : false;
    return { ok: true, api: API, mode: shared ? 'shared' : 'unsupported', installed: fs.existsSync(py) && fs.existsSync(runPy), running, version: readVersion(dir) };
}

// Each harness installer copies memb-inject.mjs into its own hook dir; any one install is enough.
const HOOK_DIRS = (home) => [
    path.join(home, '.claude', 'hooks'),
    path.join(home, '.codex', 'hooks'),
    path.join(home, '.config', 'opencode', 'plugins', 'aos-hooks'),
    path.join(home, '.gemini', 'config', 'hooks'),
    path.join(home, '.gemini', 'antigravity-cli', 'hooks'),
];

async function ids(home) {
    const candidates = [path.join(HERE, '..', '.claude', 'hooks', 'memb-inject.mjs'), ...HOOK_DIRS(home).map((d) => path.join(d, 'memb-inject.mjs'))];
    for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        const hook = await import(pathToFileURL(file).href);
        if (typeof hook.findProjectRoot !== 'function' || typeof hook.resolveProjectIdentifiers !== 'function') continue;
        const start = process.env.CLAUDE_PROJECT_DIR || process.env.CODEX_PROJECT_DIR || process.cwd();
        const root = hook.findProjectRoot(start, home);
        return { ok: true, root, projectIds: [...hook.resolveProjectIdentifiers(root, home)] };
    }
    throw new CliError('memb-inject hook not found: install the AOS hooks');
}

function daemonEnv(home, env, daemonLib) {
    const out = daemonLib.allowDaemonEnv(env);
    try {
        // Same memb-llm keys the stdio shim passes, so a daemon started here can call the LLM like one started there.
        const llm = req('../lib/memb-llm.js').resolveMembLlm({ home, env });
        for (const [k, v] of Object.entries(llm)) if (!out[k]) out[k] = v;
    } catch { /* memB keeps its own defaults */ }
    return out;
}

async function startDaemon(home, env, daemonLib) {
    if (!daemonLib.membShared({ env })) throw new CliError('unsupported: shared memB daemon is not available on Windows or with AOS_MEMB_SHARED=0', 2);
    return daemonLib.ensureDaemon({ home, env: daemonEnv(home, env, daemonLib), waitMs: COLD_START_MS, lockWaitMs: COLD_START_MS });
}

function rpc(run, body, timeoutMs) {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify(body);
        const r = http.request({
            host: '127.0.0.1', port: run.port, path: '/mcp', method: 'POST', agent: false, timeout: timeoutMs,
            headers: { Authorization: `Bearer ${run.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Content-Length': Buffer.byteLength(data) },
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('error', reject);
            res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), text: Buffer.concat(chunks).toString('utf8') }));
        });
        r.on('timeout', () => r.destroy(Object.assign(new Error(`memb daemon timed out after ${timeoutMs}ms`), { code: 'ETIMEDOUT' })));
        r.on('error', (e) => reject(e.code === 'ETIMEDOUT' ? e : new Error(`memb daemon unreachable (${e.code || 'error'})`)));
        r.end(data);
    });
}

function parseReply(resp, id) {
    if (resp.status === 202 || resp.status === 204) return null;
    if (resp.status === 401) throw new Error('memb daemon rejected the token; the run file is stale');
    if (resp.status !== 200) throw new Error(`memb daemon HTTP ${resp.status}`);
    let msg = null;
    try {
        if (resp.type.includes('text/event-stream')) {
            for (const ev of resp.text.split(/\r?\n\r?\n/)) {
                const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
                if (data && JSON.parse(data).id === id) msg = JSON.parse(data);
            }
        } else msg = JSON.parse(resp.text);
    } catch { throw new Error('memb daemon sent an invalid reply'); }
    if (!msg) throw new Error('memb daemon sent no reply');
    if (msg.error) throw new Error(`memb daemon error ${msg.error.code ?? ''}`.trim());
    return msg.result;
}

// FastMCP returns list results as structuredContent.result, or one text block per item when that is absent.
function toolValue(result) {
    const sc = result?.structuredContent;
    if (sc && typeof sc === 'object') return Object.keys(sc).length === 1 && 'result' in sc ? sc.result : sc;
    const texts = (result?.content || []).filter((b) => b.type === 'text').map((b) => b.text);
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return texts.length === 1 ? parse(texts[0]) : texts.map(parse);
}

async function callTool(run, tool, args) {
    const timeoutMs = Number(process.env.AOS_MEMB_TIMEOUT_MS) > 0 ? Number(process.env.AOS_MEMB_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
    parseReply(await rpc(run, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: RPC_PROTOCOL, capabilities: {}, clientInfo: { name: 'aos-memb', version: String(API) } } }, timeoutMs), 1);
    await rpc(run, { jsonrpc: '2.0', method: 'notifications/initialized' }, timeoutMs);
    const result = parseReply(await rpc(run, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: args } }, timeoutMs), 2);
    if (result?.isError) throw new Error(`memB ${tool} failed`);
    return toolValue(result);
}

const toList = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
function toMemory(r, withScore) {
    const md = r.metadata || {};
    const out = {
        id: r.id ?? null,
        text: r.memory ?? r.data ?? r.text ?? '',
        category: (Array.isArray(r.categories) && r.categories[0]) || md.category || null,
        projectId: md.project_id ?? md.project ?? null,
        createdAt: r.created_at ?? r.createdAt ?? null,
    };
    if (withScore) out.score = r.score ?? null;
    return out;
}
function mergeById(items) {
    const seen = new Map();
    for (const it of items) if (it.id !== null && !seen.has(it.id)) seen.set(it.id, it);
    return [...seen.values()];
}

async function list(opts, home, env, daemonLib) {
    const limit = intOpt(opts.limit, 50, 200);
    const run = await startDaemon(home, env, daemonLib);
    const items = [];
    for (const p of projectIds(opts)) {
        items.push(...toList(await callTool(run, 'list_memories', { limit, ...(p ? { project_id: p } : {}) })).map((r) => toMemory(r, false)));
    }
    return { ok: true, memories: mergeById(items).slice(0, limit) };
}

async function search(opts, home, env, daemonLib) {
    if (!opts.stdin) throw usage('search reads the query from stdin: pass --stdin');
    const query = (await readStdin()).trim();
    if (!query) throw usage('search needs a query on stdin');
    const limit = intOpt(opts.limit, 10, 100);
    const run = await startDaemon(home, env, daemonLib);
    const items = [];
    for (const p of projectIds(opts)) {
        items.push(...toList(await callTool(run, 'search_memory', { query, limit, ...(p ? { project_id: p } : {}) })).map((r) => toMemory(r, true)));
    }
    const ranked = mergeById(items).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return { ok: true, memories: ranked.slice(0, limit) };
}

async function add(opts, home, env, daemonLib) {
    if (!opts.stdin) throw usage('add reads the text from stdin: pass --stdin');
    const projects = projectIds(opts);
    if (opts.projects.length !== 1) throw usage('add needs exactly one --project <id>');
    const text = await readStdin();
    if (!text.trim()) throw usage('add needs text on stdin');
    const run = await startDaemon(home, env, daemonLib);
    const reply = await callTool(run, 'add_memory', { text, project_id: projects[0], infer: false, ...(opts.category ? { category: opts.category } : {}) });
    if (typeof reply === 'string' && reply.startsWith('Rejected:')) throw new CliError('memB rejected the text (secret filter)');
    if (typeof reply !== 'string' || !reply.startsWith('Successfully')) throw new CliError('memB add returned an unexpected reply');
    return { ok: true };
}

async function dispatch(argv) {
    const [command, ...rest] = argv;
    if (!Object.hasOwn(ALLOWED, command)) throw usage(`unknown command: ${command}`);
    const opts = parseArgs(rest, command);
    const home = os.homedir();
    const env = process.env;
    const daemonLib = req('../lib/memb-daemon.js');
    if (command === 'status') return status(home, env, daemonLib);
    if (command === 'ids') return ids(home);
    if (command === 'list') return list(opts, home, env, daemonLib);
    if (command === 'search') return search(opts, home, env, daemonLib);
    return add(opts, home, env, daemonLib);
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') { console.log(USAGE); return; }
    if (!argv.length) {
        process.stdout.write(`${JSON.stringify({ ok: false, error: `no command\n${USAGE}` })}\n`);
        process.exitCode = 2;
        return;
    }
    let result;
    try {
        result = await dispatch(argv);
    } catch (e) {
        result = { ok: false, error: e?.message || String(e) };
        process.exitCode = e instanceof CliError ? e.exit : 1;
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
}

await main();
