// OpenCode 2 adapter: V2 hooks and events reach the V1 hook set, with a fake V2 context.
const { test, before } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

let v2;
before(async () => { v2 = await import(pathToFileURL(path.join(__dirname, '..', '.opencode', 'plugins', 'lib', 'opencode-v2.js')).href); });

async function boot(hooks = {}, opts) {
    const on = {}, sent = [], calls = [];
    const rec = (name) => async (...a) => { calls.push([name, ...a]); await hooks[name]?.(...a); };
    let client;
    const ctx = {
        location: { directory: '/p' },
        session: {
            hook: async (n, f) => { on[n] = f; },
            get: async ({ sessionID }) => ({ id: sessionID }),
            context: async () => [{ id: 'u', type: 'user', text: 'hi' }, { id: 's', type: 'synthetic', text: 'note' }, { id: 'a', type: 'assistant', content: [{ type: 'text', text: 'yo' }] }],
            synthetic: async (a) => { sent.push(a); return { id: 'syn1' }; },
        },
        tool: { hook: async (n, f) => { on[n] = f; } },
        event: { subscribe: async function* () { yield { type: 'session.created', data: { sessionID: 'c1', parentID: 'p1' } }; yield { type: 'session.execution.succeeded', data: { sessionID: 'c1' } }; } },
    };
    const stop = await v2.setupV2(ctx, async (input) => {
        client = input.client;
        return Object.fromEntries(['chat.message', 'tool.execute.before', 'tool.execute.after', 'event'].map((n) => [n, rec(n)]));
    }, opts);
    await new Promise((r) => setImmediate(r));
    return { on, sent, client, stop, of: (n) => calls.filter((c) => c[0] === n) };
}

test('tools keep their V1 names and file key, and a throwing gate blocks', async () => {
    const b = await boot({ 'tool.execute.before': (i, o) => { if (o.args.command === 'bad') throw new Error('blocked'); } });
    await b.on['execute.before']({ tool: 'shell', sessionID: 's', id: 'c', input: { command: 'ls' } });
    await b.on['execute.before']({ tool: 'edit', sessionID: 's', id: 'c', input: { path: '/x' } });
    await b.on['execute.before']({ tool: 'subagent', sessionID: 's', id: 'c', input: {} });
    assert.deepEqual(b.of('tool.execute.before').map((c) => c[1].tool), ['bash', 'edit', 'task']);
    assert.equal(b.of('tool.execute.before')[1][2].args.filePath, '/x');
    await assert.rejects(b.on['execute.before']({ tool: 'shell', sessionID: 's', id: 'c', input: { command: 'bad' } }), /blocked/);
});

test('an agent cannot send gate text to a session, other prompts pass', async () => {
    const b = await boot({}, { isGateText: (t) => /^(go|gogate off)$/i.test(t) });
    for (const tool of ['opencode_session_prompt', 'opencode.session.create', 'session_command']) {
        for (const text of ['GO', 'gogate off']) await assert.rejects(b.on['execute.before']({ tool, sessionID: 's', id: 'c', input: { text } }), /typed by the human/);
        await b.on['execute.before']({ tool, sessionID: 's', id: 'c', input: { text: 'please review' } });
    }
});

test('text added by chat.message goes into the next step once', async () => {
    const b = await boot({ 'chat.message': (i, o) => { o.parts.push({ type: 'text', text: 'ctx', synthetic: true }); } });
    await b.on.prompt({ sessionID: 's', messageID: 'm', prompt: { text: 'hi' } });
    const step = { sessionID: 's', messages: [] };
    await b.on['experimental.step'](step);
    await b.on['experimental.step'](step);
    assert.deepEqual(step.messages.map((m) => m.text), ['ctx']);
});

test('messages, prompts and events are translated', async () => {
    const b = await boot();
    const { data } = await b.client.session.messages({ path: { id: 's' } });
    assert.deepEqual(data.map((m) => m.info.role), ['user', 'user', 'assistant']);
    assert.equal(data[1].parts[0].synthetic, true);
    assert.equal(data[2].info.parentID, 's');
    const r = await b.client.session.prompt({ path: { id: 's' }, body: { noReply: true, parts: [{ type: 'text', text: 'x', synthetic: true, metadata: { aos_bus: 1 } }] } });
    assert.equal(r.data.info.parentID, 'syn1');
    assert.deepEqual(b.sent, [{ sessionID: 's', text: 'x', metadata: { aos_bus: 1 }, resume: false }]);
    assert.deepEqual(b.of('event').map((c) => [c[1].event.type, c[1].event.properties.info.id]), [['session.created', 'c1'], ['session.idle', 'c1']]);
    b.stop();
});
