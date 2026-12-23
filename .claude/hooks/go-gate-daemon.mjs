#!/usr/bin/env node
/**
 * Go-Gate Daemon — Radikal einfache HTTP API für alle Harnesses
 * - 6 harte Patterns, 1 GO Override
 * - Mods-kompatibel via /mods/check Endpoint
 * - In-Memory Cache, keine State-Files
 * - Auto-Port-Detection mit Fallback (7799-7899)
 * - Persistiert Port in ~/.aos/go-gate-port.json
 */

import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_PORT = 7799;
const MAX_PORT = 7899;
const HOST = '127.0.0.1';
const PORT_FILE = join(homedir(), '.aos', 'go-gate-port.json');

// ──────────────────────────────────────────────────────────────
// 6 HARTE PATTERNS — NUR DIESE BLOCKEN
// ──────────────────────────────────────────────────────────────
const DENY_PATTERNS = [
  // 1. git push (any remote)
  /\bgit\s+push\b/i,
  // 2. npm publish / version
  /\bnpm\s+(publish|version)\b/i,
  // 3. rm -rf $HOME / ~ / $HOME/*
  /rm\s+.*(-r|--recursive|-rf|-fr)\s+.*(\$HOME|\$HOME[\\/]|~[\\/]|~["']?\s|%USERPROFILE%[\\/]?|(?:[A-Za-z]:)?[\\/]Users[\\/]|(?:[A-Za-z]:)?[\\/]home[\\/])/i,
  // 4. find $HOME -delete
  /find\s+(\$HOME|\$HOME[\\/]|~[\\/]|~["']?\s|%USERPROFILE%[\\/]?|(?:[A-Za-z]:)?[\\/]Users[\\/]|(?:[A-Za-z]:)?[\\/]home[\\/]).*\-delete/i,
  // 5. git clean -fdx (cwd = $HOME)
  /git\s+clean\s+.*-fdx/i,
  // 6. gh pr merge / gh release create
  /\bgh\s+(pr\s+merge|release\s+create)\b/i,
];

// go-gate.mjs owns modes, profile and store rules; see loadGate in go-gate-hook.mjs. Absent: the gate counts as on.
let gate = null;
for (const url of [new URL('./go-gate.mjs', import.meta.url), ...['.claude/hooks', '.aos/bin'].map((d) => pathToFileURL(join(homedir(), d, 'go-gate.mjs')))]) {
  try { gate = await import(url.href); break; } catch { /* next */ }
}

// ──────────────────────────────────────────────────────────────
// IN-MEMORY STATE
// ──────────────────────────────────────────────────────────────
const transcriptCache = new Map(); // path -> {mtime, lines}
const patternCache = new Map();    // command -> boolean (deny?)
const homeDir = homedir();

function normalizeCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return '';
  return cmd.trim()
    .replace(/\$HOME/g, homeDir)
    .replace(/~/g, homeDir);
}

function checkPatterns(command) {
  const norm = normalizeCommand(command);
  const cached = patternCache.get(norm);
  if (cached !== undefined) return cached;

  const denied = DENY_PATTERNS.some(p => p.test(norm));
  patternCache.set(norm, denied);
  if (patternCache.size > 10000) patternCache.clear(); // Prevent memory leak
  return denied;
}

// ──────────────────────────────────────────────────────────────
// TRANSCRIPT CACHE — GO CHECK
// ──────────────────────────────────────────────────────────────
function getTranscriptLines(transcriptPath) {
  let mtimeMs = null;
  try {
    mtimeMs = statSync(transcriptPath).mtime.getTime();
  } catch { /* file not found */ }

  const cached = transcriptCache.get(transcriptPath);
  if (cached && mtimeMs !== null && cached.mtime === mtimeMs) {
    return cached.lines;
  }

  try {
    const content = readFileSync(transcriptPath, 'utf8');
    const lines = content.trim().split('\n').filter(l => l.trim());
    // Store the real stat mtime so the comparison above can ever hit
    // (Date.now() never equals a file mtime — the cache was write-only).
    transcriptCache.set(transcriptPath, { mtime: mtimeMs ?? Date.now(), lines });
    if (transcriptCache.size > 1000) transcriptCache.clear();
    return lines;
  } catch {
    return [];
  }
}

// Ported from legacy go-gate.mjs extractAgyText/lastUserText (agy + Claude shapes).
function extractAgyText(rawContent) {
  if (!rawContent || typeof rawContent !== 'string') return '';
  const text = rawContent.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '').replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '');
  if (!/<USER_REQUEST>/i.test(text)) return text.trim();
  if ((text.match(/<USER_REQUEST>/gi) || []).length > 1 || (text.match(/<\/USER_REQUEST>/gi) || []).length > 1) return '';
  const m = /^\s*<USER_REQUEST>([\s\S]*)<\/USER_REQUEST>\s*$/i.exec(text);
  return m ? m[1].trim() : text.trim();
}

function extractClaudeText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && !/^\s*<system-reminder>[\s\S]*<\/system-reminder>\s*$/.test(b.text))
      .map((b) => b.text)
      .join('\n');
  }
  return '';
}

// ──────────────────────────────────────────────────────────────
// HUMAN-EVIDENCE GATE — ported from legacy go-gate.mjs
// (SCHEDULED_KEYS/hasSchedulerMark :2677-2683, isDesktopTyped :2686,
// queuedPrompt :2689-2695, isHumanEntry :2696-2707,
// isStrictHumanEntry :2708-2709; deciding rule from lastUserText
// :3640-3666 + lastUserMessageIsGo :3616-3621). Meta, tool-result,
// scheduler, SDK and peer entries must not count as a human GO.
// ──────────────────────────────────────────────────────────────
const SCHEDULED_KEYS = new Set(["scheduledTaskId", "scheduledFireId", "wakeupSource", "scheduleId", "cronId", "loopId", "scheduled", "scheduledTask", "cronTask", "loopTask"]);
const SCHEDULED_VALUE = /schedul|wakeup|cron|loop/i;
const hasSchedulerMark = (o, depth = 0) => {
  if (!o || typeof o !== "object" || depth > 4) return false;
  return Object.entries(o).some(([k, v]) => SCHEDULED_KEYS.has(k) || (depth > 0 && typeof v === "string" && SCHEDULED_VALUE.test(v)) ||
    ((k === "origin" || depth > 0) && hasSchedulerMark(v, depth + 1)));
};
const isDesktopTyped = (e) => e.promptSource === "sdk" && ["claude-desktop", "t3-code"].includes(e.entrypoint) && e.origin?.kind === "human" && e.turnOrigin === "human";

// A prompt typed while Claude is still working is recorded as an attachment
// entry (attachment.type "queued_command", commandMode "prompt") carrying
// its own human origin; it decides over any stale earlier GO.
function queuedPrompt(e) {
  const a = e?.type === "attachment" ? e.attachment : null;
  if (!a || a.type !== "queued_command" || a.commandMode !== "prompt" || typeof a.prompt !== "string") return null;
  if (e.isSidechain === true) return null;
  const human = a.origin?.kind === "human" && !hasSchedulerMark(e);
  return { text: a.prompt.trim(), uuid: a.source_uuid ?? e.uuid ?? null, ts: Date.parse(a.timestamp ?? e.timestamp), human };
}

function isHumanEntry(e) {
  if (!e || typeof e !== "object") return false;
  if (e.type === "USER_INPUT" || e.source === "USER_EXPLICIT") return true; // Antigravity: no origin info exists
  if (e.type !== "user" && e.role !== "user") return false;
  if (e.isSidechain === true || e.isMeta === true || e.isCompactSummary === true || e.isVisibleInTranscriptOnly === true) return false;
  if (e.sourceToolUseID || e.toolUseResult !== undefined) return false;
  if (hasSchedulerMark(e)) return false;
  if (e.origin !== undefined && (!e.origin || typeof e.origin !== "object")) return false;
  if (e.turnOrigin !== undefined && e.turnOrigin !== "human") return false;
  if (e.origin !== undefined) return e.origin.kind === "human" && ([undefined, "typed", "queued"].includes(e.promptSource) || isDesktopTyped(e));
  return e.promptSource === undefined || e.promptSource === "typed";
}

const isStrictHumanEntry = (e) =>
  isHumanEntry(e) && e.type === "user" && (e.origin?.kind === "human" || (e.origin === undefined && e.promptSource === "typed"));

function anyOrigin(lines) {
  for (const line of lines) {
    if (!line.includes('"origin"')) continue;
    try {
      const e = JSON.parse(line);
      if (e && e.origin !== undefined) return true;
    } catch { /* ignore malformed */ }
  }
  return false;
}

// 'go', 'unproven' (reads GO, but nothing proves a human typed it) or 'none'.
const goState = (text, human, entry) => (text.trim().toLowerCase() !== 'go' ? 'none' : human || gate?.appConfirmsHuman?.(entry, text.trim()) ? 'go' : 'unproven');

function lastGo(transcriptPath) {
  const lines = getTranscriptLines(transcriptPath);
  // Only the LAST user message counts (legacy lastUserText): scan from the
  // end; the first deciding entry returns human && literal "GO". A
  // non-human deciding entry (peer/SDK/meta/scheduler) closes the gate
  // instead of falling through to a stale earlier GO. Entries without
  // text (tool results) do not decide.
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const msg = JSON.parse(lines[i]);
      // 1. Antigravity transcript entries (legacy case 1).
      if (msg.type === 'USER_INPUT' || msg.source === 'USER_EXPLICIT') {
        const text = extractAgyText(msg.content);
        if (!text) continue;
        return goState(text, true);
      }
      // 2. Prompt queued while a turn was running (legacy case 2).
      const q = queuedPrompt(msg);
      if (q) {
        if (!q.text) continue;
        return goState(q.text, q.human, msg);
      }
      // 3. Claude shape, incl. role:"user" / entry.content variants (legacy case 3).
      if (msg.type === 'user' || msg.role === 'user') {
        if (msg.isSidechain === true) continue;
        const content = msg.message?.content ?? msg.content;
        const text = extractClaudeText(content).trim();
        if (!text) continue;
        // Adaptive, as legacy: once any entry carries `origin`, the last
        // entry needs strict human evidence; the lenient rule stays only
        // for transcripts with no origin anywhere.
        const strictNeeded = msg.origin !== undefined || anyOrigin(lines);
        const human = strictNeeded ? isStrictHumanEntry(msg) : isHumanEntry(msg);
        return goState(text, human, msg);
      }
    } catch { /* ignore malformed */ }
  }
  return 'none';
}

// ──────────────────────────────────────────────────────────────
// MAIN CHECK LOGIC
// ──────────────────────────────────────────────────────────────
function checkGate(command, transcriptPath, ids = {}) {
  const normCmd = normalizeCommand(command);

  const storeReason = gate?.gateStoreReason?.(command);
  if (storeReason) return { allow: false, reason: storeReason };
  
  // 1. Pattern Check
  if (!checkPatterns(normCmd) && !gate?.neverGrantable?.(command)) {
    return { allow: true, reason: '' };
  }

  // Gate off (profile or this session's `gogate off`): nothing to prove.
  if (gate?.gateOff?.({ command, transcriptPath, ...ids })) {
    return { allow: true, reason: '' };
  }

  // 2. GO Check (only if pattern matched)
  if (!transcriptPath) {
    return { allow: false, reason: 'No transcript path provided — cannot verify GO' };
  }

  const go = lastGo(transcriptPath);
  if (go === 'go') {
    return { allow: true, reason: '' };
  }

  const line = command.trim().split('\n')[0];
  const short = line.length > 100 || line !== command.trim() ? `${line.slice(0, 100)}...` : line;
  if (go === 'unproven' && gate?.GO_UNPROVEN) return { allow: false, reason: `Blocked: "${short}". ${gate.GO_UNPROVEN}` };
  return { allow: false, reason: `Blocked: "${short}" requires a fresh, literal "GO" as your last message` };
}

// ──────────────────────────────────────────────────────────────
// MODS API — für Mods-Kompatibilität
// ──────────────────────────────────────────────────────────────
function modsCheck(command, transcriptPath, ids) {
  const result = checkGate(command, transcriptPath, ids);
  return {
    blocked: !result.allow,
    reason: result.reason,
    patterns: DENY_PATTERNS.map(p => p.source),
    // Legacy compatibility
    mode: 'simple',
    grants: [],
    tokens: [],
  };
}

// ──────────────────────────────────────────────────────────────
// HTTP SERVER
// ──────────────────────────────────────────────────────────────
const server = createServer(async (req, res) => {
  // CORS for local tools
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204); return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  
  if (req.method === 'POST' && url.pathname === '/check') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { command, transcriptPath, sessionId, conversationId } = JSON.parse(body);
        const result = checkGate(command, transcriptPath, { sessionId, conversationId });
        res.writeHead(result.allow ? 200 : 403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ allow: result.allow, reason: result.reason }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ allow: false, reason: `Invalid request: ${e.message}` }));
      }
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/mods/check') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { command, transcriptPath, sessionId, conversationId } = JSON.parse(body);
        const result = modsCheck(command, transcriptPath, { sessionId, conversationId });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ blocked: true, reason: `Invalid request: ${e.message}` }));
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      status: 'ok', 
      uptime: process.uptime(),
      cache: { patterns: patternCache.size, transcripts: transcriptCache.size }
    }));
    return;
  }

  res.writeHead(404); res.end('Not Found');
});

// ──────────────────────────────────────────────────────────────
// PORT DETECTION & PERSISTENCE
// ──────────────────────────────────────────────────────────────

function readPersistedPort() {
  try {
    if (existsSync(PORT_FILE)) {
      const content = readFileSync(PORT_FILE, 'utf8');
      const data = JSON.parse(content);
      if (data.port && data.port >= 7799 && data.port <= 7899) {
        return data.port;
      }
    }
  } catch { /* ignore */ }
  return null;
}

function writePersistedPort(port) {
  try {
    mkdirSync(join(homedir(), '.aos'), { recursive: true });
    writeFileSync(PORT_FILE, JSON.stringify({ port, updatedAt: new Date().toISOString() }), { mode: 0o600 });
  } catch (e) {
    console.error('[go-gate-daemon] Could not persist port:', e.message);
  }
}

async function findFreePort(start = 7799, max = 7899) {
  for (let port = start; port <= max; port++) {
    try {
      await new Promise((resolve, reject) => {
        const server = createServer();
        server.once('error', reject);
        server.once('listening', () => { server.close(); resolve(port); });
        server.listen(port, '127.0.0.1');
      });
      return port;
    } catch { /* port busy, try next */ }
  }
  throw new Error('No free port in range 7799-7899');
}

const answers = async (port) => {
  try { return (await (await fetch(`http://${HOST}:${port}/health`, { signal: AbortSignal.timeout(5000) })).json()).status === 'ok'; } catch { return false; }
};

async function determinePort() {
  // 1. Check CLI arg (--port=XXXX)
  const portArg = process.argv.find(a => a.startsWith('--port='));
  if (portArg) {
    const port = parseInt(portArg.split('=')[1], 10);
    if (!isNaN(port) && port >= 7799 && port <= 7899) return port;
  }

  // 2. Check persisted port file
  const persisted = readPersistedPort();
  if (persisted) {
    // Verify it's still free
    try {
      await new Promise((resolve, reject) => {
        const server = createServer();
        server.once('error', reject);
        server.once('listening', () => { server.close(); resolve(); });
        server.listen(persisted, '127.0.0.1');
      });
      return persisted;
    } catch {
      // Started by a hook because the running daemon was slow, not dead (busy machine): leave it the port and go,
      // otherwise every slow moment adds a process. A service keeps going, its manager would restart it for ever.
      if (process.argv.includes('--on-demand') && await answers(persisted)) process.exit(0);
    }
  }

  // 3. Find free port in range
  return findFreePort(7799, 7899);
}

// ──────────────────────────────────────────────────────────────
// START
// ──────────────────────────────────────────────────────────────
async function start() {
  const port = await determinePort();
  writePersistedPort(port);
  
  server.listen(port, HOST, () => {
    console.error(`[go-gate-daemon] Listening on http://${HOST}:${port}`);
    console.error(`[go-gate-daemon] Endpoints: POST /check, POST /mods/check, GET /health`);
    console.error(`[go-gate-daemon] 6 deny patterns loaded`);
  });
}

start().catch(e => {
  console.error('[go-gate-daemon] Failed to start:', e);
  process.exit(1);
});

process.on('SIGTERM', () => {
  console.error('[go-gate-daemon] Shutting down...');
  server.close(() => process.exit(0));
});

process.on('uncaughtException', (e) => {
  console.error('[go-gate-daemon] Uncaught:', e);
});