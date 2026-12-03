'use strict';
// Memory import (nightly memB ingest of project docs and wikis), configured per machine in ~/.aos/v5-settings.json:
//   memoryIngest: { paths: [absolute dirs], time: "HH:MM" }
// Nothing ships with a value: no paths = nothing is ingested, no time = no schedule. Projects found under a path are
// directories with .openwiki or AGENTS.md (worktrees "-wt-" skipped), looked for up to two levels below it. A folder
// whose AGENTS.md is workspace-wide (no .git, child projects inside) is not one project: its children are listed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readSettings, writeSettings, isTestSandbox } = require('./v5/profile');
const nightly = require('./memb-nightly');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const validTime = (t) => typeof t === 'string' && TIME_RE.test(t);
const expand = (p, home) => (p === '~' ? home : String(p).startsWith('~/') ? path.join(home, p.slice(2)) : p);

function read(home) {
    const raw = readSettings(home).memoryIngest;
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const paths = [...new Set((Array.isArray(o.paths) ? o.paths : []).filter((p) => typeof p === 'string' && path.isAbsolute(p)))];
    return { paths, time: validTime(o.time) ? o.time : null, off: raw === 'off' || o.enabled === false };
}

function save(home, cfg) {
    const st = readSettings(home);
    const next = { paths: cfg.paths };
    if (cfg.time) next.time = cfg.time;
    writeSettings(home, { ...st, memoryIngest: next });
}

function addPath(home, dir) {
    const abs = path.resolve(expand(dir, home));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`not a directory: ${abs}`);
    const cfg = read(home);
    if (cfg.paths.includes(abs)) return { cfg, changed: false, path: abs };
    cfg.paths.push(abs);
    save(home, cfg);
    return { cfg, changed: true, path: abs };
}

function removePath(home, dir) {
    const abs = path.resolve(expand(dir, home));
    const cfg = read(home);
    if (!cfg.paths.includes(abs)) return { cfg, changed: false, path: abs };
    cfg.paths = cfg.paths.filter((p) => p !== abs);
    save(home, cfg);
    return { cfg, changed: true, path: abs };
}

function setTime(home, time) {
    if (time !== null && !validTime(time)) throw new Error(`time must be HH:MM (24h), got "${time}"`);
    const cfg = read(home);
    cfg.time = time;
    save(home, cfg);
    return cfg;
}

const isProject = (d) => fs.existsSync(path.join(d, '.openwiki')) || fs.existsSync(path.join(d, 'AGENTS.md'));
const isRepo = (d) => fs.existsSync(path.join(d, '.git'));
const childDirs = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return []; }
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && !e.name.includes('-wt-')).map((e) => path.join(d, e.name));
};
// A folder with its own AGENTS.md but no .git can be a workspace that holds projects (a workspace-wide rules file):
// it is one when a configured path itself has child projects, or when deeper down a child is a git repo project.
const isWorkspace = (d, depth) => !isRepo(d) && childDirs(d).some((c) => isProject(c) && (depth === 0 || isRepo(c)));
function findProjects(paths, { maxDepth = 2 } = {}) {
    const found = new Set();
    const walk = (d, depth) => {
        if (isProject(d) && !(depth < maxDepth && isWorkspace(d, depth))) { found.add(d); return; }
        if (depth >= maxDepth) return;
        for (const c of childDirs(d)) walk(c, depth + 1);
    };
    for (const p of paths) walk(p, 0);
    return [...found].sort();
}

// Rewrites the scheduled job to match the settings: with a time it is (re)installed, without one it is removed.
// A failing command throws an Error that carries only its own stderr text (never the command line, which holds the home path).
const defaultRun = (home) => (isTestSandbox(home) ? null : async (cmd, args) => {
    try {
        require('child_process').execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 30000 });
    } catch (e) {
        const text = String((e && e.stderr) || (e && e.stdout) || '').trim().split(/\r?\n/).filter(Boolean).slice(0, 3).join(' ');
        throw new Error(text || (e && e.code === 'ETIMEDOUT' ? `${cmd} timed out` : `${cmd} failed (exit ${e && e.status})`));
    }
    return { ok: true };
});

async function applyJob(home, { run = defaultRun(home), platform = process.platform, node = process.execPath } = {}) {
    const cfg = read(home);
    if (!cfg.time || cfg.off) { await nightly.remove({ home, platform, run }); return { scheduled: false }; }
    const [hour, minute] = cfg.time.split(':').map(Number);
    const job = await nightly.install({ home, platform, node, run, hour, minute });
    return { scheduled: Boolean(job.file), file: job.file, error: job.error };
}

// Settings row and `aos setup` step: o = { home, write, ui: { select, text } }. Every change rewrites the job.
async function interactive(o) {
    if (!o.ui || !o.ui.select || !o.ui.text) { await command(['list'], { home: o.home, write: o.write }); return 0; }
    for (;;) {
        const cfg = read(o.home);
        const choice = await o.ui.select(`Memory import: ${cfg.paths.length} path${cfg.paths.length === 1 ? '' : 's'}, ${cfg.time ? `daily at ${cfg.time}` : 'no schedule'}`, [
            { value: 'add', label: 'Add a folder (its projects are imported)' },
            ...(cfg.paths.length ? [{ value: 'remove', label: 'Remove a folder' }] : []),
            { value: 'time', label: cfg.time ? 'Change the time' : 'Set a daily time (HH:MM)' },
            ...(cfg.time ? [{ value: 'off', label: 'Remove the schedule' }] : []),
            { value: 'back', label: 'Back' },
        ], 'back');
        if (choice === 'back' || !choice) return 0;
        let args;
        if (choice === 'add') { const v = await o.ui.text('Folder (absolute, or ~/...):'); args = v ? ['add-path', v] : null; }
        else if (choice === 'remove') { const v = await o.ui.select('Remove which folder?', cfg.paths.map((p) => ({ value: p, label: p })), cfg.paths[0]); args = v ? ['remove-path', v] : null; }
        else if (choice === 'time') { const v = await o.ui.text('Time (HH:MM, 24h):', cfg.time || ''); args = v ? ['set-time', v] : null; }
        else args = ['set-time', 'off'];
        if (args) await command(args, { home: o.home, write: o.write });
    }
}

const HOW_TO = 'Add a folder with `aos memory add-path <dir>` (e.g. your projects folder) and a schedule with `aos memory set-time HH:MM`.';

// `aos memory <list|show|deja-context <on|off>|add-path|remove-path|set-time|run>`. Returns the exit code.
async function command(args, { home = os.homedir(), write = (s) => process.stdout.write(s), apply = (h) => applyJob(h) } = {}) {
    const [sub, arg] = args;
    try {
        if (!sub || sub === 'list') {
            const cfg = read(home);
            write(`Memory import: ${cfg.off ? 'off' : cfg.time ? `daily at ${cfg.time}` : 'no schedule'}\n`);
            if (!cfg.paths.length) { write(`No paths set. ${HOW_TO}\n`); return 0; }
            for (const p of cfg.paths) write(`  ${p}\n`);
            const projects = findProjects(cfg.paths);
            write(`${projects.length} project${projects.length === 1 ? '' : 's'} found (.openwiki or AGENTS.md).\n`);
            return 0;
        }
        if (sub === 'add-path' || sub === 'remove-path') {
            if (!arg) { write(`usage: aos memory ${sub} <dir>\n`); return 2; }
            const r = sub === 'add-path' ? addPath(home, arg) : removePath(home, arg);
            write(`${r.changed ? (sub === 'add-path' ? 'Added' : 'Removed') : 'Unchanged'}: ${r.path}\n`);
            if (r.changed) await apply(home);
            return 0;
        }
        if (sub === 'set-time') {
            if (!arg) { write('usage: aos memory set-time <HH:MM|off>\n'); return 2; }
            const prevTime = read(home).time || null;
            setTime(home, arg === 'off' ? null : arg);
            const r = await apply(home);
            if (arg !== 'off' && r && r.scheduled === false && r.error) {
                setTime(home, prevTime); // keep the saved time truthful: nothing is scheduled
                write(`Could not schedule the daily job: ${r.error}\nNo task was written and the time was not saved.\n`);
                return 1;
            }
            write(arg === 'off' ? 'Schedule removed.\n' : `Scheduled daily at ${arg}${r && r.scheduled === false ? ` (${r.error ? 'job not written: ' + r.error : 'job not written on this platform'})` : ''}.\n`);
            return 0;
        }
        if (sub === 'deja-context') {
            if (arg !== 'on' && arg !== 'off') { write('usage: aos memory deja-context <on|off>\n'); return 2; }
            const st = readSettings(home);
            writeSettings(home, { ...st, memory: { ...(st.memory || {}), dejaContext: arg } });
            write(`deja session digest at session start: ${arg}\n`);
            return 0;
        }
        if (sub === 'show') {
            // The start context a new session in this folder would get (same code path as the hooks).
            const hook = path.join(__dirname, '..', '.claude', 'hooks', 'memb-inject.mjs');
            const { buildMemoryBlock } = await import(require('url').pathToFileURL(hook).href);
            const block = await buildMemoryBlock({ event: 'SessionStart', cwd: process.cwd(), onStatus: (line) => write(`${line}\n\n`) });
            write(block ? `${block}\n` : 'No memory context for this folder.\n');
            return 0;
        }
        if (sub === 'run') {
            const script = path.join(home, '.agents', 'bin', 'aos-memb-ingest.mjs');
            return require('child_process').spawnSync(process.execPath, [script], { stdio: 'inherit', windowsHide: true }).status || 0;
        }
        write('usage: aos memory <list|show|deja-context <on|off>|add-path <dir>|remove-path <dir>|set-time <HH:MM|off>|run>\n');
        return 2;
    } catch (e) {
        write(`aos memory: ${e.message}\n`);
        return 1;
    }
}

module.exports = { interactive, validTime, read, save, addPath, removePath, setTime, findProjects, applyJob, command, HOW_TO };
