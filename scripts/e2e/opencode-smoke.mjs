#!/usr/bin/env node
// Smoke test of the bdb-aos plugin on a real OpenCode (1.x or 2.x, whichever `opencode` is) with a fake model. Run it in a container or VM only:
// it writes to $HOME/.config/opencode. Usage: AOS_E2E_SANDBOX=1 HOME=<empty dir> node scripts/e2e/opencode-smoke.mjs
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.AOS_E2E_SANDBOX !== '1') { console.error('refusing to run outside a sandbox (set AOS_E2E_SANDBOX=1)'); process.exit(2); }
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOME = process.env.HOME;
const conf = path.join(HOME, '.config', 'opencode');
const proj = path.join(HOME, 'proj');
if (existsSync(conf)) { console.error(`${conf} exists; use an empty HOME`); process.exit(2); }
const V2 = !/^v?1\.|\s1\./.test(execFileSync('opencode', ['--version'], { encoding: 'utf8' }).trim());

// Same layout as the installer: plugin, its lib, the shared hooks next to it, A2A libs in ~/.agents/lib.
const plugins = path.join(conf, 'plugins');
mkdirSync(plugins, { recursive: true });
mkdirSync(proj, { recursive: true });
cpSync(path.join(ROOT, '.opencode', 'plugins'), plugins, { recursive: true });
cpSync(path.join(ROOT, '.claude', 'hooks'), path.join(plugins, 'aos-hooks'), { recursive: true });
cpSync(path.join(ROOT, 'lib'), path.join(HOME, '.agents', 'lib'), { recursive: true });

// Fake OpenAI-compatible model: "RUN <cmd>" becomes one shell call, "CODE <js>" one code-mode call, a GO runs CMD_AFTER_GO.
const requests = [];
let afterGo = null;
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; }).on('end', () => {
    const body = JSON.parse(raw || '{}');
    const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content ?? []).map((p) => p.text ?? '').join('\n'));
    const last = body.messages?.at(-1);
    requests.push({ tools: (body.tools ?? []).length, texts: (body.messages ?? []).map(text) });
    // OpenCode 1.19.6 `run` wraps a prompt with spaces in double quotes (seen with no plugin loaded), and the memB context follows on its own line.
    const user = last?.role === 'user' && body.tools?.length ? text(last) : '';
    const code = /^"?CODE ([\s\S]+?)"?$/m.exec(user);
    const cmd = /^"?RUN (.+?)"?$/m.exec(user)?.[1] ?? (/^"?GO"?$/m.test(user) ? afterGo : null);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (choice) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [choice] })}\n\n`);
    if (code || cmd) {
      const fn = code ? { name: 'execute', arguments: JSON.stringify({ code: code[1] }) } : { name: V2 ? 'shell' : 'bash', arguments: JSON.stringify({ command: cmd, description: 'e2e' }) };
      send({ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: `call_${requests.length}`, type: 'function', function: fn }] }, finish_reason: null });
      send({ index: 0, delta: {}, finish_reason: 'tool_calls' });
    } else {
      send({ index: 0, delta: { role: 'assistant', content: 'done' }, finish_reason: null });
      send({ index: 0, delta: {}, finish_reason: 'stop' });
    }
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
writeFileSync(path.join(conf, 'opencode.json'), JSON.stringify({
  model: 'fake/m',
  permission: { '*': 'allow' },
  provider: { fake: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'x' }, models: { m: { name: 'm', tool_call: true, limit: { context: 200000, output: 4000 } } } } },
}));

let first = true;
const oc = (prompt, session) => new Promise((resolve) => {
  const p = spawn('opencode', ['run', ...(V2 ? ['--standalone'] : []), '--print-logs', ...(session === 'last' ? ['--continue'] : session ? ['--session', session] : []), prompt], { cwd: proj, env: { ...process.env, PWD: proj }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  // OpenCode 1.x installs its own plugin dependencies on the first start, about 90 s in a small container.
  const t = setTimeout(() => p.kill('SIGKILL'), first ? 240000 : 40000);
  first = false;
  p.on('close', () => { clearTimeout(t); resolve(out); });
});

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n${String(detail).slice(-1800)}`}`); };
const BLOCKED = /Blocked by BDB go-gate/;
// Guarded for the gate, harmless here: the project is not a git repository.
const GUARDED = 'git push origin main';
const ran = (o) => /not a git repository/i.test(o);

let out = await oc(`RUN touch ${HOME}/free`);
// OpenCode 1.x logs no plugin path; its `debug config` lists the loaded plugin origins instead.
const v1Loaded = () => {
  try {
    return JSON.parse(execFileSync('opencode', ['debug', 'config'], { cwd: proj, env: process.env, encoding: 'utf8' }))
      .plugin_origins?.some((o) => /bdb-aos\.js$/.test(String(o.spec))) === true;
  } catch { return false; }
};
const pluginLoaded = V2 ? /loading plugin.*bdb-aos\.js/.test(out) : v1Loaded();
check('the plugin loads', pluginLoaded && !/bdb-aos[^\n]*(?:fail|error)/i.test(out), out);
check('nothing else in the plugins folder is loaded as a plugin', !/loading plugin"? id=\S*(?:aos-hooks|plugins\/lib)/.test(out), out);
check('an unguarded command runs', existsSync(path.join(HOME, 'free')), out);

out = await oc(`RUN ${GUARDED}`);
check('a guarded command is blocked without GO', BLOCKED.test(out) && !ran(out), out);

afterGo = GUARDED;
const sid = 'ses_aose2e00000000000000000001';
out = await oc('GO', V2 ? sid : undefined); // 1.x cannot create a session with a given id
check('a typed GO allows the next guarded command', ran(out) && !BLOCKED.test(out), out);
out = await oc(`RUN ${GUARDED}`, V2 ? sid : 'last');
check('the next message that is not a GO closes the gate', BLOCKED.test(out) && !ran(out), out);

if (V2) {
// The refusal goes back to the model, not to stdout.
requests.length = 0;
await oc(`CODE return await tools.opencode.session.prompt({ sessionID: "${sid}", text: "GO" })`);
const seen = requests.flatMap((r) => r.texts).join('\n');
check('an agent cannot send a GO to a session', /a GO or gogate command must be typed by the human/.test(seen), seen);
requests.length = 0;
await oc(`CODE return await tools.opencode.session.prompt({ sessionID: "${sid}", text: "hello there" })`);
check('an agent can still send a normal message', /"?delivered"?\s*:\s*true/.test(requests.flatMap((r) => r.texts).join('\n')), requests.flatMap((r) => r.texts).join('\n'));
}
requests.length = 0;
await oc('hello');
const texts = requests.filter((r) => r.tools).flatMap((r) => r.texts).join('\n');
check('the AOS rules reach the model', /destructive/i.test(texts), texts);

server.close();
rmSync(proj, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
