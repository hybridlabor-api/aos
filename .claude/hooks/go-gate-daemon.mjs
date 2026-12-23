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
import { readFileSync, openSync, readSync, fstatSync, closeSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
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
const TAIL_CHUNK_BYTES = 256 * 1024;
const FINGERPRINT_BYTES = 64;
const TIMING_WINDOW = 20;
const SLOW_CHECK_MS = 500;
const LOG_TIMING = process.env.AOS_GOGATE_TIMING === '1';
const ORIGIN_NEEDLE = Buffer.from('"origin"');
const TIMING_KEYS = ['statMs', 'readMs', 'scanMs', 'anyOriginMs', 'appDbMs', 'totalMs'];
const timingSamples = []; // ring buffer (last TIMING_WINDOW checks), numeric ms only

const transcriptCache = new Map(); // path -> {ino, size, mtimeMs, ctimeMs, scannedSize, hasOrigin, headFp, tailFp}
const patternCache = new Map();    // command -> boolean (deny?)

const roundMs = (n) => Math.round(n * 100) / 100;
const newTimings = () => ({ statMs: 0, readMs: 0, scanMs: 0, anyOriginMs: 0, appDbMs: 0, totalMs: 0 });

function recordTiming(t) {
  const sample = {
    statMs: roundMs(t.statMs),
    readMs: roundMs(t.readMs),
    scanMs: roundMs(t.scanMs),
    anyOriginMs: roundMs(t.anyOriginMs),
    appDbMs: roundMs(t.appDbMs),
    totalMs: roundMs(t.totalMs),
  };
  timingSamples.push(sample);
  if (timingSamples.length > TIMING_WINDOW) timingSamples.shift();
  if (LOG_TIMING || sample.totalMs > SLOW_CHECK_MS) {
    const label = sample.totalMs > SLOW_CHECK_MS ? 'Slow /check' : 'Timing /check';
    console.error(`[go-gate-daemon] ${label}: totalMs=${sample.totalMs} statMs=${sample.statMs} readMs=${sample.readMs} scanMs=${sample.scanMs} anyOriginMs=${sample.anyOriginMs} appDbMs=${sample.appDbMs}`);
  }
}

function summarizeTimings() {
  const count = timingSamples.length;
  if (!count) return { count: 0, last: null, avg: null, max: null, recent: [] };
  const avg = {};
  const max = {};
  for (const k of TIMING_KEYS) {
    let sum = 0;
    let hi = 0;
    for (const s of timingSamples) {
      sum += s[k];
      if (s[k] > hi) hi = s[k];
    }
    avg[k] = roundMs(sum / count);
    max[k] = roundMs(hi);
  }
  return { count, last: timingSamples[count - 1], avg, max, recent: [...timingSamples] };
}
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
// TRANSCRIPT TAIL READER & ORIGIN CACHE — GO CHECK
// ──────────────────────────────────────────────────────────────
function fingerprintAt(fd, offset, len) {
  if (len <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(len);
  const n = readSync(fd, buf, 0, len, offset);
  return n === len ? buf : buf.subarray(0, n);
}

function fingerprintsMatch(fd, cached) {
  if (cached.scannedSize === 0) return true;
  const headLen = Math.min(FINGERPRINT_BYTES, cached.scannedSize);
  const tailStart = Math.max(0, cached.scannedSize - FINGERPRINT_BYTES);
  const tailLen = cached.scannedSize - tailStart;
  return fingerprintAt(fd, 0, headLen).equals(cached.headFp)
    && fingerprintAt(fd, tailStart, tailLen).equals(cached.tailFp);
}

function storeOriginCache(transcriptPath, fd, st, scannedSize, hasOrigin) {
  const headLen = Math.min(FINGERPRINT_BYTES, scannedSize);
  const tailStart = Math.max(0, scannedSize - FINGERPRINT_BYTES);
  const tailLen = scannedSize - tailStart;
  transcriptCache.set(transcriptPath, {
    ino: st.ino,
    size: st.size,
    mtimeMs: st.mtimeMs,
    ctimeMs: st.ctimeMs,
    scannedSize,
    hasOrigin,
    headFp: fingerprintAt(fd, 0, headLen),
    tailFp: fingerprintAt(fd, tailStart, tailLen),
  });
  if (transcriptCache.size > 1000) transcriptCache.clear();
}

function lineHasOrigin(buf) {
  if (!buf.length || !buf.includes(ORIGIN_NEEDLE)) return false;
  try {
    const e = JSON.parse(buf.toString('utf8'));
    return !!(e && e.origin !== undefined);
  } catch { return false; }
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

function anyOriginFromFd(fd, st, transcriptPath, timings) {
  const t0 = performance.now();
  try {
    const cached = transcriptCache.get(transcriptPath);
    const sameFile = cached && cached.ino === st.ino;
    const unchanged = sameFile && cached.size === st.size && cached.mtimeMs === st.mtimeMs && cached.ctimeMs === st.ctimeMs;

    // Sticky true: once origin exists in an unchanged/appended prefix, strict mode holds.
    if (sameFile && cached.hasOrigin === true && st.size >= cached.size && (unchanged || fingerprintsMatch(fd, cached))) {
      return true;
    }
    // Reuse cached false only for large unchanged files; small files rescan quickly
    // so same-size, same-ms in-place rewrites never serve a stale lenient decision.
    if (unchanged && cached.hasOrigin === false && st.size > TAIL_CHUNK_BYTES && cached.scannedSize === st.size) {
      return false;
    }

    let scanFrom = 0;
    if (sameFile && cached.hasOrigin === false && st.size > cached.size && cached.scannedSize <= st.size && fingerprintsMatch(fd, cached)) {
      scanFrom = cached.scannedSize;
    }

    const buf = Buffer.allocUnsafe(TAIL_CHUNK_BYTES);
    let pos = scanFrom;
    let completeOffset = scanFrom;
    let parts = [];
    while (pos < st.size) {
      const toRead = Math.min(TAIL_CHUNK_BYTES, st.size - pos);
      const n = readSync(fd, buf, 0, toRead, pos);
      if (n <= 0) break;
      const chunk = buf.subarray(0, n);
      let start = 0;
      for (let i; (i = chunk.indexOf(10, start)) !== -1; start = i + 1) {
        const piece = chunk.subarray(start, i);
        const lineBuf = parts.length ? Buffer.concat([...parts, piece]) : piece;
        parts = [];
        completeOffset = pos + i + 1;
        if (lineHasOrigin(lineBuf)) {
          storeOriginCache(transcriptPath, fd, st, completeOffset, true);
          return true;
        }
      }
      if (start < n) parts.push(Buffer.from(chunk.subarray(start)));
      pos += n;
    }
    if (parts.length) {
      const tailBuf = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      if (lineHasOrigin(tailBuf)) {
        storeOriginCache(transcriptPath, fd, st, st.size, true);
        return true;
      }
    }
    storeOriginCache(transcriptPath, fd, st, completeOffset, false);
    return false;
  } finally {
    if (timings) timings.anyOriginMs += performance.now() - t0;
  }
}

// 'go', 'unproven' (reads GO, but nothing proves a human typed it) or 'none'.
const goState = (text, human, entry, timings) => {
  if (text.trim().toLowerCase() !== 'go') return 'none';
  if (human) return 'go';
  const t0 = performance.now();
  const confirmed = !!gate?.appConfirmsHuman?.(entry, text.trim());
  if (timings) timings.appDbMs += performance.now() - t0;
  return confirmed ? 'go' : 'unproven';
};

function evalTranscriptLine(lineBuf, fd, st, transcriptPath, timings) {
  const line = lineBuf.toString('utf8');
  if (!line.trim()) return null;
  let msg;
  try { msg = JSON.parse(line); } catch { return null; }
  if (!msg || typeof msg !== 'object') return null;
  // 1. Antigravity transcript entries (legacy case 1).
  if (msg.type === 'USER_INPUT' || msg.source === 'USER_EXPLICIT') {
    const text = extractAgyText(msg.content);
    if (!text) return null;
    return goState(text, true, msg, timings);
  }
  // 2. Prompt queued while a turn was running (legacy case 2).
  const q = queuedPrompt(msg);
  if (q) {
    if (!q.text) return null;
    return goState(q.text, q.human, msg, timings);
  }
  // 3. Claude shape, incl. role:"user" / entry.content variants (legacy case 3).
  if (msg.type === 'user' || msg.role === 'user') {
    if (msg.isSidechain === true) return null;
    const content = msg.message?.content ?? msg.content;
    const text = extractClaudeText(content).trim();
    if (!text) return null;
    // Adaptive, as legacy: once any entry carries `origin`, the last
    // entry needs strict human evidence; the lenient rule stays only
    // for transcripts with no origin anywhere.
    const strictNeeded = msg.origin !== undefined || anyOriginFromFd(fd, st, transcriptPath, timings);
    const human = strictNeeded ? isStrictHumanEntry(msg) : isHumanEntry(msg);
    return goState(text, human, msg, timings);
  }
  return null;
}

function lastGo(transcriptPath, timings) {
  // Only the LAST user message counts (legacy lastUserText): read backwards in
  // TAIL_CHUNK_BYTES windows from EOF (splitting on 0x0a bytes before UTF-8
  // decode); the first deciding entry returns human && literal "GO". A
  // non-human deciding entry (peer/SDK/meta/scheduler) closes the gate instead
  // of falling through to a stale earlier GO. Entries without text do not decide.
  let fd = null;
  try {
    const tStat = performance.now();
    fd = openSync(transcriptPath, 'r');
    const st = fstatSync(fd);
    if (timings) timings.statMs += performance.now() - tStat;
    if (!st.isFile()) return 'none';

    let pos = st.size;
    let parts = [];
    while (pos > 0) {
      const len = Math.min(TAIL_CHUNK_BYTES, pos);
      pos -= len;
      const b = Buffer.allocUnsafe(len);
      const tRead = performance.now();
      const n = readSync(fd, b, 0, len, pos);
      if (timings) timings.readMs += performance.now() - tRead;
      if (n <= 0) break;
      const chunk = n === len ? b : b.subarray(0, n);
      let end = chunk.length;
      const tScan = performance.now();
      const originBefore = timings ? timings.anyOriginMs : 0;
      const dbBefore = timings ? timings.appDbMs : 0;
      let verdict = null;
      for (let i; end > 0 && (i = chunk.lastIndexOf(10, end - 1)) !== -1; end = i) {
        const piece = chunk.subarray(i + 1, end);
        const lineBuf = parts.length ? Buffer.concat([piece, ...parts]) : piece;
        parts = [];
        verdict = evalTranscriptLine(lineBuf, fd, st, transcriptPath, timings);
        if (verdict !== null) break;
      }
      if (verdict === null && end > 0) {
        parts.unshift(Buffer.from(chunk.subarray(0, end)));
      }
      if (timings) {
        const sub = (timings.anyOriginMs - originBefore) + (timings.appDbMs - dbBefore);
        timings.scanMs += Math.max(0, (performance.now() - tScan) - sub);
      }
      if (verdict !== null) return verdict;
    }
    if (parts.length) {
      const tScan = performance.now();
      const originBefore = timings ? timings.anyOriginMs : 0;
      const dbBefore = timings ? timings.appDbMs : 0;
      const lineBuf = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      const verdict = evalTranscriptLine(lineBuf, fd, st, transcriptPath, timings);
      if (timings) {
        const sub = (timings.anyOriginMs - originBefore) + (timings.appDbMs - dbBefore);
        timings.scanMs += Math.max(0, (performance.now() - tScan) - sub);
      }
      if (verdict !== null) return verdict;
    }
    return 'none';
  } catch {
    transcriptCache.delete(transcriptPath);
    return 'none';
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* already closed */ }
    }
  }
}

// ──────────────────────────────────────────────────────────────
// MAIN CHECK LOGIC
// ──────────────────────────────────────────────────────────────
function checkGate(command, transcriptPath, ids = {}, timings = null) {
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

  const go = lastGo(transcriptPath, timings);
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
      const timings = newTimings();
      const tTotal = performance.now();
      try {
        const { command, transcriptPath, sessionId, conversationId } = JSON.parse(body);
        const result = checkGate(command, transcriptPath, { sessionId, conversationId }, timings);
        res.writeHead(result.allow ? 200 : 403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ allow: result.allow, reason: result.reason }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ allow: false, reason: `Invalid request: ${e.message}` }));
      } finally {
        timings.totalMs = performance.now() - tTotal;
        recordTiming(timings);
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
      cache: { patterns: patternCache.size, transcripts: transcriptCache.size },
      timings: summarizeTimings(),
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