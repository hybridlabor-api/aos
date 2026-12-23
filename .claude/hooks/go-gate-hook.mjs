#!/usr/bin/env node
/**
 * Universal Go-Gate Hook — works with ALL harnesses.
 * Calls the Go-Gate daemon over HTTP; the daemon persists its resolved
 * port in ~/.aos/go-gate-port.json (range 7799-7899), read on every
 * invocation here (fallback 7799).
 * Fast local pre-filter: commands matching none of the daemon's 6 deny
 * patterns exit 0 without ever touching the daemon, so an unreachable
 * daemon cannot fail ordinary commands. Pattern-matching commands fail
 * closed (exit 2) when the daemon stays unreachable.
 * Mods-compatible: supports /mods/check for the legacy Mods API.
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_PORT = 7799;
const PORT_FILE = join(homedir(), '.aos', 'go-gate-port.json');

// Internal timeout budget. Smallest outer harness limit is 10 s:
//   - config/claude-hooks.json:10 (Claude Code PreToolUse) -> timeout: 10
//   - installer.js:7732 (agy global PreToolUse)             -> timeout: 10
//   - lib/agy-plugin-install.js:181 (agy plugin PreToolUse) -> timeout: 10
//   - installer.js:7965 (Codex PreToolUse)                  -> timeout = 30
// Keep worst-case sum (stdin + initial ping + spawnWait + check) clearly below
// 10 s so the hook always fails closed itself instead of being killed open.
export const HOOK_TIMEOUTS = Object.freeze({
  outerMinMs: 10_000,
  stdinMs: 1500,
  pingMs: 1000,
  spawnWaitMs: 2000,
  spawnPingMs: 500,
  checkMs: 3500,
});

// The daemon's deny patterns, duplicated locally for the pre-filter.
// Keep in sync with DENY_PATTERNS in go-gate-daemon.mjs.
const DENY_PATTERNS = [
  /\bgit\s+push\b/i,
  /\bnpm\s+(publish|version)\b/i,
  /rm\s+.*(-r|--recursive|-rf|-fr)\s+.*(\$HOME|\$HOME[\\/]|~[\\/]|~["']?\s|%USERPROFILE%[\\/]?|(?:[A-Za-z]:)?[\\/]Users[\\/]|(?:[A-Za-z]:)?[\\/]home[\\/])/i,
  /find\s+(\$HOME|\$HOME[\\/]|~[\\/]|~["']?\s|%USERPROFILE%[\\/]?|(?:[A-Za-z]:)?[\\/]Users[\\/]|(?:[A-Za-z]:)?[\\/]home[\\/]).*\-delete/i,
  /git\s+clean\s+.*-fdx/i,
  /\bgh\s+(pr\s+merge|release\s+create)\b/i,
];

function normalizeCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return '';
  return cmd.trim()
    .replace(/\$HOME/g, homedir())
    .replace(/~/g, homedir());
}

function matchesDenyPattern(command) {
  const norm = normalizeCommand(command);
  return DENY_PATTERNS.some((p) => p.test(norm));
}

// Cheap hint that a command may touch the gate itself; only then (or on a deny match) is go-gate.mjs loaded.
const SELF_HINT = /gate|grant|\.aos/i;
// Running go-grant records modes and grants; only the harness's prompt hook may do that.
const GRANT_RUN = /(?:(?:^|[;&|({\n`])\s*|\b(?:node(?:js)?|bun)\s+(?:-\S+\s+)*)['"]?[^\s;&|'"]*go-grant(?:\.mjs)?(?![\w.-])(?!['"]?\s+--status)/i;

// go-gate.mjs owns modes, profile and store rules. Codex and agy hook dirs do not carry it, hence the other places.
// Absent or unloadable: the gate counts as on.
async function loadGate() {
  for (const url of [new URL('./go-gate.mjs', import.meta.url), ...['.claude/hooks', '.aos/bin'].map((d) => pathToFileURL(join(homedir(), d, 'go-gate.mjs')))]) {
    try { return await import(url.href); } catch { /* next */ }
  }
  return null;
}

// null = nothing to guard (allow); { deny } = never; { off } = the gate is off for this call; {} = ask the daemon.
async function judge(command, ctx) {
  const guarded = matchesDenyPattern(command);
  if (!guarded && !SELF_HINT.test(command.replace(/["'\\]/g, ''))) return null;
  const gate = await loadGate();
  const store = gate?.gateStoreReason?.(command) ?? (GRANT_RUN.test(command) ? 'go-grant records gate modes and grants; only the human\'s typed prompt may do that' : null);
  if (store) return { deny: store };
  if (!guarded && !gate?.neverGrantable?.(command)) return null;
  return gate?.gateOff?.({ command, ...ctx }) ? { off: true } : {};
}

// Codex code mode: ported verbatim (minimal) from legacy go-gate.mjs codexExecCommands.
const JS_ESC = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };
function jsString(src, i) {
  const q = src[i];
  let out = "";
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j];
    if (c === q) return { value: out, end: j + 1 };
    if (q === "`" && c === "$" && src[j + 1] === "{") return null;
    if (c !== "\\") { out += c; continue; }
    const d = src[++j];
    if (d === "u") {
      const m = /^\{([0-9a-fA-F]{1,6})\}|^([0-9a-fA-F]{4})/.exec(src.slice(j + 1, j + 9));
      if (!m) return null;
      out += String.fromCodePoint(parseInt(m[1] ?? m[2], 16));
      j += m[0].length;
    } else if (d === "x") {
      const h = src.slice(j + 1, j + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(h)) return null;
      out += String.fromCharCode(parseInt(h, 16));
      j += 2;
    } else if (d === "\r" || d === "\n") {
      if (d === "\r" && src[j + 1] === "\n") j++;
    } else if (d !== undefined) out += JS_ESC[d] ?? d;
  }
  return null;
}
function jsSkipWs(src, i) {
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src.startsWith("//", i)) { const e = src.indexOf("\n", i); i = e < 0 ? src.length : e; }
    else if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; }
    else return i;
  }
}
// Skips one property value; returns the index of the `,` or `}` that ends it, or -1.
function jsSkipValue(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === "`") {
      const s = jsString(src, i);
      if (!s) return -1;
      i = s.end;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) return c === "}" ? i : -1; depth--; }
    else if (c === "," && depth === 0) return i;
    i++;
  }
  return -1;
}
function jsCmdValue(src, i) {
  i = jsSkipWs(src, i);
  let value;
  if (src[i] === "'" || src[i] === '"' || src[i] === "`") {
    const s = jsString(src, i);
    if (!s) return null;
    value = s.value;
    i = s.end;
  } else if (src[i] === "[") {
    const parts = [];
    i = jsSkipWs(src, i + 1);
    while (src[i] !== "]") {
      if (!"'\"`".includes(src[i] ?? "x")) return null;
      const s = jsString(src, i);
      if (!s) return null;
      parts.push(s.value);
      i = jsSkipWs(src, s.end);
      if (src[i] === ",") i = jsSkipWs(src, i + 1);
      else if (src[i] !== "]") return null;
    }
    value = parts.join(" ");
    i++;
  } else return null;
  i = jsSkipWs(src, i);
  return src[i] === "," || src[i] === "}" ? { value, end: i } : null;
}
// Stands in for opaque Codex code in logs and messages; main() lets only a plain GO or a token through for it.
export const CODEX_OPAQUE = 'eval "$AOS_CODEX_EXEC_OPAQUE"';
export function codexExecCommands(src) {
  src = String(src ?? "");
  const cmds = [];
  let opaque = false;
  const all = src.matchAll(/exec_command/g);
  for (const m of all) {
    let i = jsSkipWs(src, m.index + m[0].length);
    if (src[i] !== "(") { opaque = true; continue; }
    i = jsSkipWs(src, i + 1);
    if (src[i] !== "{") { opaque = true; continue; }
    i++;
    let found = false;
    for (;;) {
      i = jsSkipWs(src, i);
      if (src[i] === "}") break;
      let key;
      if (src[i] === "'" || src[i] === '"') {
        const s = jsString(src, i);
        if (!s) { opaque = true; break; }
        key = s.value;
        i = s.end;
      } else {
        const k = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 256));
        if (!k) { opaque = true; break; }
        key = k[0];
        i += key.length;
      }
      i = jsSkipWs(src, i);
      if (src[i] !== ":") {
        if (key === "cmd" || (src[i] !== "," && src[i] !== "}")) { opaque = true; break; }
        if (src[i] === ",") i++;
        continue;
      }
      if (key === "cmd") {
        const v = jsCmdValue(src, i + 1);
        if (!v) { opaque = true; break; }
        cmds.push(v.value);
        found = true;
        i = v.end;
      } else {
        i = jsSkipValue(src, i + 1);
        if (i < 0) { opaque = true; break; }
      }
      if (src[i] === ",") i++;
    }
    if (!found) opaque = true;
  }
  return { cmds, opaque };
}

// ──────────────────────────────────────────────────────────────
// HELPER: Read stdin (bounded)
// ──────────────────────────────────────────────────────────────
function readStdinBounded(maxMs = HOOK_TIMEOUTS.stdinMs, maxBytes = 64 << 20) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let buf = '';
    let settled = false;
    const finish = (incomplete) => {
      if (settled) return;
      settled = true;
      try { process.stdin.pause(); process.stdin.unref?.(); } catch {}
      resolve(incomplete === true && !buf ? null : buf);
    };
    const to = setTimeout(() => finish(true), maxMs);
    if (to.unref) to.unref();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
      if (buf.length >= maxBytes) return finish();
      if (buf.trimEnd().endsWith('}')) try { JSON.parse(buf); finish(); } catch {}
    });
    process.stdin.on('error', () => finish(true));
    // EOF without a parseable payload must still resolve (with whatever
    // arrived) so the entry path can deny on unparseable input instead of
    // the process exiting 0 silently when the unref'd timer never fires.
    process.stdin.on('end', () => finish(false));
    process.stdin.resume();
  });
}

// ──────────────────────────────────────────────────────────────
// PORT RESOLUTION — re-read on every use; the daemon may move ports.
// ──────────────────────────────────────────────────────────────
function readDaemonPort() {
  try {
    const data = JSON.parse(readFileSync(PORT_FILE, 'utf8'));
    const port = Number(data?.port);
    if (Number.isInteger(port) && port >= 7799 && port <= 7899) return port;
  } catch { /* no persisted port yet */ }
  return DEFAULT_PORT;
}

const daemonUrl = () => `http://127.0.0.1:${readDaemonPort()}`;

function resolveHome(path) {
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return path;
}

// Daemon script candidates, in order: next to this hook first, then the
// harness hook dirs, then ~/.aos/bin (installGoCheck copies it there).
function daemonCandidates() {
  const list = [];
  try { list.push(fileURLToPath(new URL('./go-gate-daemon.mjs', import.meta.url))); } catch { /* ignore */ }
  list.push(
    resolveHome('~/.claude/hooks/go-gate-daemon.mjs'),
    resolveHome('~/.codex/hooks/go-gate-daemon.mjs'),
    resolveHome('~/.gemini/config/hooks/go-gate-daemon.mjs'),
    resolveHome('~/.aos/bin/go-gate-daemon.mjs'),
  );
  return [...new Set(list)];
}

// ──────────────────────────────────────────────────────────────
// DAEMON MANAGEMENT
// ──────────────────────────────────────────────────────────────
let daemonProcess = null;

async function pingDaemon(timeoutMs = HOOK_TIMEOUTS.pingMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${daemonUrl()}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

// Returns true when the daemon answers on the currently persisted port.
// Never throws: callers decide (fail closed only for deny matches).
async function ensureDaemonRunning() {
  if (await pingDaemon(HOOK_TIMEOUTS.pingMs)) return true;

  const daemonPath = daemonCandidates().find((p) => existsSync(p));
  if (!daemonPath) return false;

  console.error('[go-gate-hook] Starting daemon...');
  try {
    daemonProcess = spawn(process.execPath || 'node', [daemonPath, '--on-demand'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    daemonProcess.unref();
  } catch { return false; }

  // Wait for readiness within a strict wall-clock budget; re-read the port
  // file each round because the daemon resolves its own port (7799 may be
  // taken, it then persists the next free one before listening).
  const deadline = Date.now() + HOOK_TIMEOUTS.spawnWaitMs;
  while (Date.now() < deadline) {
    const sleepMs = Math.min(100, Math.max(0, deadline - Date.now()));
    if (sleepMs > 0) await new Promise((r) => setTimeout(r, sleepMs));
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    if (await pingDaemon(Math.min(HOOK_TIMEOUTS.spawnPingMs, remaining))) {
      console.error('[go-gate-hook] Daemon started');
      return true;
    }
  }
  return false;
}

// ──────────────────────────────────────────────────────────────
// MAIN HOOK LOGIC
// ──────────────────────────────────────────────────────────────
// Input parity with legacy go-gate.mjs main(): agy CommandLine, Codex
// tool_input.cmd, argv arrays (joined), Codex code-mode exec_command calls.
// Missing/empty command on a non-command tool passes (legacy); a present but
// non-string/unusable command, or opaque Codex code, denies (exit 2).
function extractCommand(input) {
  const ti = input?.tool_input;
  const candidates = [
    input?.toolCall?.args?.CommandLine,
    input?.toolCall?.args?.command,
    ti && typeof ti === 'object' ? ti.command : undefined,
    ti && typeof ti === 'object' ? ti.cmd : undefined,
    input?.command,
  ];
  let raw;
  for (const c of candidates) {
    if (c !== undefined && c !== null && c !== '') { raw = c; break; }
  }
  let command = '';
  if (raw !== undefined) {
    if (Array.isArray(raw)) {
      if (!raw.every((p) => typeof p === 'string')) return { command: '', unusable: true };
      command = raw.join(' ');
    } else if (typeof raw !== 'string') {
      return { command: '', unusable: true };
    } else {
      command = raw;
    }
  }
  if (command === '') {
    const code = typeof ti === 'string' ? ti : (ti?.code ?? ti?.input ?? ti?.source);
    if (typeof code === 'string' && code.includes('exec_command')) {
      const ex = codexExecCommands(code);
      if (ex.opaque) return { command: '', unusable: true, opaque: true };
      command = ex.cmds.join('\n');
    } else if (code !== undefined && code !== null && code !== '' && typeof code !== 'string') {
      return { command: '', unusable: true };
    }
  }
  return { command };
}

// Harness detectors + respond() layer, ported from legacy go-gate.mjs
// (isCodexPayload :2555-2558, codexDeny :2578-2585, respond agy branch
// :2607-2616, isAgy detection :3949). agy wins over Codex, as in legacy
// respond(). Claude/Codex-allow output stays silent; Claude deny stderr
// stays byte-identical to the pre-port strings.
export function isAgyPayload(input) {
  return !!(input?.toolCall || input?.conversationId || input?.artifactDirectoryPath || input?.workspacePaths);
}

export function isCodexPayload(input) {
  return !!input && typeof input === 'object' && !!input.turn_id &&
    ((typeof input.transcript_path === 'string' && input.transcript_path.includes('.codex')) || typeof input.permission_mode === 'string');
}

function agyAllowResult() {
  return { code: 0, stdout: `${JSON.stringify({ decision: 'allow' })}\n`, stderr: '' };
}

function agyDenyResult(reason, command = '') {
  return {
    code: 0,
    stdout: `${JSON.stringify({ decision: 'deny', reason: `[MECHANICAL GO-GATE BLOCKED] Der Befehl "${String(command ?? '').slice(0, 100)}" wurde blockiert. Er erfordert ein frisches, isoliertes "GO" als letzte Benutzereingabe. ${reason}` })}\n`,
    stderr: '',
  };
}

// Codex honours exactly this deny shape (plus exit 2 + stderr); any other
// stdout field marks the hook failed and the tool call runs (legacy :2578).
export function codexDenyResult(reason) {
  const r = `[MECHANICAL GO-GATE BLOCKED] ${reason}`;
  return {
    code: 2,
    stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: r } })}\n`,
    stderr: `${r}\n`,
  };
}

async function runHook(input) {
  const isAgy = isAgyPayload(input);
  const isCodex = !isAgy && isCodexPayload(input);
  const allow = () => (isAgy ? agyAllowResult() : { code: 0, stdout: '', stderr: '' });
  const deny = (reason, command = '') => (isAgy
    ? agyDenyResult(reason, command)
    : isCodex
      ? codexDenyResult(reason)
      : { code: 2, stdout: '', stderr: `Blocked by go-gate: ${reason}\n` });

  // File-writing tools carry content, never a command (legacy early-allow).
  if (/^(?:write|edit|multiedit|notebookedit|apply_patch|patch|create|str_replace\w*)$/i.test(String(input?.tool_name ?? ''))) {
    return allow();
  }
  const extracted = extractCommand(input);
  if (extracted.unusable) {
    return deny(extracted.opaque ? 'Codex exec code with a non-literal exec_command; type GO' : 'command in hook input is not a string; the gate cannot read it (ask for GO)');
  }
  const command = extracted.command;

  if (!command || typeof command !== 'string') {
    return allow();
  }

  // Fast local pre-filter: nothing guarded, no daemon, no failure mode. Off is read from disk, before the daemon.
  const ctx = {
    sessionId: input?.session_id,
    conversationId: isAgy ? input?.conversationId : undefined,
    transcriptPath: input?.transcript_path || input?.transcriptPath,
  };
  const verdict = await judge(command, ctx);
  if (!verdict || verdict.off) {
    return allow();
  }
  if (verdict.deny) {
    return deny(verdict.deny, command);
  }

  // Only guarded commands need the daemon; fail closed without it.
  if (!(await ensureDaemonRunning())) {
    return deny('gate daemon unreachable (tried the persisted port and a fresh start) — failing closed for a guarded command', command);
  }

  let result;
  try {
    const res = await fetch(`${daemonUrl()}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command,
        ...ctx,
        cwd: process.cwd(),
      }),
      signal: AbortSignal.timeout(HOOK_TIMEOUTS.checkMs),
    });
    result = await res.json();
  } catch (e) {
    return deny(`gate daemon unreachable (${e.message}) — failing closed for a guarded command`, command);
  }

  if (!result.allow) {
    return deny(result.reason, command);
  }

  return allow();
}

// ──────────────────────────────────────────────────────────────
// MODS COMPATIBILITY — Legacy API Support
// ──────────────────────────────────────────────────────────────
async function modsCheck(command, transcriptPath, sessionId) {
  const verdict = await judge(command || '', { transcriptPath, sessionId });
  if (verdict?.deny) {
    return { blocked: true, reason: verdict.deny, patterns: DENY_PATTERNS.map(p => p.source), mode: 'simple', grants: [], tokens: [] };
  }
  if (!verdict || verdict.off) {
    return { blocked: false, reason: '', patterns: DENY_PATTERNS.map(p => p.source), mode: 'simple', grants: [], tokens: [] };
  }
  if (!(await ensureDaemonRunning())) {
    return { blocked: true, reason: 'go-gate daemon unreachable', patterns: DENY_PATTERNS.map(p => p.source), mode: 'simple', grants: [], tokens: [] };
  }
  try {
    const res = await fetch(`${daemonUrl()}/mods/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, transcriptPath, sessionId }),
      signal: AbortSignal.timeout(HOOK_TIMEOUTS.checkMs),
    });
    return await res.json();
  } catch (e) {
    return { blocked: true, reason: `go-gate daemon unreachable: ${e.message}`, patterns: DENY_PATTERNS.map(p => p.source), mode: 'simple', grants: [], tokens: [] };
  }
}

// ──────────────────────────────────────────────────────────────
// ENTRY POINTS
// ──────────────────────────────────────────────────────────────

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

// Direct script execution (Claude Code hook)
if (isMain()) {
  (async () => {
    try {
      const raw = await readStdinBounded();
      let input;
      try {
        // Legacy :3932-3941: a null (incomplete) payload or unparseable
        // input denies on every path at once — agy deny JSON on stdout
        // plus stderr + exit 2 — because the harness is unknown here.
        if (raw === null) throw new Error('no complete payload on stdin (timeout or read error)');
        input = raw ? JSON.parse(raw) : {};
      } catch (e) {
        const reason = `could not parse hook input: ${e.message}`;
        process.stdout.write(`${JSON.stringify({ decision: 'deny', reason: `[MECHANICAL GO-GATE BLOCKED] ${reason}` })}\n`);
        process.stderr.write(`Blocked by go-gate hook: ${reason}\n`);
        process.exit(2);
      }
      const result = await runHook(input);
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exit(result.code);
    } catch (e) {
      console.error('[go-gate-hook] Fatal:', e);
      process.exit(2);
    }
  })();
}

// Export for programmatic use (mods, tests, other harnesses)
export { runHook, modsCheck, ensureDaemonRunning, matchesDenyPattern, readDaemonPort, extractCommand };
