// Go-gate daemon S4a-c: timing instrumentation, tail read + origin cache parity
// against full read (gate.lastUserMessageIsGo), and hook timeout budget below
// every harness's outer limit (Claude Code, agy global, agy plugin, Codex).
import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = path.join(ROOT, '.claude', 'hooks');
const DAEMON = path.join(HOOKS, 'go-gate-daemon.mjs');
const HOOK = path.join(HOOKS, 'go-gate-hook.mjs');

const TIMING_KEYS = ['statMs', 'readMs', 'scanMs', 'anyOriginMs', 'appDbMs', 'totalMs'];
const TAIL_CHUNK = 256 * 1024;

let home, port, daemon, daemonStderr = '', t, gate, hookMod;
let seq = 0;

const env = (extra = {}) => ({
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: path.join(home, '.config'),
  AOS_ACP_CLIENT: '',
  ...extra,
});

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => {
      if (p >= 7799 && p <= 7899) resolve(p);
      else {
        const candidate = 7800 + Math.floor(Math.random() * 99);
        const s2 = net.createServer();
        s2.once('error', () => freePort().then(resolve, reject));
        s2.listen(candidate, '127.0.0.1', () => s2.close(() => resolve(candidate)));
      }
    });
  });
});

const waitHealth = async (p, tries = 100) => {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${p}/health`);
      if (r.ok) return await r.json();
    } catch { /* retrying */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`daemon did not start on port ${p}`);
};

const humanGo = (text = 'GO') => ({
  type: 'user',
  uuid: `u${++seq}`,
  timestamp: new Date().toISOString(),
  message: { role: 'user', content: text },
  origin: { kind: 'human' },
  promptSource: 'typed',
  turnOrigin: 'human',
});

const lenientUser = (text = 'GO') => ({
  type: 'user',
  uuid: `u${++seq}`,
  timestamp: new Date().toISOString(),
  message: { role: 'user', content: text },
});

const assistantPad = (size = 1800, extra = {}) => ({
  type: 'assistant',
  uuid: `a${++seq}`,
  text: 'x'.repeat(size),
  ...extra,
});

const postCheck = async (command = 'git push origin main', transcriptPath = t, p = port) => {
  const res = await fetch(`http://127.0.0.1:${p}/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, transcriptPath, sessionId: 'perf-s1' }),
  });
  return { status: res.status, body: await res.json() };
};

const getHealth = async (p = port) => (await fetch(`http://127.0.0.1:${p}/health`)).json();

const checkParity = async (label, file = t) => {
  const ref = gate.lastUserMessageIsGo(file);
  const res = await postCheck('git push origin main', file);
  assert.equal(res.body.allow, ref.ok, `${label}: daemon=${res.body.allow} (${res.body.reason}) vs full=${ref.ok} (${ref.reason})`);
  return res;
};

describe('go-gate daemon S4a timings & S4b tail read parity', () => {
  before(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gate-perf-'));
    t = path.join(home, 'session.jsonl');
    fs.writeFileSync(t, '');
    port = await freePort();
    fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
    fs.writeFileSync(path.join(home, '.aos', 'go-gate-port.json'), JSON.stringify({ port }));

    gate = await import(pathToFileURL(path.join(HOOKS, 'go-gate.mjs')).href);
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    hookMod = await import(pathToFileURL(HOOK).href);

    daemon = spawn(process.execPath, [DAEMON, `--port=${port}`], {
      env: env({ AOS_GOGATE_TIMING: '1' }),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    daemon.stderr.on('data', (d) => { daemonStderr += d.toString(); });
    await waitHealth(port);
  });

  after(() => {
    daemon?.kill('SIGTERM');
    fs.rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    fs.writeFileSync(t, '');
  });

  test('S4a: /health exposes bounded numeric timings with zero secret/command/path leaks', async () => {
    const secretCmd = 'git push origin SUPER_SECRET_TOKEN_XYZ';
    for (let i = 0; i < 25; i++) {
      await postCheck(secretCmd, t);
    }
    const h = await getHealth();
    assert.equal(h.status, 'ok');
    assert.equal(h.timings.count, 20, 'ring buffer capped at 20 samples');
    assert.equal(h.timings.recent.length, 20);
    for (const k of TIMING_KEYS) {
      assert.equal(typeof h.timings.last[k], 'number', `last.${k}`);
      assert.equal(typeof h.timings.avg[k], 'number', `avg.${k}`);
      assert.equal(typeof h.timings.max[k], 'number', `max.${k}`);
      assert.ok(h.timings.last[k] >= 0, `last.${k} non-negative`);
    }
    const healthJson = JSON.stringify(h);
    assert.ok(!healthJson.includes('SUPER_SECRET_TOKEN_XYZ'), 'no command text in /health');
    assert.ok(!healthJson.includes(t), 'no transcript path in /health');
    assert.ok(!daemonStderr.includes('SUPER_SECRET_TOKEN_XYZ'), 'no command text in timing log');
    assert.ok(!daemonStderr.includes(t), 'no transcript path in timing log');
    assert.match(daemonStderr, /Timing \/check: totalMs=[\d.]+ statMs=[\d.]+ readMs=[\d.]+ scanMs=[\d.]+ anyOriginMs=[\d.]+ appDbMs=[\d.]+/);
  });

  test('S4b: large transcript (>10k lines, >15 MB) with GO in tail is fast and matches full read', async () => {
    const big = path.join(home, 'big-tail.jsonl');
    const pad = JSON.stringify(assistantPad(1600)) + '\n';
    const fd = fs.openSync(big, 'w');
    for (let i = 0; i < 10_000; i++) fs.writeSync(fd, pad);
    fs.writeSync(fd, JSON.stringify(humanGo()) + '\n');
    fs.closeSync(fd);
    assert.ok(fs.statSync(big).size > 15 * 1024 * 1024);

    await checkParity('big-tail', big);
    const h = await getHealth();
    assert.ok(h.timings.last.readMs < 50, `expected fast tail read, got readMs=${h.timings.last.readMs}`);
    assert.ok(h.timings.last.totalMs < 200, `expected fast /check, got totalMs=${h.timings.last.totalMs}`);
  });

  test('S4b: GO before the 256 KB tail boundary still resolves via backwards chunk expansion', async () => {
    const big = path.join(home, 'go-before-tail.jsonl');
    const lines = [JSON.stringify(humanGo())];
    for (let i = 0; i < 300; i++) lines.push(JSON.stringify(assistantPad(1800))); // ~550 KB after GO
    fs.writeFileSync(big, lines.join('\n') + '\n');
    assert.ok(fs.statSync(big).size > 500 * 1024);

    await checkParity('go-before-tail', big);
  });

  test('S4b: single line larger than 256 KB between GO and EOF does not hide GO', async () => {
    const big = path.join(home, 'huge-line.jsonl');
    const lines = [
      JSON.stringify(humanGo()),
      JSON.stringify(assistantPad(400 * 1024)), // > 256 KB single line
      JSON.stringify({ type: 'user', uuid: 'tr1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } }),
    ];
    fs.writeFileSync(big, lines.join('\n') + '\n');

    await checkParity('huge-line', big);
  });

  test('S4b: multi-byte UTF-8 straddling a 256 KB chunk boundary decodes cleanly', async () => {
    const big = path.join(home, 'utf8-boundary.jsonl');
    const goLine = JSON.stringify(humanGo()) + '\n';
    // Put emojis right across the 256 KB boundary from EOF
    const fillerCount = Math.floor((TAIL_CHUNK - 200) / 4);
    const tailLine = JSON.stringify({ type: 'assistant', text: '🚀'.repeat(fillerCount) }) + '\n';
    fs.writeFileSync(big, goLine + 'a'.repeat(500) + '\n' + tailLine);

    const res = await checkParity('utf8-boundary', big);
    assert.equal(res.body.allow, true);
  });

  test('S4b: early origin before tail boundary forces strict mode on late GO without origin', async () => {
    const big = path.join(home, 'early-origin.jsonl');
    const lines = [JSON.stringify(humanGo('start'))];
    for (let i = 0; i < 300; i++) lines.push(JSON.stringify(assistantPad(1800)));
    lines.push(JSON.stringify(lenientUser('GO')));
    fs.writeFileSync(big, lines.join('\n') + '\n');

    const res = await checkParity('early-origin', big);
    assert.equal(res.body.allow, false, 'early origin must block unverified late GO');
  });

  test('S4b: origin cache catches newly appended origin on large (>256 KB) transcript', async () => {
    const big = path.join(home, 'append-origin.jsonl');
    const lines = [];
    for (let i = 0; i < 200; i++) lines.push(JSON.stringify(assistantPad(1800))); // > 360 KB, no origin
    lines.push(JSON.stringify(lenientUser('GO')));
    fs.writeFileSync(big, lines.join('\n') + '\n');

    // First check: no origin anywhere -> lenient allows, caches hasOrigin=false
    const r1 = await checkParity('append-origin-before', big);
    assert.equal(r1.body.allow, true);

    // Append an entry with origin, then another GO without origin
    fs.appendFileSync(big, JSON.stringify({ type: 'user', uuid: 'o1', origin: { kind: 'peer' }, message: { role: 'user', content: 'hi' } }) + '\n');
    fs.appendFileSync(big, JSON.stringify(lenientUser('GO')) + '\n');

    const r2 = await checkParity('append-origin-after', big);
    assert.equal(r2.body.allow, false, 'appended origin must invalidate lenient cache');
  });

  test('S4b: malformed line containing "origin" does not falsely trigger strict mode', async () => {
    const f = path.join(home, 'malformed-origin.jsonl');
    fs.writeFileSync(f, [
      '{not valid json "origin": {"kind":"human"}',
      JSON.stringify(lenientUser('GO')),
    ].join('\n') + '\n');

    const res = await checkParity('malformed-origin', f);
    assert.equal(res.body.allow, true);
  });

  test('S4b: truncation and in-place rewrite reset cache and match full read', async () => {
    const f = path.join(home, 'rewrite.jsonl');
    fs.writeFileSync(f, JSON.stringify(humanGo('start')) + '\n' + JSON.stringify(lenientUser('GO')) + '\n');
    assert.equal((await checkParity('rewrite-strict', f)).body.allow, false);

    // Truncate to lenient-only GO
    fs.writeFileSync(f, JSON.stringify(lenientUser('GO')) + '\n');
    assert.equal((await checkParity('rewrite-truncated', f)).body.allow, true);

    // Same-size rewrite replacing human GO with non-human GO
    const a = JSON.stringify({ type: 'user', uuid: 'x1', origin: { kind: 'human' }, promptSource: 'typed', message: { role: 'user', content: 'GO' } }) + '\n';
    const b = JSON.stringify({ type: 'user', uuid: 'x1', origin: { kind: 'peer!' }, promptSource: 'typed', message: { role: 'user', content: 'GO' } }) + '\n';
    assert.equal(a.length, b.length);
    fs.writeFileSync(f, a);
    assert.equal((await checkParity('rewrite-same-size-a', f)).body.allow, true);
    fs.writeFileSync(f, b);
    assert.equal((await checkParity('rewrite-same-size-b', f)).body.allow, false);
  });

  test('S4b: non-trailing-newline transcripts and matrix parity across entry shapes', async () => {
    const noNl = path.join(home, 'no-nl.jsonl');
    fs.writeFileSync(noNl, JSON.stringify(humanGo()));
    assert.equal((await checkParity('single-line-no-nl', noNl)).body.allow, true);

    fs.writeFileSync(noNl, JSON.stringify(humanGo()) + '\n{"type":"assistant","text":"partial');
    assert.equal((await checkParity('trailing-partial-no-nl', noNl)).body.allow, true);

    const cases = {
      'empty': [],
      'agy human GO': [{ type: 'USER_INPUT', content: '<USER_REQUEST>\nGO\n</USER_REQUEST>' }],
      'agy prose': [{ type: 'USER_INPUT', content: '<USER_REQUEST>\nGO ahead\n</USER_REQUEST>' }],
      'human GO then peer': [humanGo(), { type: 'user', uuid: 'p1', origin: { kind: 'peer' }, message: { role: 'user', content: 'wait' } }],
      'human GO then sdk GO': [humanGo(), { type: 'user', uuid: 's1', promptSource: 'sdk', turnOrigin: 'sdk', message: { role: 'user', content: 'GO' } }],
      'human GO then scheduler GO': [humanGo(), { ...humanGo(), scheduledTaskId: 'cron-1' }],
      'human GO then meta': [humanGo(), { ...humanGo('no'), isMeta: true }],
      'human GO then sidechain': [humanGo(), { ...humanGo('no'), isSidechain: true }],
      'human GO then tool_result': [humanGo(), { type: 'user', uuid: 'tr', toolUseResult: { ok: true }, message: { role: 'user', content: [{ type: 'tool_result', content: 'done' }] } }],
      'human GO then queued human GO': [humanGo('hi'), { type: 'attachment', uuid: 'a1', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'GO', origin: { kind: 'human' } } }],
      'human GO then queued non-human': [humanGo(), { type: 'attachment', uuid: 'a2', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'GO', origin: { kind: 'peer' } } }],
    };
    for (const [name, entries] of Object.entries(cases)) {
      fs.writeFileSync(t, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''));
      await checkParity(name, t);
    }
  });
});

describe('go-gate hook S4c timeout budget', () => {
  test('worst-case sum of all internal waits stays clearly below every harness limit', async () => {
    const claudeHooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'claude-hooks.json'), 'utf8'));
    const claudeTimeoutS = claudeHooks.hooks.PreToolUse
      .flatMap((e) => e.hooks)
      .find((h) => h.command.includes('go-gate-hook.mjs')).timeout;

    const agyPluginSrc = fs.readFileSync(path.join(ROOT, 'lib', 'agy-plugin-install.js'), 'utf8');
    const agyPluginMatch = /go-gate-hook\.mjs"\x27,\s*timeout:\s*(\d+)/.exec(agyPluginSrc);
    assert.ok(agyPluginMatch, 'found agy plugin go-gate-hook timeout');
    const agyPluginTimeoutS = Number(agyPluginMatch[1]);

    const installerSrc = fs.readFileSync(path.join(ROOT, 'installer.js'), 'utf8');
    const agyGlobalMatch = /cmd\(hooksDir,\s*'go-gate-hook\.mjs'\),\s*timeout:\s*(\d+)/.exec(installerSrc);
    assert.ok(agyGlobalMatch, 'found agy global go-gate-hook timeout');
    const agyGlobalTimeoutS = Number(agyGlobalMatch[1]);

    const codexMatch = /go-gate-hook\.mjs[\s\S]{0,120}?timeout\s*=\s*(\d+)/.exec(installerSrc);
    assert.ok(codexMatch, 'found Codex go-gate-hook timeout');
    const codexTimeoutS = Number(codexMatch[1]);

    const minOuterMs = Math.min(claudeTimeoutS, agyPluginTimeoutS, agyGlobalTimeoutS, codexTimeoutS) * 1000;
    const { HOOK_TIMEOUTS } = await import(pathToFileURL(HOOK).href);
    const worstCaseSumMs = HOOK_TIMEOUTS.stdinMs + HOOK_TIMEOUTS.pingMs + HOOK_TIMEOUTS.spawnWaitMs + HOOK_TIMEOUTS.checkMs;

    assert.equal(HOOK_TIMEOUTS.outerMinMs, minOuterMs, 'HOOK_TIMEOUTS.outerMinMs matches smallest harness limit');
    assert.ok(HOOK_TIMEOUTS.checkMs < minOuterMs, `checkMs (${HOOK_TIMEOUTS.checkMs}) must stay below ${minOuterMs}`);
    assert.ok(worstCaseSumMs <= minOuterMs - 1500,
      `worst-case sum (${worstCaseSumMs} ms) must leave >= 1500 ms headroom below ${minOuterMs} ms`);
  });

  test('slow /check (3.2 s) succeeds and hung /health or /check fails closed well under 10 s', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gate-slow-'));
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    let mode = 'slow-check';
    const fake = http.createServer((req, res) => {
      if (req.url === '/health') {
        const delay = mode === 'slow-health' ? 700 : mode === 'hung-health' ? 15_000 : 0;
        const timer = setTimeout(() => {
          if (!res.writableEnded) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok"}'); }
        }, delay);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      if (req.url === '/check') {
        const delay = mode === 'slow-check' ? 3150 : mode === 'hung-check' ? 15_000 : 0;
        const timer = setTimeout(() => {
          if (!res.writableEnded) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"allow":true,"reason":""}'); }
        }, delay);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      res.writeHead(404); res.end();
    });
    try {
      const p = await freePort();
      await new Promise((r) => fake.listen(p, '127.0.0.1', r));
      fs.mkdirSync(path.join(tmp, '.aos'), { recursive: true });
      fs.writeFileSync(path.join(tmp, '.aos', 'go-gate-port.json'), JSON.stringify({ port: p }));

      const lonelyHook = path.join(tmp, 'lonely', 'go-gate-hook.mjs');
      fs.mkdirSync(path.dirname(lonelyHook), { recursive: true });
      fs.copyFileSync(HOOK, lonelyHook);
      const run = () => new Promise((resolve) => {
        const child = spawn(process.execPath, [lonelyHook], {
          env: { ...process.env, HOME: tmp, USERPROFILE: tmp, XDG_CONFIG_HOME: path.join(tmp, '.config'), AOS_ACP_CLIENT: '' },
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stderr = '';
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.once('close', (code) => resolve({ code, stderr }));
        child.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push origin main' }, transcript_path: path.join(tmp, 't.jsonl'), session_id: 's' }));
      });

      // 1. /check takes 3.15 s (> old 3 s timeout, < new 3.5 s timeout) -> allows
      mode = 'slow-check';
      const r1 = await run();
      assert.equal(r1.code, 0, `expected slow /check to succeed: ${r1.stderr}`);

      // 2. /health takes 700 ms (> old 500 ms ping, < new 1 s ping) -> allows
      mode = 'slow-health';
      const r2 = await run();
      assert.equal(r2.code, 0, `expected slow /health to succeed: ${r2.stderr}`);

      // 3. Hung /check -> fails closed (code 2) clearly below 10 s
      mode = 'hung-check';
      const t0 = Date.now();
      const r3 = await run();
      const dt3 = Date.now() - t0;
      assert.equal(r3.code, 2, 'hung /check must fail closed');
      assert.ok(dt3 < 6000, `hung /check took ${dt3} ms`);

      // 4. Hung /health (no daemon script in tmp HOME) -> fails closed clearly below 10 s
      mode = 'hung-health';
      const t1 = Date.now();
      const r4 = await run();
      const dt4 = Date.now() - t1;
      assert.equal(r4.code, 2, 'hung /health must fail closed');
      assert.ok(dt4 < 5000, `hung /health took ${dt4} ms`);
    } finally {
      process.env.HOME = saved.HOME;
      process.env.USERPROFILE = saved.USERPROFILE;
      fake.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
