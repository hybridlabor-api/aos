'use strict';
// Skill use per harness, read from the session logs the harnesses already write (no hooks, no daemon).
// ~/.aos/skill-usage.json caches per file, so a run only reads new or changed logs. It holds paths,
// session ids, skill names and dates, never message text.
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');

const HARNESSES = ['claude', 'codex', 'opencode', 'agy'];
const VERSION = 1;
const cacheFile = (home) => path.join(home, '.aos', 'skill-usage.json');
const skillName = (raw) => {
    const n = String(raw || '').replace(/^\//, '').split(':').pop();
    return /^[A-Za-z0-9_-]{1,80}$/.test(n) ? n : null;
};

// Chunked: single transcripts reach tens of MB.
function eachLine(file, fn) {
    const fd = fs.openSync(file, 'r');
    try {
        const buf = Buffer.alloc(1 << 20);
        const dec = new StringDecoder('utf8');
        let pieces = [];
        for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) {
            const parts = dec.write(buf.subarray(0, n)).split('\n');
            if (parts.length === 1) { pieces.push(parts[0]); continue; }
            parts[0] = pieces.join('') + parts[0];
            pieces = [parts.pop()];
            for (const p of parts) fn(p);
        }
        fn(pieces.join('') + dec.end());
    } finally { fs.closeSync(fd); }
}

// SKILL.md reads are how Codex and agy load a skill.
const readSkills = (text) => [...String(text || '').matchAll(/skills\/([A-Za-z0-9_-]+)\/SKILL\.md/g)].map((m) => m[1]);

const PARSERS = {
    claude: {
        wants: (l) => l.includes('"Skill"') || l.includes('command-name'),
        uses(j) {
            const c = j.message && j.message.content;
            const out = [];
            const commands = (text) => { if (j.type !== 'assistant') for (const m of text.matchAll(/<command-name>\/?([^<\s]+)<\/command-name>/g)) out.push(m[1]); };
            if (typeof c === 'string') commands(c);
            else if (Array.isArray(c)) {
                for (const part of c) {
                    if (part && part.type === 'tool_use' && part.name === 'Skill' && part.input) out.push(part.input.skill);
                    else if (part && part.type === 'text' && typeof part.text === 'string') commands(part.text);
                }
            }
            return out;
        },
    },
    codex: {
        wants: (l) => l.includes('SKILL.md') && l.includes('custom_tool_call'),
        uses: (j) => (j.payload && j.payload.type === 'custom_tool_call' && j.payload.name === 'exec' ? readSkills(j.payload.input) : []),
    },
    agy: {
        wants: (l) => l.includes('SKILL.md') && l.includes('tool_calls'),
        uses: (j) => (j.tool_calls || []).filter((t) => t && t.name === 'read_file' && t.args).flatMap((t) => readSkills(t.args.Path)),
    },
};

function walk(dir, out = []) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs, out);
        else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(abs);
    }
    return out;
}

// Every log file with its harness and session key (subagent transcripts belong to their parent session).
function logFiles(home) {
    const out = [];
    const claude = path.join(home, '.claude', 'projects');
    for (const file of walk(claude)) {
        const [project, session = ''] = path.relative(claude, file).split(path.sep);
        out.push({ harness: 'claude', file, session: `${project}/${session.replace(/\.jsonl$/, '')}` });
    }
    for (const file of walk(path.join(home, '.codex', 'sessions'))) out.push({ harness: 'codex', file, session: file });
    for (const app of ['antigravity', 'antigravity-cli', 'antigravity-ide']) {
        const brain = path.join(home, '.gemini', app, 'brain');
        let ids = [];
        try { ids = fs.readdirSync(brain); } catch { continue; }
        for (const id of ids) {
            const file = path.join(brain, id, '.system_generated', 'logs', 'transcript.jsonl');
            if (fs.existsSync(file)) out.push({ harness: 'agy', file, session: id });
        }
    }
    return out;
}

// [skill, latest use in ms] per skill of one log file.
function parseFile(harness, file, mtime) {
    const { wants, uses } = PARSERS[harness];
    const last = new Map();
    eachLine(file, (line) => {
        if (!wants(line)) return;
        let j, found;
        try { j = JSON.parse(line); found = uses(j); } catch { return; }
        const t = Date.parse(j.timestamp || j.created_at) || mtime;
        for (const raw of found) {
            const n = skillName(raw);
            if (n && !(last.get(n) >= t)) last.set(n, t);
        }
    });
    return [...last];
}

const stamp = (file) => { try { const s = fs.statSync(file); return `${s.size}:${s.mtimeMs}`; } catch { return ''; } };

// OpenCode: tool parts named `skill` in its sqlite db. The db reaches GBs, so only rows newer than the
// last run are read. node:sqlite needs Node 22.13+; without it OpenCode is left out.
// OpenCode 2 is deliberately not counted yet: the inspected 2.6.7 plugin types define message
// content only as parts imported from @opencode/ai (dist/message.d.ts:8-10 in @opencode/plugin), and
// tool hooks (tool/input, dist/effect/tool.d.ts:21-30) are not the stored block shape. So only the 1.x
// `part` table is read; a 2.x-only db keeps the cached counts instead of throwing or losing them.
function scanOpencode(home, prev, cutoff) {
    const file = path.join(home, '.local', 'share', 'opencode', 'opencode.db');
    if (!fs.existsSync(file)) return null;
    const key = `${stamp(file)}|${stamp(`${file}-wal`)}`;
    if (prev && prev.key === key) return prev;
    let db;
    try {
        const { DatabaseSync } = require('node:sqlite');
        db = new DatabaseSync(file, { readOnly: true });
        if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'part'`).get()) return prev || null;
        const { lo, hi } = db.prepare('SELECT min(rowid) AS lo, max(rowid) AS hi FROM part').get();
        let from = prev && prev.lastRow <= hi ? prev.lastRow : null;
        const uses = new Map(from === null ? [] : prev.uses.map((u) => [`${u[0]} ${u[1]}`, u]));
        if (from === null) {
            // rowids follow insert time: binary search the window start instead of reading years of parts.
            const at = db.prepare('SELECT time_created AS t FROM part WHERE rowid >= ? ORDER BY rowid LIMIT 1');
            let a = lo || 0, b = (hi || 0) + 1;
            while (a < b) { const mid = Math.floor((a + b) / 2); const row = at.get(mid); if (row && row.t < cutoff) a = mid + 1; else b = mid; }
            from = a - 1;
        } else from -= 2000; // a running tool call is updated in place after its row was first seen
        const q = db.prepare(`SELECT session_id AS s, time_created AS t, data FROM part WHERE rowid > ? AND instr(data, '"tool":"skill"') > 0`);
        for (const row of q.iterate(from)) {
            let d; try { d = JSON.parse(row.data); } catch { continue; }
            const n = d.type === 'tool' && d.tool === 'skill' && d.state && d.state.status !== 'error' && d.state.input && skillName(d.state.input.name);
            const k = `${row.s} ${n}`;
            if (n && !(uses.get(k) && uses.get(k)[2] >= row.t)) uses.set(k, [row.s, n, row.t]);
        }
        return { key, lastRow: hi || 0, uses: [...uses.values()].filter((u) => u[2] >= cutoff) };
    } catch { return prev || null; } finally { if (db) db.close(); }
}

function loadCache(home) {
    try {
        const c = JSON.parse(fs.readFileSync(cacheFile(home), 'utf8'));
        const ok = c.version === VERSION && c.files && Object.values(c.files).every((f) => Array.isArray(f.uses) && f.uses.every(Array.isArray))
            && (!c.opencode || (Array.isArray(c.opencode.uses) && c.opencode.uses.every(Array.isArray)));
        if (ok) return c;
    } catch { /* missing or corrupt: rebuild */ }
    return { version: VERSION, files: {} };
}

// One row per harness, session and skill used within the window.
function usageRows(home, { days = 30, now = Date.now(), write = true } = {}) {
    const cutoff = now - days * 86400000;
    const old = loadCache(home);
    const next = { version: VERSION, files: {} };
    const rows = new Map();
    const add = (harness, session, skill, t) => { if (t >= cutoff) rows.set(`${harness} ${session} ${skill}`, { harness, session, skill }); };
    for (const { harness, file, session } of logFiles(home)) {
        try {
            const st = fs.statSync(file);
            if (st.mtimeMs < cutoff) continue;
            let e = old.files[file];
            if (!e || e.size !== st.size || e.mtime !== st.mtimeMs) e = { size: st.size, mtime: st.mtimeMs, uses: parseFile(harness, file, st.mtimeMs) };
            next.files[file] = e;
            for (const [skill, t] of e.uses) add(harness, session, skill, t);
        } catch { /* unreadable log: skip */ }
    }
    const oc = scanOpencode(home, old.opencode, cutoff);
    if (oc) {
        next.opencode = oc;
        for (const [session, skill, t] of oc.uses) add('opencode', session, skill, t);
    }
    const body = JSON.stringify(next);
    if (write && body !== JSON.stringify(old)) {
        try {
            fs.mkdirSync(path.dirname(cacheFile(home)), { recursive: true });
            const tmp = `${cacheFile(home)}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, body, { mode: 0o600 });
            fs.renameSync(tmp, cacheFile(home));
        } catch { /* cache is optional */ }
    }
    return [...rows.values()];
}

// Table of shipped skills: sessions that used each one, total and per harness.
function usageTable(home, known, opts = {}) {
    const days = opts.days || 30;
    const per = new Map();
    for (const r of usageRows(home, opts)) {
        if (!known.has(r.skill)) continue;
        const c = per.get(r.skill) || Object.fromEntries(HARNESSES.map((h) => [h, 0]));
        c[r.harness]++;
        per.set(r.skill, c);
    }
    if (!per.size) return `No skill use found in the last ${days} days.`;
    const total = (c) => HARNESSES.reduce((s, h) => s + c[h], 0);
    const sorted = [...per].sort((a, b) => total(b[1]) - total(a[1]) || a[0].localeCompare(b[0]));
    const w = Math.max(5, ...sorted.map(([n]) => n.length));
    const line = (name, cells) => `${name.padEnd(w)}${cells.map((c) => String(c).padStart(10)).join('')}`;
    return [
        `Sessions that used a skill, last ${days} days:`,
        line('skill', ['total', ...HARNESSES]),
        ...sorted.map(([n, c]) => line(n, [total(c), ...HARNESSES.map((h) => c[h])])),
    ].join('\n');
}

module.exports = { HARNESSES, usageRows, usageTable };
