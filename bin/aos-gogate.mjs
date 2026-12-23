#!/usr/bin/env node
// aos-gogate: read-only go-gate helper for every harness. It prints the status by running
// go-grant.mjs --status and prints preset texts; it never records a grant, mode or GO.
import '../lib/cli-help-guard.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PRESETS = [
  { name: 'release', text: 'gogate grant push-feature,github-write,merge,publish 2h' },
  { name: 'feature', text: 'gogate grant push-feature,github-write 2h' },
  { name: 'soft', text: 'gogate soft' },
  { name: 'hard', text: 'gogate hard' },
  { name: 'status', text: 'gogate status' },
];
const NAMES = PRESETS.map((p) => p.name).join(', ');

const USAGE = `aos-gogate: read-only go-gate helper
Usage:
  aos-gogate status [--session <id>] [--json]   status of one session, or of all without --session
  aos-gogate preset <name>             the exact text to type (${NAMES})
  aos-gogate presets                   all presets
Type a preset's text yourself as the whole message; this tool never records anything.`;

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), '.claude');

// The installer copies go-grant.mjs next to go-gate.mjs into every harness hook dir it wires
// (installer.js hook targets), so status works with any one of them installed, not only Claude.
const grantCandidates = () => [
  path.join(claudeDir(), 'hooks'),
  path.join(os.homedir(), '.codex', 'hooks'),
  path.join(os.homedir(), '.gemini', 'config', 'hooks'),
  path.join(os.homedir(), '.gemini', 'antigravity-cli', 'hooks'),
].map((d) => path.join(d, 'go-grant.mjs'));

function errorOutput(json, message, code) {
  if (json) console.log(JSON.stringify({ ok: false, error: message }));
  else console.error(message);
  return code;
}

function parseStatus(text) {
  const noState = 'AOS go-gate: no session state; every session runs in soft mode with no grants (behaves like hard).';
  if (text.trim() === noState) return { ok: true, sessions: [], message: noState };

  const sessions = [];
  for (const block of text.trim().split(/\n\s*\n/)) {
    const lines = block.split(/\r?\n/);
    const header = lines.shift()?.match(/^AOS go-gate, session (.+): mode ([A-Za-z0-9_-]+)$/);
    if (!header) throw new Error('Unrecognized go-gate status output');
    const session = { session: header[1], mode: header[2], grants: [], ignored: [] };
    for (const line of lines) {
      const value = line.trim();
      if (!value || value === 'no active grants') continue;
      const grant = value.match(/^grant (\S+) until (\S+) \((\d+) min left(; session = this session id, max 24h, survives --resume)?\)$/);
      if (grant) {
        session.grants.push({
          scope: grant[1],
          until: grant[2],
          minutesLeft: Number(grant[3]),
          sessionBound: Boolean(grant[4]),
        });
        continue;
      }
      if (value.startsWith('ignored: ')) {
        session.ignored.push(value.slice('ignored: '.length));
        continue;
      }
      throw new Error('Unrecognized go-gate status output');
    }
    sessions.push(session);
  }
  if (!sessions.length) throw new Error('Go-gate returned empty status output');
  return { ok: true, sessions };
}

function status(argv) {
  const json = argv.includes('--json');
  const candidates = grantCandidates();
  const grant = candidates.find((p) => existsSync(p));
  if (!grant) {
    const message = json
      ? 'aos-gogate: go-gate is not installed'
      : `aos-gogate: go-gate is not installed (looked for go-grant.mjs in: ${candidates.map((p) => path.dirname(p)).join(', ')})`;
    return errorOutput(json, message, 2);
  }
  const i = argv.indexOf('--session');
  const id = i === -1 ? null : argv[i + 1];
  if (i !== -1 && (!id || id.startsWith('-'))) {
    return errorOutput(json, 'aos-gogate: --session needs a session id', 1);
  }
  const session = id ? ['--session', id] : [];
  if (json) {
    const r = spawnSync(process.execPath, [grant, '--status', ...session], {
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.error) return errorOutput(true, 'aos-gogate: failed to run go-grant', 1);
    if (r.status !== 0) return errorOutput(true, `aos-gogate: go-grant exited with status ${r.status ?? 'unknown'}`, r.status ?? 1);
    try {
      console.log(JSON.stringify(parseStatus(r.stdout || '')));
      return 0;
    } catch (error) {
      return errorOutput(true, `aos-gogate: ${error.message}`, 1);
    }
  }
  const r = spawnSync(process.execPath, [grant, '--status', ...session], { stdio: 'inherit', windowsHide: true });
  if (r.error) console.error(`aos-gogate: ${r.error.message}`);
  return r.status ?? 1;
}

function preset(name) {
  const p = PRESETS.find((x) => x.name === name);
  if (!p) {
    console.error(`aos-gogate: unknown preset "${name ?? ''}". Presets: ${NAMES}`);
    return 1;
  }
  console.log(p.text);
  return 0;
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === '--help' || cmd === '-h') {
  console.log(USAGE);
  process.exit(0);
}
if (cmd === 'status') process.exit(status(rest));
if (cmd === 'preset') process.exit(preset(rest[0]));
if (cmd === 'presets') {
  for (const p of PRESETS) console.log(`${p.name.padEnd(8)}${p.text}`);
  process.exit(0);
}
console.error(USAGE);
process.exit(1);
