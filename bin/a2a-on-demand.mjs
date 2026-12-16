#!/usr/bin/env node
// A2A on-demand control: start/stop/status/send/reply
// Invoked via slash command: /a2a <subcommand>

import { spawn, execSync } from 'child_process';
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from 'fs';
import { join } from 'path';
import { homedir, tmpdir } from 'os';

const AOS_A2A = '/Users/timrennings/.agents/bin/aos-a2a.mjs';
const A2A_SESSION_HOOK = '/Users/timrennings/dev/bdb-dev/aos-wt-idle-cpu/.claude/hooks/a2a-session.mjs';
const STATE_DIR = join(tmpdir(), 'a2a-on-demand');
mkdirSync(STATE_DIR, { recursive: true });

const SESSION_FILE = join(STATE_DIR, `session-${process.env.CLAUDE_SESSION_ID || 'default'}.json`);

function loadState() {
  if (existsSync(SESSION_FILE)) {
    try { return JSON.parse(readFileSync(SESSION_FILE, 'utf8')); } catch {}
  }
  return { running: false, peerName: null, mode: null, threadId: null };
}

function saveState(state) {
  writeFileSync(SESSION_FILE, JSON.stringify(state, null, 2));
}

function getSessionId() {
  return process.env.CLAUDE_SESSION_ID || 'default';
}

async function runA2a(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [AOS_A2A, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CONFIG_DIR: join(homedir(), '.claude') }
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d);
    child.stderr.on('data', d => stderr += d);
    child.on('close', code => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr || stdout || `exit ${code}`));
    });
    child.on('error', reject);
  });
}

async function startA2a(mode = 'live', threadId = null, headless = false) {
  const state = loadState();
  if (state.running) {
    console.log(`A2A already running as ${state.peerName} (${state.mode})`);
    return;
  }

  const effectiveMode = headless ? 'spawn' : mode;
  console.log(`Starting A2A sidecar in ${effectiveMode} mode${headless ? ' (headless)' : ''}...`);
  
  const sessionId = getSessionId();
  const args = ['--harness', 'claude', '--mode', effectiveMode];
  if (headless) {
    args.push('--background');
  }
  if (mode === 'codex' && threadId) {
    args.push('--thread', threadId);
  }
  if (sessionId) {
    args.push('--session', sessionId);
  }

  try {
    // Run the session hook to start the sidecar
    await runA2a([...args, '--finish']);
    
    // Wait a moment for sidecar to start, then get its name
    await new Promise(r => setTimeout(r, 2000));
    const peerName = await runA2a(['status', '--json']);
    const parsed = JSON.parse(peerName);
    
    saveState({ running: true, peerName: parsed.peerName || parsed.name, mode: effectiveMode, threadId, sessionId, headless });
    console.log(`A2A started as ${parsed.peerName || parsed.name} (${effectiveMode} mode${headless ? ', headless' : ''})`);
  } catch (e) {
    console.error('Failed to start A2A:', e.message);
    process.exit(1);
  }
}

async function stopA2a() {
  const state = loadState();
  if (!state.running) {
    console.log('A2A not running');
    return;
  }

  console.log('Stopping A2A...');
  try {
    await runA2a(['stop', '--name', state.peerName]);
    saveState({ running: false, peerName: null, mode: null, threadId: null });
    console.log('A2A stopped');
  } catch (e) {
    console.error('Failed to stop A2A:', e.message);
    process.exit(1);
  }
}

async function statusA2a() {
  const state = loadState();
  if (!state.running) {
    console.log('A2A: stopped');
    return;
  }
  
  try {
    const status = await runA2a(['status', '--name', state.peerName, '--json']);
    const parsed = JSON.parse(status);
    console.log(`A2A: running`);
    console.log(`  Peer: ${parsed.peerName || parsed.name}`);
    console.log(`  Mode: ${state.mode}`);
    if (state.threadId) console.log(`  Thread: ${state.threadId}`);
    console.log(`  Session: ${state.sessionId}`);
    console.log(`  Messages: ${parsed.messageCount || 0}`);
  } catch (e) {
    console.log(`A2A: running (${state.peerName}, ${state.mode}) - status check failed`);
  }
}

async function sendA2a(peer, task) {
  try {
    const result = await runA2a(['send', '--name', peer, task]);
    console.log(`Sent to ${peer}: ${result}`);
  } catch (e) {
    console.error('Send failed:', e.message);
    process.exit(1);
  }
}

async function replyA2a(taskId, answer) {
  try {
    const result = await runA2a(['reply', '--task', taskId, answer]);
    console.log(`Replied to ${taskId}: ${result}`);
  } catch (e) {
    console.error('Reply failed:', e.message);
    process.exit(1);
  }
}

async function main() {
  const [subcmd, ...args] = process.argv.slice(2);
  
  switch (subcmd) {
    case 'start': {
      const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : 'live';
      const thread = args.includes('--thread') ? args[args.indexOf('--thread') + 1] : null;
      const headless = args.includes('--headless');
      await startA2a(mode, thread, headless);
      break;
    }
    case 'stop':
      await stopA2a();
      break;
    case 'status':
      await statusA2a();
      break;
    case 'send': {
      if (args.length < 2) {
        console.error('Usage: /a2a send <peer> <task>');
        process.exit(1);
      }
      await sendA2a(args[0], args.slice(1).join(' '));
      break;
    }
    case 'reply': {
      if (args.length < 2) {
        console.error('Usage: /a2a reply <taskId> "<answer>"');
        process.exit(1);
      }
      await replyA2a(args[0], args.slice(1).join(' '));
      break;
    }
    default:
      console.log(`Usage: /a2a <start|stop|status|send|reply>`);
      console.log(`  start [--mode live|codex|spawn] [--thread <id>] [--headless]`);
      console.log(`  stop`);
      console.log(`  status`);
      console.log(`  send <peer> <task>`);
      console.log(`  reply <taskId> "<answer>"`);
      process.exit(1);
  }
}

main().catch(e => {
  console.error(e.message);
  process.exit(1);
});