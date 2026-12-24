#!/usr/bin/env node
// aos-hook-version: 1
// Injects the "Destructive Actions" and "Tool routing (automatic)" blocks once per session (first prompt),
// and again after /clear or compaction (SessionStart source clear/compact drops the session marker). Text comes from lib/destructive-rules.js and
// lib/routing-rules.js (shared sources): the repo copies when run from a checkout, else
// ~/.agents/lib (the installer puts them there). Output shapes are the ones memb-inject.mjs
// already uses: hookSpecificOutput.additionalContext (Claude Code, Codex), injectSteps (agy).
// Bounded I/O: reads stdin with a timeout so it never hangs if the parent stream stays open.
// Skipped when a file this harness really loads already holds both blocks. A prompt that talks about a plan also gets a
// plan-canvas reminder, and Claude's ExitPlanMode is sent back once when the plan is not on the canvas.
// Fails open: any error prints nothing and exits 0; it never blocks a prompt.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STARTS = ['<!-- aos:destructive-actions:start -->', '<!-- aos:routing:start -->'];

const readText = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

// Claude Code reads CLAUDE.md files and what they pull in with `@path`; a plain link to AGENTS.md loads nothing.
function claudeText(file, home, depth = 0) {
  const text = readText(file);
  if (!text || depth >= 4) return text;
  const imports = [...text.matchAll(/(?:^|\s)@((?:~\/|\.{0,2}\/)?[\w./-]+\.md)\b/g)]
    .map((m) => (m[1].startsWith('~/') ? path.join(home, m[1].slice(2)) : path.resolve(path.dirname(file), m[1])));
  return [text, ...imports.map((f) => claudeText(f, home, depth + 1))].join('\n');
}

const upwards = (dir) => {
  const out = [];
  for (let cur = path.resolve(dir); ; cur = path.dirname(cur)) { out.push(cur); if (cur === path.dirname(cur)) return out; }
};

// The instruction texts this harness itself loads for the session. Only these make the injection redundant.
function loadedTexts(eventData, home, harness) {
  const dirs = Array.isArray(eventData?.workspacePaths) && eventData.workspacePaths.length ? eventData.workspacePaths : [eventData?.cwd];
  const walks = dirs.filter(Boolean).map(upwards);
  if (harness === 'claude') {
    const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    return [path.join(configDir, 'CLAUDE.md'), ...walks.flat().flatMap((d) => [path.join(d, 'CLAUDE.md'), path.join(d, 'CLAUDE.local.md'), path.join(d, '.claude', 'CLAUDE.md')])]
      .map((f) => claudeText(f, home));
  }
  // Codex and agy: from the working directory up to the project root; without a project only the directory itself.
  const project = walks.flatMap((w) => { const root = w.findIndex((d) => existsSync(path.join(d, '.git'))); return w.slice(0, root + 1 || 1); });
  const names = harness === 'agy' ? ['AGENTS.md', 'GEMINI.md', 'RULES.md'] : ['AGENTS.md', 'AGENTS.override.md'];
  const global = harness === 'agy'
    ? [path.join(home, '.gemini', 'GEMINI.md'), path.join(home, '.gemini', 'RULES.md')]
    : [path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'AGENTS.md')];
  return [...global, ...project.flatMap((d) => names.map((n) => path.join(d, n)))].map(readText);
}

const isAgyEvent = (e) => !e?.hook_event_name && (Array.isArray(e?.workspacePaths) || !!e?.conversationId);

export function harnessLoadsRules(eventData, homeDir = os.homedir(), harness = isAgyEvent(eventData) ? 'agy' : 'codex') {
  try {
    const text = loadedTexts(eventData, homeDir, harness).join('\n');
    return STARTS.every((s) => text.includes(s));
  } catch { return false; }
}

const PLAN_WORD = /(?<![\p{L}\p{N}_/.-])(?:plan|plane|planen|plans|planning|planung|pläne|plänen|roadmap)(?![\p{L}\p{N}_/-]|\.\w)/iu;
const PLAN_REMINDER = 'If this message asks for a plan or roadmap, or leads to one: put the plan in plan-canvas, not only in the chat. `aos-plan-canvas templates` lists the templates, `aos-plan-canvas new <template-id> <dir>` creates one, `aos-plan-canvas open <file|plan-dir> --await` opens it for review.';

// Task notifications and agent messages arrive as prompts too; only the user's own words count.
export function planReminder(prompt) {
  const text = typeof prompt === 'string' ? prompt.trimStart() : '';
  return !/^(?:<|\[(?:a2a|SYSTEM)\b)/i.test(text) && PLAN_WORD.test(text) ? PLAN_REMINDER : '';
}

const CANVAS_CALL = /"command":\s*"(?:[^"\\]|\\.)*aos-plan-canvas(?:\.\w+)?\s+(?:open|await)\b/;
const TRANSCRIPT_TAIL = 4 * 1024 * 1024;

function canvasUsed(file) {
  const fd = openSync(file, 'r');
  try {
    const { size } = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, TRANSCRIPT_TAIL));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    return CANVAS_CALL.test(buf.toString('utf8'));
  } finally { closeSync(fd); }
}

// Claude's ExitPlanMode: sent back once per session when no plan was opened on the canvas. Anything unknown passes.
function planGate(eventData, id, home = os.homedir()) {
  const pass = { code: 0, stdout: '', stderr: '' };
  const marker = `${id}.plan`;
  if (eventData.tool_name !== 'ExitPlanMode' || !id || rulesSeen(marker, home)) return pass;
  if (!existsSync(path.join(home, '.agents', 'skills', 'plan-canvas')) && !existsSync(path.join(home, '.claude', 'skills', 'plan-canvas'))) return pass;
  if (canvasUsed(eventData.transcript_path)) return pass;
  markRulesSeen(marker, home);
  if (!rulesSeen(marker, home)) return pass; // without a marker the plan would be sent back every time
  return { code: 2, stdout: '', stderr: 'This plan is not on plan-canvas yet. Open the plan file with `aos-plan-canvas open <plan file> --await` so the user can review it there, then call ExitPlanMode again. If the canvas cannot be used here, call ExitPlanMode again right away: this reminder comes once per session.\n' };
}

const MARKER_TTL_MS = 7 * 24 * 3600 * 1000;
const markerDir = (home) => path.join(home, '.aos', 'state', 'rules-seen');
const sessionKey = (e) => String(e?.session_id || e?.sessionId || e?.conversationId || '').replace(/[^\w.-]/g, '_').slice(0, 80);

export function rulesSeen(id, home = os.homedir()) {
  if (!id) return false;
  try { return existsSync(path.join(markerDir(home), id)); } catch { return false; }
}

export function markRulesSeen(id, home = os.homedir()) {
  if (!id) return;
  try {
    const dir = markerDir(home);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(dir, id), String(Date.now()));
    for (const f of readdirSync(dir)) {
      try { if (Date.now() - statSync(path.join(dir, f)).mtimeMs > MARKER_TTL_MS) unlinkSync(path.join(dir, f)); } catch {}
    }
  } catch { /* marker is best effort: without it the rules just repeat */ }
}

export function forgetRules(id, home = os.homedir()) {
  if (!id) return;
  try { unlinkSync(path.join(markerDir(home), id)); } catch {}
}

function loadBlock(name) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // here/../../lib is only trusted inside an AOS checkout (package.json names it), never from ~/.claude/hooks.
  const inCheckout = (() => { try { return JSON.parse(readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8')).name === '@hybridlabor-api/aos'; } catch { return false; } })();
  for (const p of [...(inCheckout ? [path.join(here, '..', '..', 'lib', name)] : []), path.join(os.homedir(), '.agents', 'lib', name)]) {
    if (!existsSync(p)) continue;
    try {
      const { BLOCK, START, END } = createRequire(import.meta.url)(p);
      return BLOCK.replace(START, '').replace(END, '').trim();
    } catch { /* try the next location */ }
  }
  return '';
}

export function rulesText() {
  const destructive = loadBlock('destructive-rules.js');
  const routing = loadBlock('routing-rules.js');
  if (!destructive && !routing) return '';
  return [destructive, routing].filter(Boolean).join('\n\n');
}

export function hookOutput(eventData, text) {
  if (!text) return null;
  return isAgyEvent(eventData)
    ? { injectSteps: [{ ephemeralMessage: text }] }
    : { hookSpecificOutput: { hookEventName: eventData.hook_event_name || 'UserPromptSubmit', additionalContext: text } };
}

async function readStdinBounded(maxMs = 100, maxBytes = 64 * 1024) {
  if (process.stdin.isTTY) return '';
  return new Promise((resolve) => {
    let buf = '';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(to);
      try { process.stdin.pause(); } catch {}
      resolve(buf);
    };
    const to = setTimeout(finish, maxMs);
    if (to.unref) to.unref();

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
      if (buf.length >= maxBytes) {
        finish();
      } else {
        try {
          JSON.parse(buf);
          finish();
        } catch {}
      }
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

// Hook body shared by the script entry and the in-process dispatcher (aos-hooks.mjs). Fails open.
export function hook(eventData, { harness } = {}) {
  try {
    eventData = eventData && typeof eventData === 'object' ? eventData : {};
    const id = sessionKey(eventData);
    if (eventData.hook_event_name === 'PreToolUse') return planGate(eventData, id);
    if (eventData.hook_event_name === 'SessionStart') {
      if (eventData.source === 'clear' || eventData.source === 'compact') forgetRules(id);
    } else {
      const rules = rulesSeen(id) || harnessLoadsRules(eventData, os.homedir(), harness) ? '' : rulesText();
      const out = hookOutput(eventData, [rules, planReminder(eventData.prompt)].filter(Boolean).join('\n\n'));
      if (rules) markRulesSeen(id);
      if (out) return { code: 0, stdout: JSON.stringify(out) + '\n', stderr: '' };
    }
  } catch { /* fail open */ }
  return { code: 0, stdout: '', stderr: '' };
}

const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  const safety = setTimeout(() => process.exit(0), 1000);
  if (safety.unref) safety.unref();

  let eventData = {};
  try {
    const raw = await readStdinBounded(100);
    eventData = raw ? (JSON.parse(raw) || {}) : {};
  } catch { /* no or bad stdin: still inject */ }
  const r = hook(eventData);
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  process.exit(r.code);
}
