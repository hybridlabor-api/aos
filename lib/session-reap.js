'use strict';
// Session-end cleanup of stdio MCP servers (Claude SessionEnd). Pure over a process table so tests never touch real
// processes. A pid is stopped only when it is (a) a descendant of the session root AND (b) matches a known AOS MCP
// marker below: either a still-resident aos-mcp-env launcher (spawn fallback; it forwards SIGTERM to its server) or,
// since the launcher execve-replaces itself where available, the real server now running under the launcher pid.
// Never a name-pattern kill over the whole machine: the descendant check is what scopes this to this session.
const { execFileSync } = require('child_process');

const SESSION_BIN = /^(claude|codex|agy)(\.exe)?$/i;
const LAUNCHER = /(^|[\\/\s])(aos-mcp-env|aos-mcp-shim)\.mjs(\s|$)/;
// Explicit and small on purpose: an installed config is not readable from a hook, so execve'd servers are matched by
// the shipped entry points only (memb_mcp's run.py / its venv python, and mcps/mcsc/server.js).
const MCP_MARKERS = [
    LAUNCHER,
    /(^|[\s/\\])memb-mcp[\\/]run\.py(\s|$)/,
    /(^|[\s/\\])memb-mcp[\\/]\.venv[\\/]bin[\\/]python(\s|$)/,
    /(^|[\s/\\])mcps[\\/]mcsc[\\/]server\.js(\s|$)/,
];
// The shared memB daemon (aos-memb-serve.py) is detached and outlives sessions by design: its
// command line carries the memb run.py path, so it must never match, shim or not.
const isSessionMcp = (cmd) => !String(cmd).includes('aos-memb-serve') && MCP_MARKERS.some((re) => re.test(String(cmd)));

// ps rows: [{ pid, ppid, cmd }]. Windows has no ps: empty table = nothing is stopped.
function processTable({ platform = process.platform, run = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 3000, windowsHide: true }) } = {}) {
    if (platform === 'win32') return [];
    try {
        return run('ps', ['-Ao', 'pid=,ppid=,command=']).split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
            .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] }));
    } catch { return []; }
}

const byPid = (table) => new Map(table.map((r) => [r.pid, r]));

// Nearest ancestor of startPid that is the harness itself (basename of argv[0]); null when none: then nothing is stopped.
function findSessionRoot(table, startPid) {
    const m = byPid(table);
    const seen = new Set();
    for (let r = m.get(startPid); r && !seen.has(r.pid) && r.pid > 1; r = m.get(r.ppid)) {
        seen.add(r.pid);
        const bin = String(r.cmd).trim().split(/\s+/)[0].split(/[\\/]/).pop();
        if (SESSION_BIN.test(bin)) return r.pid;
    }
    return null;
}

function descendants(table, root) {
    const kids = new Map();
    for (const r of table) kids.set(r.ppid, [...(kids.get(r.ppid) || []), r]);
    const out = [];
    const seen = new Set([root]);
    for (const q = [root]; q.length;) for (const k of kids.get(q.shift()) || []) if (!seen.has(k.pid)) { seen.add(k.pid); out.push(k); q.push(k.pid); }
    return out;
}

// Returns the pids it signalled. selfPid is never touched.
function reapSessionMcps({ table = processTable(), startPid = process.ppid, selfPid = process.pid, kill = (pid) => process.kill(pid, 'SIGTERM') } = {}) {
    const root = findSessionRoot(table, startPid);
    if (!root) return [];
    const stopped = [];
    for (const r of descendants(table, root)) {
        if (r.pid === selfPid || r.pid <= 1 || !isSessionMcp(r.cmd)) continue;
        try { kill(r.pid); stopped.push(r.pid); } catch { /* already gone */ }
    }
    return stopped;
}

module.exports = { processTable, findSessionRoot, descendants, reapSessionMcps, isSessionMcp };
