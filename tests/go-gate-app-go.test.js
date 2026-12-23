// A GO typed in T3 Code or B3 Code: accepted with the app's own proof that a human sent it, never without.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

let sqlite = null;
try { sqlite = require('node:sqlite'); } catch { /* Node < 22.5: the database cases are skipped */ }
const skip = sqlite ? false : 'node:sqlite is not available';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-appgo-'));
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
const t = path.join(home, 's.jsonl');
const SID = 'sess-1';
const AT = Date.parse('2026-01-02T10:00:10.000Z');
const iso = (ms) => new Date(ms).toISOString();
let gate;

before(async () => {
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    gate = await import(pathToFileURL(path.resolve(__dirname, '..', '.claude', 'hooks', 'go-gate.mjs')).href);
});
after(() => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(home, { recursive: true, force: true });
});
beforeEach(() => { for (const d of ['.t3', '.b3']) fs.rmSync(path.join(home, d), { recursive: true, force: true }); });

const entry = (o = {}) => ({ type: 'user', uuid: 'u1', sessionId: SID, entrypoint: 't3-code', promptSource: 'sdk', turnOrigin: 'sdk', timestamp: iso(AT), message: { role: 'user', content: 'GO' }, ...o });
const queued = (a = {}) => ({ type: 'attachment', uuid: 'a1', sessionId: SID, entrypoint: 't3-code', timestamp: iso(AT), attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'GO', timestamp: iso(AT), ...a } });
const isGo = (...entries) => { fs.writeFileSync(t, entries.map((e) => JSON.stringify(e)).join('\n') + '\n'); return gate.lastUserMessageIsGo(t).ok; };

function store(messages, { dir = '.t3', sid = SID } = {}) {
    const d = path.join(home, dir, 'userdata');
    fs.mkdirSync(d, { recursive: true });
    const db = new sqlite.DatabaseSync(path.join(d, 'statev2.sqlite'));
    db.exec('CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, role TEXT, created_at TEXT, payload_json TEXT); CREATE TABLE orchestration_v2_projection_provider_threads (thread_id TEXT, payload_json TEXT)');
    db.prepare('INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?)').run('th', JSON.stringify({ nativeThreadRef: { nativeId: sid } }));
    messages.forEach((m, i) => {
        const p = { createdBy: 'user', creationSource: 'web', text: 'GO', createdAt: iso(AT - 5000), ...m };
        db.prepare('INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, ?, ?)').run(`m${i}`, 'th', 'user', p.createdAt, JSON.stringify(p));
    });
    db.close();
}

test('origin human from the app counts, the same entry without it does not', () => {
    const origin = { kind: 'human' };
    assert.equal(isGo(entry({ origin, turnOrigin: 'human' })), true);
    assert.equal(isGo(queued({ origin })), true);
    assert.equal(isGo(entry()), false);
    assert.equal(isGo(queued()), false);
    assert.equal(isGo(entry({ origin, turnOrigin: 'human', entrypoint: 'sdk-cli' })), false, 'a headless SDK run stays out');
    assert.equal(isGo(entry({ origin: { kind: 'peer' }, turnOrigin: 'peer' })), false);
});

for (const dir of ['.t3', '.b3']) test(`${dir}: the app database confirms a human GO, direct and queued`, { skip }, () => {
    store([{ text: 'please ship it', createdAt: iso(AT - 60000) }, {}], { dir });
    assert.equal(isGo(entry()), true);
    assert.equal(isGo(queued()), true);
});

test('database says otherwise: blocked', { skip }, () => {
    const cases = {
        agent: [{ createdBy: 'agent', creationSource: 'mcp' }],
        'other source': [{ creationSource: 'mcp' }],
        'sent from another thread': [{ senderThreadId: 'x' }],
        scheduled: [{ scheduledTaskId: 'x' }],
        guest: [{ context: { guest: { name: 'x' } } }],
        'other text': [{ text: 'no' }],
        'agent GO after a human GO': [{ createdAt: iso(AT - 9000) }, { createdBy: 'agent', creationSource: 'mcp' }],
        'sent after the entry': [{ createdAt: iso(AT + 5000) }],
        'older than an hour': [{ createdAt: iso(AT - 3700000) }],
        empty: [],
    };
    for (const [name, messages] of Object.entries(cases)) {
        fs.rmSync(path.join(home, '.t3'), { recursive: true, force: true });
        store(messages);
        assert.equal(isGo(entry()), false, name);
        assert.equal(isGo(queued()), false, `${name}, queued`);
    }
});

test('entries the app database must never vouch for', { skip }, () => {
    store([{}]);
    for (const o of [{ entrypoint: 'sdk-cli' }, { entrypoint: undefined }, { sessionId: 'other' }, { isMeta: true }, { sourceToolUseID: 'x' }, { scheduledTaskId: 'x' }, { promptSource: 'system' }, { turnOrigin: 'task_notification' }, { origin: { kind: 'peer' } }, { timestamp: 'nope' }]) assert.equal(isGo(entry(o)), false, JSON.stringify(o));
    assert.equal(isGo(entry(), { type: 'user', uuid: 'u2', sessionId: SID, entrypoint: 't3-code', promptSource: 'sdk', turnOrigin: 'sdk', timestamp: iso(AT + 1000), message: { role: 'user', content: 'wait' } }), false, 'a later message closes it');
});

test('unreadable database or unknown schema: blocked', { skip }, () => {
    const d = path.join(home, '.t3', 'userdata');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'statev2.sqlite'), 'not a database');
    assert.equal(isGo(entry()), false);
    fs.rmSync(path.join(d, 'statev2.sqlite'));
    new sqlite.DatabaseSync(path.join(d, 'statev2.sqlite')).close();
    assert.equal(isGo(entry()), false);
});

test('gogate off typed in the app counts with the same proof, direct and queued, never without it', { skip }, () => {
    const off = 'gogate off';
    const direct = entry({ message: { role: 'user', content: off } }), waiting = queued({ prompt: off });
    const cmds = (e) => { fs.writeFileSync(t, JSON.stringify(e) + '\n'); return gate.claudeGogateCommands(t).map((c) => [c.parsed.cmd, c.strict]); };
    for (const e of [direct, waiting]) assert.deepEqual(cmds(e), [], 'no database');
    store([{ text: off }]);
    for (const e of [direct, waiting]) assert.deepEqual(cmds(e), [['off', true]]);
    fs.rmSync(path.join(home, '.t3'), { recursive: true, force: true });
    store([{ text: off, createdBy: 'agent', creationSource: 'mcp' }]);
    for (const e of [direct, waiting]) assert.deepEqual(cmds(e), [], 'sent by an agent');
});
