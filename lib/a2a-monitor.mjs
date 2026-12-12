// Claude Code plugin monitor for the A2A inbox: wakes an idle interactive session.
// The monitor process gets no session_id, so it learns its own session name from a pid binding the
// SessionStart hook writes (<sessionsDir>/claude-pids/<pid>.name, for the Claude process). Each message is claimed (rename to .delivered, same as the UserPromptSubmit drain, so a
// message is delivered at least once: the write precedes the claim on purpose, so a failed write keeps the note
// pending, and a UserPromptSubmit drain claiming the same note in between can deliver it twice) and printed as ONE stdout line: Claude turns every
// monitor output line into a notification, and a multi-line block could be split across notifications.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, watch as fsWatch, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { claim, formatInjection, inboxDir, pending, replyCommand, safeField } from "./a2a-inbox.mjs";
import { sessionsDir, validName } from "./a2a-registry.mjs";
import { parentProbe } from "./a2a-liveness.mjs";

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish", "ksh", "mksh", "tcsh", "csh"]);
const BIND_DIR = "claude-pids";
export const LINE_SEP = " \u23ce "; // shown where the injection had a line break

export const bindingDir = () => join(sessionsDir(), BIND_DIR);

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// One `ps` per hop. Windows has no `ps`: the chain is empty there and only AOS_A2A_NAME resolves a name.
export function psParent(pid, timeout = 2000) {
  if (process.platform === "win32") return null;
  try {
    const out = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout, windowsHide: true, env: { ...process.env, LC_ALL: "C" },
    }).trim();
    const m = out.match(/^(\d+)\s+(.*)$/);
    return m ? { ppid: Number(m[1]), comm: m[2] } : null;
  } catch { return null; }
}

const commName = (comm) => basename(String(comm ?? "")).replace(/^-/, "").toLowerCase();

// [{ pid, comm }] starting at `pid` itself, walking up, at most `depth` entries, never pid 0/1. One deadline for the
// walk (`until`): every `ps` blocks the caller, and the SessionStart hook has a budget.
export function ancestorChain(pid, { depth = 6, ps = psParent, until = Date.now() + 2000 } = {}) {
  const chain = [];
  let cur = Number(pid);
  const seen = new Set();
  while (chain.length < depth && Number.isInteger(cur) && cur > 1 && !seen.has(cur) && Date.now() < until) {
    seen.add(cur);
    const info = ps(cur, Math.max(1, until - Date.now()));
    if (!info) break;
    chain.push({ pid: cur, comm: commName(info.comm) });
    cur = info.ppid;
  }
  return chain;
}

// Which pid of the hook's chain to bind: only the Claude process, never the hook's short-lived shells (a reused
// shell pid could resolve another session's name). Preferred is a comm containing "claude"; without one (npm
// install runs as `node`), the first non-shell process.
export function bindTargets(chain) {
  if (!chain.length) return [];
  let idx = chain.findIndex((e) => e.comm.includes("claude"));
  if (idx < 0) idx = chain.findIndex((e) => !SHELLS.has(e.comm));
  if (idx < 0) idx = chain.length - 1;
  return [chain[idx].pid];
}

// Bindings of dead pids are removed on every write (only our own <pid>.name files, nothing else).
function pruneBindings(dir) {
  let files = [];
  try { files = readdirSync(dir); } catch { return; }
  for (const f of files) {
    const m = f.match(/^(\d+)\.name$/);
    if (m && !pidAlive(Number(m[1]))) { try { unlinkSync(join(dir, f)); } catch { /* raced */ } }
  }
}

export function writeBindings(name, pids) {
  const n = validName(name);
  const dir = bindingDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch { /* best effort */ }
  pruneBindings(dir);
  const written = [];
  for (const pid of pids) {
    if (!Number.isInteger(pid) || pid <= 1) continue;
    const file = join(dir, `${pid}.name`);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, n, { mode: 0o600 });
    renameSync(tmp, file);
    written.push(file);
  }
  return written;
}

// SessionStart side: bind the hook's ancestors (from its parent up to Claude) to the session name.
export function bindSession(name, { ppid = process.ppid, ps = psParent, until } = {}) {
  try { return writeBindings(name, bindTargets(ancestorChain(ppid, { depth: 4, ps, until }))); } catch { return []; }
}

export function readBinding(pid) {
  try { return validName(readFileSync(join(bindingDir(), `${Number(pid)}.name`), "utf8").trim()); } catch { return null; }
}

// Monitor side. AOS_A2A_NAME wins (same rule as sessionName in lib/a2a-session.mjs); otherwise the nearest
// ancestor with a binding. runMonitor caches the result (see there); a rebinding (/clear rewrites the binding
// under the same Claude pid) reaches it through the binding-dir watch, not through per-tick re-reads.
export function resolveOwnName({ env = process.env, pids = [] } = {}) {
  if (env.AOS_A2A_NAME) { try { return validName(env.AOS_A2A_NAME); } catch { return null; } }
  for (const pid of pids) {
    const n = readBinding(pid);
    if (n) return n;
  }
  return null;
}

// The never-GO line and the reply command spelled with --name travel with every message.
export function renderLine(msg, session, pathEnv = process.env.PATH) {
  const taskId = safeField(msg?.taskId);
  if (!taskId) return null;
  const text = `${formatInjection({ ...msg, from: safeField(msg.from) || "unknown" })}\nAnswer by running: ${replyCommand(taskId, undefined, pathEnv, session)}`;
  return text.split(/\r\n|\r|\n/).join(LINE_SEP);
}

const MAX_PER_TICK = 5;

// Deliver up to `max` pending messages of `session`, oldest first: write the line, THEN claim, so a failed write
// leaves the note pending for the next tick (at-least-once; the drain hook can then still deliver it).
export function drainOnce(session, { pathEnv, write = () => {}, max = MAX_PER_TICK } = {}) {
  const lines = [];
  for (const m of pending(session).slice(0, max)) {
    const line = renderLine(m, session, pathEnv);
    if (line) {
      write(`${line}\n`);
      lines.push(line);
    }
    claim(m.file); // a message without a usable taskId is claimed and dropped
  }
  return lines;
}

// While unresolved the name is re-resolved at most every 30 s; once found it is cached, so an idle tick costs
// no file reads. New mail wakes the loop through fs.watch on the inbox dir, and a rebinding through fs.watch on
// the binding dir; the 5 s safety poll only covers a missed watch event (dir created late, watcher error).
const NAME_RETRY_MS = 30_000;

// Poll loop. stdout is reserved for notifications: diagnostics never go there.
export function runMonitor({
  intervalMs = 5000,
  write = (s) => process.stdout.write(s),
  env = process.env,
  pids = ancestorChain(process.ppid).map((e) => e.pid),
  parentAlive = parentProbe(),
  setTimer = setTimeout,
  now = Date.now,
  watchImpl = fsWatch,
  resolveRetryMs = NAME_RETRY_MS,
} = {}) {
  let stopped = false;
  let name = null;
  let lastResolveAt = -Infinity;
  let inboxWatched = null;
  const watchers = new Map(); // path -> FSWatcher (persistent:false: a watcher alone must not keep a test process alive)

  const closePath = (path) => {
    try { watchers.get(path)?.close(); } catch { /* already closed */ }
    watchers.delete(path);
  };
  const closeWatchers = () => { for (const p of [...watchers.keys()]) closePath(p); };
  // A missing dir (no hook binding or no mail yet) throws here; the safety poll simply retries next tick.
  const watchPath = (path, onEvent) => {
    if (watchers.has(path)) return;
    try {
      const w = watchImpl(path, { persistent: false }, onEvent);
      w.on?.("error", () => closePath(path));
      watchers.set(path, w);
    } catch { /* not there yet */ }
  };

  const resolveName = (force) => {
    if (name && !force) return name;
    const t = now();
    if (!force && t - lastResolveAt < resolveRetryMs) return name;
    lastResolveAt = t;
    name = resolveOwnName({ env, pids });
    return name;
  };

  const tick = ({ poll = false, forceResolve = false } = {}) => {
    if (stopped) return;
    let dead = false;
    try { dead = !parentAlive(); } catch { /* a throwing probe must not kill the tick */ }
    if (dead) { stopped = true; closeWatchers(); return; }
    try {
      const resolved = resolveName(forceResolve);
      watchPath(bindingDir(), () => tick({ forceResolve: true }));
      if (resolved) {
        const dir = inboxDir(resolved);
        if (inboxWatched && inboxWatched !== dir) closePath(inboxWatched);
        inboxWatched = dir;
        watchPath(dir, () => tick({}));
        drainOnce(resolved, { write });
      }
    } catch { /* a broken tick must not kill the monitor */ }
    if (poll && !stopped) {
      try { setTimer(() => tick({ poll: true }), intervalMs); } catch { /* a broken timer must not kill the monitor */ }
    }
  };
  tick({ poll: true });
  return { stop: () => { stopped = true; closeWatchers(); } };
}
