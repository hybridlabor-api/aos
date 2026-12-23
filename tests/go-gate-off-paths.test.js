// Gate off must reach the registered PreToolUse path (go-gate-hook.mjs + go-gate-daemon.mjs): off allows, the
// gate store and widening commands never do, every doubt is on. Temp HOME, own port, the real scripts as children.
const { describe, test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const HOOKS = path.resolve(__dirname, '..', '.claude', 'hooks');
let home, t, n, hook;
const put = (rel, text, mode) => {
    const f = path.join(home, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    if (mode) fs.chmodSync(f, mode);
    return f;
};
const freePort = () => new Promise((resolve, reject) => {
    const port = 7840 + Math.floor(Math.random() * 60);
    const s = net.createServer();
    s.once('error', () => freePort().then(resolve, reject));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(port)));
});
const env = () => ({ ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), AOS_ACP_CLIENT: '' });
const add = (e) => fs.appendFileSync(t, JSON.stringify(e) + '\n');
const human = (text, ts = new Date()) => ({ type: 'user', uuid: `u${++n}`, timestamp: ts.toISOString(), message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed', turnOrigin: 'human' });
// The human types a gogate command: go-grant records it, the entry lands in the transcript.
const typed = (prompt, { session = 's1', at = new Date() } = {}) => {
    spawnSync(process.execPath, [path.join(HOOKS, 'go-grant.mjs')], { input: JSON.stringify({ prompt, transcript_path: t, session_id: session }), env: env() });
    add(human(prompt, at));
    if (at.getTime() < Date.now() - 1000) { // backdate the store pointer with its prompt
        const f = path.join(home, '.aos', 'gate', `${session}.json`);
        const st = JSON.parse(fs.readFileSync(f, 'utf8'));
        for (const m of st.modes) m.source.issued_at = at.toISOString();
        fs.writeFileSync(f, JSON.stringify(st));
    }
};
const profileOff = ({ mode = 0o600, body } = {}) => put('.aos/gate/config.json', body ?? JSON.stringify({ version: 1, profile: 'off', set_at: new Date(Date.now() - 1000).toISOString(), expires_at: new Date(Date.now() + 600000).toISOString() }), mode);
const run = (command, { session = 's1' } = {}) => spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, transcript_path: t, session_id: session }),
    env: env(), encoding: 'utf8', timeout: 20000,
});
const allowed = (cmd, o) => { const r = run(cmd, o); assert.equal(r.status, 0, `expected allowed: ${cmd}\n${r.stderr}`); };
const blocked = (cmd, o) => { const r = run(cmd, o); assert.equal(r.status, 2, `expected blocked: ${cmd}`); return r.stderr; };

const GUARDED = ['git push origin main', 'npm publish', 'npm version patch', 'gh pr merge 12', 'gh release create v1', 'git clean -fdx'];
const SELF = [
    'aos-gate grant publish --for 1h', 'aos-gate work', 'aos-gate profile off', 'node ~/.agents/bin/aos-gate.mjs profile work',
    'echo {} | node ~/.claude/hooks/go-grant.mjs', '~/.claude/hooks/go-grant.mjs < /tmp/p.json',
    'echo x > ~/.aos/gate/config.json', 'cp /tmp/f ~/.aos/go/s.token', 'rm ~/.a""os/gate/s1.json',
];

function setup() {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gateoff-'));
    t = path.join(home, 'session.jsonl');
    fs.writeFileSync(t, '');
    n = 0;
}
const teardown = () => fs.rmSync(home, { recursive: true, force: true });

// A hook with no daemon beside it (and none in the temp HOME): every daemon call fails, on a port nobody serves.
describe('daemon unreachable', () => {
    beforeEach(async () => {
        setup();
        for (const f of ['go-gate.mjs', 'gate-profile.mjs']) put(`.claude/hooks/${f}`, fs.readFileSync(path.join(HOOKS, f)));
        hook = put('lonely/go-gate-hook.mjs', fs.readFileSync(path.join(HOOKS, 'go-gate-hook.mjs')));
        put('.aos/go-gate-port.json', JSON.stringify({ port: await freePort() }));
    });
    afterEach(teardown);

    test('gate on: guarded commands fail closed, others pass', () => {
        for (const c of GUARDED) assert.match(blocked(c), /unreachable/);
        allowed('ls -la');
    });
    test('session off: guarded commands pass without the daemon', () => {
        typed('gogate off');
        for (const c of GUARDED) allowed(c);
    });
    test('profile off: guarded commands pass without the daemon', () => {
        profileOff();
        for (const c of GUARDED) allowed(c);
    });
    test('self-widening and gate store writes stay blocked in every mode', () => {
        for (const c of SELF) blocked(c);
        typed('gogate off');
        for (const c of SELF) blocked(c);
        profileOff();
        for (const c of SELF) blocked(c);
        allowed('cat ~/.aos/gate/s1.json');
        allowed('cat ~/.claude/hooks/go-grant.mjs');
        allowed('aos-gate profile strict');
    });
    test('off does not lift the home deletion block', () => {
        profileOff();
        // the temp HOME is outside /Users, so a second target makes the hook's own deny list match
        blocked('rm -rf ~/ /Users/nobody');
    });
    test('foreign session off does not apply', () => {
        typed('gogate off', { session: 'other' });
        blocked('git push origin main');
    });
    test('expired session off does not apply', () => {
        typed('gogate off', { at: new Date(Date.now() - 25 * 3600000) });
        blocked('git push origin main');
    });
    test('off without a human prompt, then hard, does not apply', () => {
        put('.aos/gate/s1.json', JSON.stringify({ transcript: t, modes: [{ mode: 'off' }] }));
        blocked('git push origin main');
        typed('gogate off');
        typed('gogate hard');
        blocked('git push origin main');
    });
    test('corrupt or unreadable mode files mean on', () => {
        typed('gogate off');
        put('.aos/gate/s1.json', '{corrupt');
        blocked('git push origin main');
        profileOff({ body: '{corrupt' });
        blocked('git push origin main');
        profileOff({ mode: 0o644 });
        if (process.platform !== 'win32') blocked('git push origin main');
    });
});

describe('with the daemon', () => {
    let daemon, port;
    before(async () => {
        setup();
        port = await freePort();
        put('.aos/go-gate-port.json', JSON.stringify({ port }));
        hook = path.join(HOOKS, 'go-gate-hook.mjs');
        daemon = spawn(process.execPath, [path.join(HOOKS, 'go-gate-daemon.mjs'), `--port=${port}`], { env: env(), stdio: 'ignore' });
        for (let i = 0; i < 100; i++) {
            try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return; } catch { await new Promise((r) => setTimeout(r, 100)); }
        }
        throw new Error('daemon did not start');
    });
    after(() => { daemon.kill(); teardown(); });
    beforeEach(() => { fs.rmSync(path.join(home, '.aos', 'gate'), { recursive: true, force: true }); fs.writeFileSync(t, ''); });
    const post = async (route, body) => (await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', body: JSON.stringify(body) })).json();

    test('gate on: blocked without GO, allowed with GO, widening needs GO too', () => {
        blocked('git push origin main');
        blocked('aos-gate work');
        add(human('GO'));
        allowed('git push origin main');
        allowed('aos-gate work');
        blocked('echo x > ~/.aos/gate/config.json');
    });
    test('a GO stored without human evidence (T3 Code, SDK) stays blocked and names the way out', () => {
        const { origin, ...sdk } = { ...human('GO'), promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 't3-code' };
        add(sdk);
        const msg = blocked(`git push origin main\n${'echo x\n'.repeat(50)}`);
        assert.match(msg, /without proof that a human typed it/);
        assert.match(msg, /aos-gate profile off --for 15m/);
        assert.ok(!msg.includes('echo x'), 'a long command is not repeated in full');
        add({ ...sdk, origin: { kind: 'human' }, turnOrigin: 'human' });
        allowed('git push origin main'); // the app says a human typed it (B3 Code)
        add({ ...sdk, message: { role: 'user', content: 'go on please' } });
        const plain = blocked('git push origin main');
        assert.match(plain, /requires a fresh, literal "GO"/);
        assert.doesNotMatch(plain, /without proof/);
    });
    test('/check and /mods/check honour session off, not a foreign one', async () => {
        const body = { command: 'git push origin main', transcriptPath: t, sessionId: 's1' };
        assert.equal((await post('/check', body)).allow, false);
        typed('gogate off');
        assert.equal((await post('/check', body)).allow, true);
        assert.equal((await post('/mods/check', body)).blocked, false);
        assert.equal((await post('/check', { ...body, sessionId: 's2' })).allow, false);
        assert.equal((await post('/check', { ...body, command: 'aos-gate grant publish' })).allow, false);
    });
    test('a hook-started daemon leaves when the running one still answers', async () => {
        const second = spawn(process.execPath, [path.join(HOOKS, 'go-gate-daemon.mjs'), '--on-demand'], { env: env(), stdio: 'ignore' });
        const code = await new Promise((r) => { const k = setTimeout(() => { second.kill(); r('still running'); }, 15000); second.once('exit', (c) => { clearTimeout(k); r(c); }); });
        assert.equal(code, 0);
        assert.equal(JSON.parse(fs.readFileSync(path.join(home, '.aos', 'go-gate-port.json'), 'utf8')).port, port);
    });
    test('/check honours profile off and still refuses store writes', async () => {
        profileOff();
        assert.equal((await post('/check', { command: 'npm publish' })).allow, true);
        assert.equal((await post('/check', { command: 'echo x > ~/.aos/gate/config.json' })).allow, false);
    });
});
