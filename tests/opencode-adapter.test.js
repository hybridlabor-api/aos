// The OpenCode plugin is a thin adapter over the shared .claude/hooks pure functions:
// per-session GO state, shared commit/env rules, trail events, one-shot memB identity.
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { DatabaseSync } = require('node:sqlite');

const PLUGIN = path.join(__dirname, '..', '.opencode', 'plugins', 'bdb-aos.js');
const ENV_KEYS = ['HOME', 'USERPROFILE', 'AOS_SESSION_NAME', 'AOS_ACP_CLIENT', 'XDG_DATA_HOME', 'AGENTTRAIL_PORT'];

let home, saved, server, trail;
beforeEach(async () => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-oc-adapter-'));
    for (const k of ENV_KEYS.slice(1)) delete process.env[k];
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    trail = [];
    server = http.createServer((req, res) => {
        let b = '';
        req.on('data', (c) => { b += c; });
        req.on('end', () => { try { trail.push(JSON.parse(b)); } catch {} res.end('ok'); });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    process.env.AGENTTRAIL_PORT = String(server.address().port);
});
afterEach(async () => {
    await new Promise((r) => server.close(r));
    for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    fs.rmSync(home, { recursive: true, force: true });
});

const load = async () => {
    const mod = await import(`file://${PLUGIN}`);
    const client = { session: { messages: async () => ({ data: [] }), get: async () => ({ data: { title: '' } }), prompt: async () => ({}) } };
    return { mod, hooks: await mod.default.server({ directory: home, client, $: null }) };
};
const say = (hooks, sessionID, text, messageID = 'msg_1') =>
    hooks['chat.message']({ sessionID, messageID }, { parts: [{ type: 'text', text }] });
const bash = (hooks, sessionID, command) =>
    hooks['tool.execute.before']({ tool: 'bash', sessionID, callID: `c-${Math.random()}` }, { args: { command } });
const edit = (hooks, tool, filePath) =>
    hooks['tool.execute.before']({ tool, sessionID: 's1', callID: `c-${Math.random()}` }, { args: { filePath } });
const waitFor = async (pred) => {
    for (let i = 0; i < 50 && !pred(); i++) await new Promise((r) => setTimeout(r, 20));
};

describe('OpenCode adapter', () => {
    test('module exposes only the default export', async () => {
        const { mod } = await load();
        assert.deepEqual(Object.keys(mod), ['default']);
    });

    test('GO is per session', async () => {
        const { hooks } = await load();
        await say(hooks, 's1', 'GO');
        await assert.rejects(bash(hooks, 's2', 'git push origin main'), /Blocked by BDB go-gate/);
        await bash(hooks, 's1', 'git push origin main');
    });

    test('a later non-GO prompt closes the gate again', async () => {
        const { hooks } = await load();
        await say(hooks, 's1', 'GO');
        await say(hooks, 's1', 'hello there', 'msg_2');
        await assert.rejects(bash(hooks, 's1', 'git push origin main'), /Blocked by BDB go-gate/);
    });

    test('session.messages fallback reads the SDK {info, parts} shape', async () => {
        const { mod } = await load();
        const client = { session: { get: async () => ({ data: { title: '' } }), messages: async () => ({ data: [{ info: { role: 'user' }, parts: [{ type: 'text', text: 'GO' }] }] }) } };
        const hooks = await mod.default.server({ directory: home, client });
        await bash(hooks, 's9', 'git push origin main');
    });

    test('env files are protected, templates and sources pass', async () => {
        const { hooks } = await load();
        await assert.rejects(edit(hooks, 'write', '/srv/app/.env'), /env-file-protection/);
        await edit(hooks, 'edit', '/srv/app/.env.example');
        await edit(hooks, 'write', '/srv/app/src/a.js');
    });

    test('conventional commits are enforced, other bash passes', async () => {
        const { hooks } = await load();
        await assert.rejects(bash(hooks, 's1', 'git commit -m "added stuff"'), /conventional-commits/);
        await bash(hooks, 's1', 'git commit -m "fix: x"');
        await bash(hooks, 's1', 'ls -la');
    });

    test('session events reach the trail', async () => {
        const { hooks } = await load();
        await hooks.event({ event: { type: 'session.created', properties: { info: { id: 'root' } } } });
        await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'root' } } });
        await hooks.event({ event: { type: 'session.created', properties: { info: { id: 'kid', parentID: 'root' } } } });
        await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'kid' } } });
        await hooks.event({ event: { type: 'permission.updated', properties: { sessionID: 'root', title: 'run it' } } });
        await waitFor(() => trail.length >= 5);
        const names = trail.map((e) => `${e.session_id}:${e.hook_event_name}`);
        assert.deepEqual(names.sort(), ['kid:SessionStart', 'kid:SubagentStop', 'root:Notification', 'root:SessionStart', 'root:Stop']);
        assert.ok(trail.every((e) => e.agent === 'opencode'));
    });

    test('memB identity is injected once per session', async () => {
        fs.mkdirSync(path.join(home, '.MemBDB'));
        fs.writeFileSync(path.join(home, '.MemBDB', 'ambient-persona.txt'), 'Persona line for tests\n');
        const db = new DatabaseSync(path.join(home, '.MemBDB', 'memb.db'));
        db.exec('CREATE TABLE memb_vectors(id TEXT PRIMARY KEY, collection TEXT, vector BLOB, payload TEXT, created_at TEXT)');
        db.close();
        const { hooks } = await load();
        const parts = async (sid, text) => {
            const out = { parts: [{ type: 'text', text }] };
            await hooks['chat.message']({ sessionID: sid, messageID: 'm' }, out);
            return out.parts.filter((p) => p.synthetic && p.text.includes('Persona line for tests'));
        };
        assert.equal((await parts('s1', 'hi')).length, 1);
        assert.equal((await parts('s1', 'hi again')).length, 0);
        assert.equal((await parts('s2', 'hi')).length, 1);
    });

    test('a prompt about a plan gets the plan-canvas reminder, every time and only then', async () => {
        const { hooks } = await load();
        const reminders = async (text) => {
            const out = { parts: [{ type: 'text', text }] };
            await hooks['chat.message']({ sessionID: 'sp', messageID: 'm' }, out);
            return out.parts.filter((p) => p.synthetic && p.text.includes('put the plan in plan-canvas')).length;
        };
        assert.deepEqual([await reminders('hi'), await reminders('mach einen Plan'), await reminders('another plan'), await reminders('thanks')], [0, 1, 1, 0]);
    });

    test('F9: injected parts carry OpenCode-valid ids (prt_ part, the message id), never a made-up one', async () => {
        const { hooks } = await load();
        const out = { parts: [{ type: 'text', text: 'hello' }] };
        await hooks['chat.message']({ sessionID: 'sv', messageID: 'msg_abc' }, out);
        const injected = out.parts.filter((p) => p.synthetic);
        assert.ok(injected.length >= 1, 'rules block injected');
        for (const p of injected) {
            assert.match(p.id, /^prt_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
            assert.equal(p.messageID, 'msg_abc');
        }
        assert.equal(new Set(injected.map((p) => p.id)).size, injected.length, 'ids unique');
    });

    test('GO <name> mints an OpenCode token, never from an ACP worker', async () => {
        const { hooks } = await load();
        await say(hooks, 's1', 'GO worker-1', 'msg_1');
        const file = path.join(home, '.aos', 'go', 'worker-1.token');
        const tok = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.deepEqual([tok.issuer, tok.master_session_id, tok.master_message_id], ['opencode', 's1', 'msg_1']);
        fs.rmSync(file);
        process.env.AOS_ACP_CLIENT = '1';
        await say(hooks, 's1', 'GO worker-1', 'msg_2');
        assert.equal(fs.existsSync(file), false);
    });

    test('a session created with a parent never mints a token', async () => {
        const { hooks } = await load();
        await hooks.event({ event: { type: 'session.created', properties: { info: { id: 'kid', parentID: 'root' } } } });
        await say(hooks, 'kid', 'GO worker-1');
        assert.equal(fs.existsSync(path.join(home, '.aos', 'go', 'worker-1.token')), false);
    });

    test('subagent sessions ignore the literal-GO cache and fallback', async () => {
        const { mod } = await load();
        const get = async ({ path: p }) => ({ data: { title: '', parentID: p.id === 'lazy' ? 'root' : undefined } });
        const msgs = async () => ({ data: [{ info: { role: 'user' }, parts: [{ type: 'text', text: 'GO' }] }] });
        const hooks = await mod.default.server({ directory: home, client: { session: { get, messages: msgs } } });
        await hooks.event({ event: { type: 'session.created', properties: { info: { id: 'kid', parentID: 'root' } } } });
        await say(hooks, 'kid', 'GO');
        await assert.rejects(bash(hooks, 'kid', 'git push origin main'), /Blocked by BDB go-gate/);
        await assert.rejects(bash(hooks, 'lazy', 'git push origin main'), /Blocked by BDB go-gate/);
        await bash(hooks, 'root', 'git push origin main');
    });

    test('fallback stops at an empty newest user message', async () => {
        const { mod } = await load();
        const user = (t) => ({ info: { role: 'user' }, parts: t ? [{ type: 'text', text: t }] : [{ type: 'file' }] });
        const client = { session: { get: async () => ({ data: { title: '' } }), messages: async () => ({ data: [user('GO'), user('')] }) } };
        const hooks = await mod.default.server({ directory: home, client });
        await assert.rejects(bash(hooks, 's1', 'git push origin main'), /Blocked by BDB go-gate/);
    });

    test('multiedit and patch text are env-protected', async () => {
        const { hooks } = await load();
        await assert.rejects(edit(hooks, 'multiedit', '/srv/app/.env'), /env-file-protection/);
        const patch = (patchText) => hooks['tool.execute.before']({ tool: 'patch', sessionID: 's1', callID: 'c' }, { args: { patchText } });
        await assert.rejects(patch('*** Begin Patch\n*** Update File: /srv/app/.env\n*** End Patch'), /env-file-protection/);
        await patch('*** Begin Patch\n*** Add File: /srv/app/a.js\n*** End Patch');
    });

    test('an unanswerable session.get makes the session token-only', async () => {
        const { mod } = await load();
        for (const get of [async () => { throw new Error('down'); }, async () => ({}), async () => ({ error: 'x' })]) {
            const hooks = await mod.default.server({ directory: home, client: { session: { get, messages: async () => ({ data: [] }) } } });
            await say(hooks, 's1', 'GO');
            await assert.rejects(bash(hooks, 's1', 'git push origin main'), /Blocked by BDB go-gate/);
        }
        const hooks = await mod.default.server({ directory: home, client: { session: { get: async () => { throw new Error('down'); }, messages: async () => ({ data: [] }) } } });
        process.env.AOS_SESSION_NAME = 'worker-1';
        const tok = path.join(home, '.aos', 'go', 'worker-1.token');
        fs.mkdirSync(path.dirname(tok), { recursive: true });
        const m = path.join(home, 'm.jsonl');
        fs.writeFileSync(m, JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'GO worker-1' } }) + '\n');
        fs.writeFileSync(tok, JSON.stringify({ target: 'worker-1', issued_at: new Date().toISOString(), master_transcript: m }));
        await bash(hooks, 's1', 'git push origin main');
    });

    test('patch Move to targets are env-protected', async () => {
        const { hooks } = await load();
        const patch = (patchText) => hooks['tool.execute.before']({ tool: 'apply_patch', sessionID: 's1', callID: 'c' }, { args: { patchText } });
        await assert.rejects(patch('*** Update File: a.js\n*** Move to: /srv/app/.env'), /env-file-protection/);
    });

    test('patch Delete File and indented lines, and the go-gate store, are protected (WP-9b)', async () => {
        const { hooks } = await load();
        const patch = (patchText) => hooks['tool.execute.before']({ tool: 'apply_patch', sessionID: 's1', callID: 'c' }, { args: { patchText } });
        await assert.rejects(patch('*** Begin Patch\n*** Delete File: /srv/app/.env\n*** End Patch'), /env-file-protection/);
        await assert.rejects(patch('*** Begin Patch\n  *** Add File: /h/.aos/gate/trail-credential.json\n*** End Patch'), /go-gate store/);
        await assert.rejects(patch('*** Begin Patch\n*** Delete File: /h/.aos/go/s1.click-x.json\n*** End Patch'), /go-gate store/);
        await patch('*** Begin Patch\n*** Delete File: /srv/app/a.js\n*** End Patch');
        await assert.rejects(hooks['tool.execute.before']({ tool: 'write', sessionID: 's1', callID: 'c' }, { args: { filePath: '/h/.aos/gate/x.json' } }), /go-gate store/);
    });
});

// mcsc's opencode adapter starts the worker without MCP servers unless req.mcp === true.
describe('mcsc opencode adapter: MCP servers off by default', { skip: process.platform === 'win32' }, () => {
    const ADAPTER = path.join(__dirname, '..', 'mcps', 'mcsc', 'packages', 'core', 'src', 'adapters', 'opencode.js');
    const delegateWith = async (req, extraEnv = {}) => {
        const bin = path.join(home, 'bin');
        const out = path.join(home, 'oc-env.txt');
        fs.mkdirSync(bin, { recursive: true });
        fs.writeFileSync(path.join(bin, 'opencode'), `#!/bin/sh\nprintf '%s' "$OPENCODE_CONFIG_CONTENT" > ${JSON.stringify(out)}\n`, { mode: 0o755 });
        const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, OPENCODE_CONFIG_CONTENT: '', ...extraEnv };
        const prev = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
        Object.assign(process.env, env);
        try {
            const { delegate } = await import(`file://${ADAPTER}`);
            const r = await delegate({ prompt: 'hi', cwd: path.join(home, 'proj'), ...req });
            assert.equal(r.exit, 0, r.output);
            return fs.readFileSync(out, 'utf8');
        } finally {
            for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
        }
    };
    beforeEach(() => {
        const dir = path.join(home, '.config', 'opencode');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'opencode.jsonc'), '{ broken');
        fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify({ mcp: { aos: { type: 'local' }, deja: { type: 'local' } } }));
        fs.mkdirSync(path.join(home, 'proj'), { recursive: true });
        fs.writeFileSync(path.join(home, 'proj', 'opencode.jsonc'), '// project\n{"mcp": {"memb_mcp": {"type": "local"},},}\n');
    });

    test('default: every server from the global and project files is disabled', async () => {
        const cfg = JSON.parse(await delegateWith({}));
        assert.deepEqual(cfg.mcp, { aos: { enabled: false }, deja: { enabled: false }, memb_mcp: { enabled: false } });
    });

    test('mcp: true leaves OPENCODE_CONFIG_CONTENT alone', async () => {
        assert.equal(await delegateWith({ mcp: true }), '');
    });

    test('a caller-set OPENCODE_CONFIG_CONTENT is merged, its own fields win', async () => {
        const cfg = JSON.parse(await delegateWith({}, { OPENCODE_CONFIG_CONTENT: '{"model":"m","mcp":{"deja":{"timeout":5}}}' }));
        assert.equal(cfg.model, 'm');
        assert.deepEqual(cfg.mcp.deja, { enabled: false, timeout: 5 });
        assert.deepEqual(cfg.mcp.aos, { enabled: false });
    });
});
