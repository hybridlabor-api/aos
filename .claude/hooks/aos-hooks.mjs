#!/usr/bin/env node
// One node process per Claude Code hook event: runs the AOS hook modules in-process.
// Usage: node aos-hooks.mjs <EventName> <module.mjs>...   (the module list is data in settings.json, so
// the installer can drop a module by dropping its name; names this file does not know are ignored)
//
// Order and blocking:
//   - gate modules (can answer exit 2) run first, go-gate before any other gate; the rest follow in the listed order.
//   - go-gate fails closed (an internal error or an unloadable module is exit 2, like `node go-gate.mjs || exit 2`);
//     every other module fails open: a throw or a timeout is dropped and never hides a block.
//   - any block => exit 2 with the blocking modules' stderr. On PreToolUse the first block ends the gate run;
//     on Stop every gate runs (a graph-gate block and an A2A hand-over are both delivered).
// Output (exit 0): the additionalContext of every module is merged into ONE hookSpecificOutput object.
// AGENTTRAIL_LEGACY=1 (trail-relay) adds the 15-port 5330-5344 range to every relay: up to 15 refused/hung
// loopback POSTs per event, so it is a one-release escape hatch for maps that never announce themselves.
// The script entry modules (node go-gate.mjs, node memb-inject.mjs, ...) keep working for the other harnesses.

import { spawn } from 'node:child_process';
import { readFileSync, realpathSync, fstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASH = new Set(['Bash']);
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SUBAGENT = new Set(['Agent', 'Task']);

// memb-session-save.mjs has no hook() export (it reads stdin itself and stays runnable alone), so the
// dispatcher feeds it the raw payload as a child; whatever it does, this module answers nothing and fails open.
function runStandalone(name, raw) {
  return new Promise((resolve) => {
    const file = fileURLToPath(new URL(`./${name}`, import.meta.url));
    const child = spawn(process.execPath, [file], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    child.on('error', () => resolve({ code: 0, stdout: '', stderr: '' }));
    child.on('close', () => resolve({ code: 0, stdout: '', stderr: '' }));
    child.stdin.on('error', () => {});
    child.stdin.end(typeof raw === 'string' ? raw : '');
  });
}

// gate: may block. tools: PreToolUse tool names it applies to (absent = every event/tool).
// budgetMs bounds the async part of a slow module so it cannot eat the whole hook timeout.
export const REGISTRY = {
  'go-gate.mjs': { gate: true, closed: true, tools: BASH, run: async (c) => {
    // An absent go-gate.mjs (gate off) fails open; a broken one still blocks (exit 2).
    let mod = null;
    try { mod = await import('./go-gate.mjs'); } catch (e) { if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e; return NONE; }
    return mod.hook(c.raw);
  } },
  'conventional-commits.mjs': { gate: true, tools: BASH, run: async (c) => (await import('./conventional-commits.mjs')).hook(c.raw) },
  'env-file-protection.mjs': { gate: true, tools: FILE_TOOLS, run: async (c) => (await import('./env-file-protection.mjs')).hook(c.raw) },
  'graph-gate.mjs': { gate: true, run: async (c) => (await import('./graph-gate.mjs')).hook(c.raw) },
  'a2a-inbox.mjs': { gate: true, budgetMs: 4000, run: async (c) => (await import('./a2a-inbox.mjs')).hook(c.event === 'Stop' ? 'stop' : 'drain', c.input) },
  'go-token.mjs': { run: async (c) => (await import('./go-token.mjs')).hook(c.input) },
  'go-grant.mjs': { run: async (c) => (await import('./go-grant.mjs')).hook(c.input) },
  'memb-inject.mjs': { budgetMs: 8000, run: async (c) => (await import('./memb-inject.mjs')).hook(c.input) },
  'rules-inject.mjs': { run: async (c) => (await import('./rules-inject.mjs')).hook(c.input, { harness: 'claude' }) },
  'aos-session-hint.mjs': { budgetMs: 3000, run: async (c) => (await import('./aos-session-hint.mjs')).hook(c.input) },
  'a2a-session.mjs': { budgetMs: 4000, run: async (c) => (await import('./a2a-session.mjs')).hook(c.input, { harness: 'claude' }) },
  'trail-autostart.mjs': { tools: SUBAGENT, run: async (c) => (await import('./trail-autostart.mjs')).hook(c.input) },
  // The POST runs in a detached worker (#197); the 150 ms budget only covers preparing the payload.
  'trail-relay.mjs': { relay: true, budgetMs: 150, run: async (c) => (await import('./trail-relay.mjs')).hook(c.input, { agent: 'claude', event: c.event }) },
  // SessionEnd only, listed first in the template so the reaper runs even when the save below is slow.
  'session-reap.mjs': { budgetMs: 3500, run: async () => { (await import('./session-reap.mjs')).hook(); return { code: 0, stdout: '', stderr: '' }; } },
  'memb-session-save.mjs': { budgetMs: 4000, run: async (c) => runStandalone('memb-session-save.mjs', c.raw) },
};

const NONE = { code: 0, stdout: '', stderr: '' };
const parse = (raw) => { try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : null; } catch { return null; } };

function withBudget(promise, ms) {
  if (!ms) return promise;
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms); })])
    .finally(() => clearTimeout(timer));
}

// One valid JSON object for stdout: additionalContext of every emitter concatenated, other keys last-wins.
export function mergeOutputs(parts) {
  let merged = null;
  const context = [];
  for (const part of parts) {
    const obj = parse(part);
    if (!obj) continue;
    merged ||= {};
    const { hookSpecificOutput: hso, ...top } = obj;
    Object.assign(merged, top);
    if (hso && typeof hso === 'object') {
      const { additionalContext, ...rest } = hso;
      merged.hookSpecificOutput = { ...rest, ...merged.hookSpecificOutput };
      if (typeof additionalContext === 'string' && additionalContext) context.push(additionalContext);
    }
  }
  if (!merged) return '';
  if (context.length) merged.hookSpecificOutput = { ...merged.hookSpecificOutput, additionalContext: context.join('\n\n') };
  return `${JSON.stringify(merged)}\n`;
}

// Runs the named modules for one event and answers { code, stdout, stderr }; never throws.
export async function dispatch(event, names, raw, registry = REGISTRY) {
  const input = parse(raw);
  const tool = typeof input?.tool_name === 'string' ? input.tool_name : '';
  const picked = names.map((n) => [n, registry[n]]).filter(([, m]) => m);
  // Unparseable input on PreToolUse: only the gates run, and they decide on the raw text (go-gate denies).
  const wanted = picked.filter(([, m]) => (input || !m || m.gate)
    && !(event === 'PreToolUse' && tool && m.tools && !m.tools.has(tool)));
  const gates = wanted.filter(([, m]) => m.gate);
  const ordered = [
    ...gates.filter(([n]) => n === 'go-gate.mjs'),
    ...gates.filter(([n]) => n !== 'go-gate.mjs'),
    ...wanted.filter(([, m]) => !m.gate),
  ];

  const blocks = [];
  const outs = [];
  let err = '';
  let relayOnly = false;
  for (const [name, m] of ordered) {
    if (relayOnly && !m.relay) continue;
    let r;
    try {
      const ctx = { event, raw, input: input ? { hook_event_name: event, ...input } : null };
      r = (await withBudget(m.run(ctx), m.budgetMs)) || NONE;
    } catch (e) {
      r = m.closed ? { code: 2, stdout: '', stderr: `Blocked by ${name.replace(/\.mjs$/, '')} hook: ${String(e?.message || e).slice(0, 200)}\n` } : NONE;
    }
    if (r.stderr) err += r.stderr;
    if (r.code === 2 || (m.closed && r.code !== 0)) blocks.push(r);
    else if (r.stdout) outs.push(r.stdout);
    // the first PreToolUse block ends the run, except that the (bounded, fail-open) relay still shows the denied call
    if (blocks.length && event === 'PreToolUse') relayOnly = true;
  }
  if (blocks.length) return { code: 2, stdout: blocks.map((b) => b.stdout).join(''), stderr: err };
  return { code: 0, stdout: mergeOutputs(outs), stderr: err };
}

// dispatch never throws by design; if it does, a run that holds the fail-closed gate blocks, any other passes.
export async function safeDispatch(event, names, raw, registry = REGISTRY) {
  try {
    return await dispatch(event, names, raw, registry);
  } catch (e) {
    const mods = registry ?? REGISTRY;
    const closed = (names || []).some((n) => mods[n]?.closed);
    return closed ? { code: 2, stdout: '', stderr: `Blocked by aos-hooks: internal error, failing closed: ${String(e?.message || e).slice(0, 200)}\n` } : NONE;
  }
}

function flush({ code, stdout, stderr }) {
  const done = () => process.exit(code);
  const out = () => (stdout ? process.stdout.write(stdout, done) : done());
  process.stdout.on('error', done);
  process.stderr.on('error', () => {});
  if (stderr) process.stderr.write(stderr, out); else out();
}

// Bounded stdin read, same as rules-inject.mjs readStdinBounded: an open stdin pipe (Codex on Windows) must not hang
// the hook. Stops on end, first complete JSON, byte cap or timeout; null = nothing read before a timeout or an error.
function readStdinBounded(maxMs, maxBytes = 64 << 20) {
  // A regular file or directory never blocks: read it at once. A read error (EISDIR, closed fd) is null, which go-gate denies.
  let st;
  try { st = fstatSync(0); } catch { return Promise.resolve(null); }
  if (st.isFile() || st.isDirectory()) { try { return Promise.resolve(readFileSync(0, "utf8")); } catch { return Promise.resolve(null); } }
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve) => {
    let buf = "";
    let settled = false;
    const finish = (incomplete) => {
      if (settled) return;
      settled = true;
      clearTimeout(to);
      // pause() alone keeps an open pipe ref'd: a hook that ends without process.exit (a2a-session) would hang.
      try { process.stdin.pause(); process.stdin.unref?.(); } catch {}
      resolve(incomplete === true && !buf ? null : buf);
    };
    const to = setTimeout(finish, maxMs, true);
    if (to.unref) to.unref();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
      if (buf.length >= maxBytes) return finish();
      if (buf.trimEnd().endsWith("}")) try { JSON.parse(buf); finish(); } catch {}
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", () => finish(true));
    process.stdin.resume();
  });
}

const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };

// Overall wall-clock budget of one run, under the shortest harness timeout that event is wired with (config/claude-hooks.json).
const RUN_BUDGET_MS = { PreToolUse: 4500, Stop: 12000, SessionStart: 17000, UserPromptSubmit: 17000, SessionEnd: 10000 };

if (isMain()) {
  const [event = '', ...rest] = process.argv.slice(2);
  const names = rest.filter((a) => a.endsWith('.mjs'));
  // Past the run budget the answer is due now: deny only when the run holds go-gate, every other module fails open.
  // Not unref'd: a run that finishes first exits through flush(), which clears this timer.
  const budgetMs = names.includes('go-gate.mjs') ? 7000 : (RUN_BUDGET_MS[event] ?? 4500);
  const overrun = names.some((n) => REGISTRY[n]?.closed)
    ? { code: 2, stdout: '', stderr: 'Blocked by aos-hooks: the run ran out of its time budget, failing closed.\n' }
    : NONE;
  setTimeout(() => flush(overrun), budgetMs - process.uptime() * 1000);
  // Unreadable stdin is not an empty payload: the sentinel is not JSON, so go-gate denies like `node go-gate.mjs` does.
  // A timeout or a read error (null) keeps the sentinel.
  const raw = (await readStdinBounded(2000)) ?? '\0unreadable hook input';
  flush(await safeDispatch(event, names, raw, REGISTRY));
}
