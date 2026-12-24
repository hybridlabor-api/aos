'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HOOK = path.join(ROOT, '.claude', 'hooks', 'rules-inject.mjs');
const { BLOCK, START, END, CLAUDE_DENY_RULES } = require('../lib/destructive-rules.js');
const { BLOCK: ROUTING_BLOCK, START: ROUTING_START, END: ROUTING_END } = require('../lib/routing-rules.js');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-inject-'));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const tmp = (n) => fs.mkdtempSync(path.join(base, `${n}-`));

const runHook = (hook, home, input) => spawnSync(process.execPath, [hook], { input, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
const bullets = (text) => text.split('\n').filter((l) => l.startsWith('- ')).length;
const stripped = (block, start, end) => block.replace(start, '').replace(end, '').trim();
const expectedRulesText = () => [stripped(BLOCK, START, END), stripped(ROUTING_BLOCK, ROUTING_START, ROUTING_END)].join('\n\n');
const ruleCount = bullets(stripped(BLOCK, START, END));

test('Claude Code / Codex: additionalContext carries the destructive rules from the single source', () => {
    const r = runHook(HOOK, tmp('h'), JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }));
    assert.strictEqual(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    const text = out.hookSpecificOutput.additionalContext;
    assert.strictEqual(text, expectedRulesText());
    assert.strictEqual(bullets(text), ruleCount);
    assert.ok(text.includes('plan-canvas'), 'routing block must mention plan-canvas');
    assert.ok(text.includes('## Tool routing (automatic)'), 'routing block heading must be present');
});

test('agy gets injectSteps; garbage or empty stdin still injects; never blocks', () => {
    const agy = JSON.parse(runHook(HOOK, tmp('h'), JSON.stringify({ conversationId: 'c1', workspacePaths: ['/x'] })).stdout);
    const text = agy.injectSteps[0].ephemeralMessage;
    assert.strictEqual(bullets(text), ruleCount);
    assert.ok(text.includes('## Tool routing (automatic)'), 'agy routing block heading must be present');
    for (const input of ['', 'not json']) {
        const r = runHook(HOOK, tmp('h'), input);
        assert.strictEqual(r.status, 0);
        assert.strictEqual(bullets(JSON.parse(r.stdout).hookSpecificOutput.additionalContext), ruleCount);
    }
});

test('rules-inject output contains the routing block with plan-canvas and agenttrail triggers', () => {
    const r = runHook(HOOK, tmp('h'), JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'plan' }));
    assert.strictEqual(r.status, 0);
    const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert.ok(text.includes('<!-- aos:routing:start -->') === false, 'markers should be stripped');
    assert.ok(text.includes('## Tool routing (automatic)'));
    assert.ok(text.includes('plan-canvas'));
    assert.ok(text.includes('agenttrail'));
    assert.ok(text.includes('Never a GO by side channel'));
});

test('installed layout: reads ~/.agents/lib, and fails open (no output, exit 0) when the text is missing', () => {
    const dir = tmp('inst');
    const hooks = path.join(dir, 'claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.copyFileSync(HOOK, path.join(hooks, 'rules-inject.mjs'));
    const missing = runHook(path.join(hooks, 'rules-inject.mjs'), dir, '{}');
    assert.strictEqual(missing.status, 0);
    assert.strictEqual(missing.stdout, '');
    fs.mkdirSync(path.join(dir, '.agents', 'lib'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'lib', 'destructive-rules.js'), path.join(dir, '.agents', 'lib', 'destructive-rules.js'));
    fs.copyFileSync(path.join(ROOT, 'lib', 'routing-rules.js'), path.join(dir, '.agents', 'lib', 'routing-rules.js'));
    const text = JSON.parse(runHook(path.join(hooks, 'rules-inject.mjs'), dir, '{}').stdout).hookSpecificOutput.additionalContext;
    assert.strictEqual(bullets(text), ruleCount);
    assert.ok(text.includes('## Tool routing (automatic)'), 'installed hook must inject routing block');
});

test('deny rules are home-level only, never a broad rm -rf prefix', () => {
    assert.ok(CLAUDE_DENY_RULES.includes('Bash(rm * ~)') && CLAUDE_DENY_RULES.includes('Bash(rm * "$HOME")'));
    for (const r of CLAUDE_DENY_RULES) {
        assert.match(r, /^Bash\(rm \* ("?)(~|\$HOME|\$\{HOME\})\/?\1\/?\)$/, r);
        assert.ok(!r.includes(':*'));
    }
});

// Runs the real installGlobalHooks against a throwaway HOME in a child process.
function install(home, steps = 'i.installGlobalHooks({ targetHome: process.env.HOME, targetGemini: require("path").join(process.env.HOME, ".gemini") });') {
    const code = `const i = require(${JSON.stringify(path.join(ROOT, 'installer.js'))}); ${steps}`;
    const r = spawnSync(process.execPath, ['-e', code], { env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
}

test('installer wires the hook on every harness, adds deny rules idempotently, records only what it added; uninstall keeps user rules', () => {
    const home = tmp('home');
    const settings = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ permissions: { deny: ['Bash(curl *)', 'Bash(rm * ~)'], allow: ['Bash(ls *)'] }, theme: 'dark' }));
    install(home);
    install(home);

    const s = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.strictEqual(s.theme, 'dark');
    assert.deepStrictEqual(s.permissions.allow, ['Bash(ls *)']);
    assert.deepStrictEqual([...s.permissions.deny].sort(), ['Bash(curl *)', ...CLAUDE_DENY_RULES].sort(), 'no duplicates, user rules kept');
    const cmds = s.hooks.UserPromptSubmit.flatMap((e) => e.hooks.map((h) => h.command));
    assert.strictEqual(cmds.filter((c) => c.includes('rules-inject.mjs')).length, 1);
    assert.ok(fs.existsSync(path.join(home, '.claude', 'hooks', 'rules-inject.mjs')));
    assert.ok(fs.existsSync(path.join(home, '.agents', 'lib', 'destructive-rules.js')));
    assert.ok(fs.existsSync(path.join(home, '.agents', 'lib', 'routing-rules.js')));

    assert.match(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'), /command = .*rules-inject\.mjs/);
    const agy = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'config', 'hooks.json'), 'utf8'));
    assert.ok(agy['aos-context'].PreInvocation.some((h) => h.command.includes('rules-inject.mjs')));

    const rec = JSON.parse(fs.readFileSync(path.join(home, '.agents', '.bdb-uninstall-records.json'), 'utf8')).claudeDeny;
    assert.ok(!rec.rules.includes('Bash(rm * ~)'), 'a rule the user already had is not AOS-owned');
    assert.strictEqual(rec.rules.length, CLAUDE_DENY_RULES.length - 1);

    const lines = spawnSync(process.execPath, ['-e', `console.log(JSON.stringify(require(${JSON.stringify(path.join(ROOT, 'lib', 'uninstall-records.js'))}).reverseClaudeDeny({ home: process.env.HOME, dryRun: false })))`],
        { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
    assert.strictEqual(lines.status, 0, lines.stderr);
    const after = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.deepStrictEqual([...after.permissions.deny].sort(), ['Bash(curl *)', 'Bash(rm * ~)']);
});

test('a settings.json that cannot be parsed or has a non-array deny is left untouched', () => {
    const ur = require('../lib/uninstall-records.js');
    const home = tmp('bad');
    const f = path.join(home, 'settings.json');
    for (const raw of ['{ nope', JSON.stringify({ permissions: { deny: 'x' } }), JSON.stringify({ permissions: 'x' })]) {
        fs.writeFileSync(f, raw);
        assert.deepStrictEqual(ur.addClaudeDeny({ home, settingsPath: f, rules: CLAUDE_DENY_RULES }), []);
        assert.strictEqual(fs.readFileSync(f, 'utf8'), raw);
    }
});

const BOTH = `${BLOCK}\n\n${ROUTING_BLOCK}`;
const DISPATCHER = path.join(ROOT, '.claude', 'hooks', 'aos-hooks.mjs');
const event = (o) => JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hi', ...o });
const runClaude = (home, o, ev = 'UserPromptSubmit') => spawnSync(process.execPath, [DISPATCHER, ev, 'rules-inject.mjs'], { input: event(o), env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
const project = (files) => {
    const dir = tmp('proj');
    fs.mkdirSync(path.join(dir, '.git'));
    for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
    return dir;
};

test('Claude Code: a CLAUDE.md that only links to AGENTS.md does not count as loaded, so the rules are injected', () => {
    const cwd = project({ 'AGENTS.md': BOTH, 'CLAUDE.md': '**Read [AGENTS.md](AGENTS.md) first.**\n' });
    const home = tmp('h');
    fs.writeFileSync(path.join(home, 'AGENTS.md'), BOTH);
    fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'See [AGENTS.md](AGENTS.md).\n');
    const text = JSON.parse(runClaude(home, { cwd }).stdout).hookSpecificOutput.additionalContext;
    assert.strictEqual(text, expectedRulesText());
});

test('Claude Code: rules in CLAUDE.md, an @import or a parent CLAUDE.md are not injected again', () => {
    assert.strictEqual(runClaude(tmp('h'), { cwd: project({ 'CLAUDE.md': BOTH }) }).stdout, '');
    assert.strictEqual(runClaude(tmp('h'), { cwd: project({ 'CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': BOTH }) }).stdout, '');
    const home = tmp('h');
    fs.mkdirSync(path.join(home, 'dev', 'x', '.git'), { recursive: true });
    fs.writeFileSync(path.join(home, 'CLAUDE.md'), BOTH);
    assert.strictEqual(runClaude(home, { cwd: path.join(home, 'dev', 'x') }).stdout, '');
    assert.notStrictEqual(runClaude(tmp('h'), { cwd: project({ 'CLAUDE.md': BLOCK }) }).stdout, '', 'one of the two blocks is not enough');
});

test('Codex: AGENTS.md up to the project root counts, CLAUDE.md and a home file outside the project do not', () => {
    const dir = project({ 'AGENTS.md': BOTH, 'src/deep/x.txt': '' });
    assert.strictEqual(runHook(HOOK, tmp('h'), event({ cwd: dir })).stdout, '');
    assert.strictEqual(runHook(HOOK, tmp('h'), event({ cwd: path.join(dir, 'src', 'deep') })).stdout, '');
    assert.notStrictEqual(runHook(HOOK, tmp('h'), event({ cwd: project({ 'CLAUDE.md': BOTH }) })).stdout, '');
    const home = tmp('h');
    fs.writeFileSync(path.join(home, 'AGENTS.md'), BOTH);
    fs.mkdirSync(path.join(home, 'dev'));
    assert.strictEqual(runHook(HOOK, home, event({ cwd: home })).stdout, '');
    assert.notStrictEqual(runHook(HOOK, home, event({ cwd: path.join(home, 'dev') })).stdout, '');
});

test('agy: RULES.md in the workspace counts', () => {
    const r = runHook(HOOK, tmp('h'), JSON.stringify({ conversationId: 'c1', workspacePaths: [project({ 'RULES.md': BOTH })] }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
});

test('a prompt about a plan gets the plan-canvas reminder on every such prompt, other prompts do not', async () => {
    const { planReminder } = await import(require('url').pathToFileURL(HOOK).href);
    for (const p of ['Plan', 'mach mir einen Plan', 'wir planen das morgen', 'Pläne?', 'give me a roadmap', 'plan: move the host']) assert.ok(planReminder(p), p);
    for (const p of ['hi', 'explanation', 'planet', 'open plan-canvas', 'read docs/plan.mdx', 'planlos', '<task-notification> plan done', '[a2a from x] plan', undefined]) assert.strictEqual(planReminder(p), '', String(p));
    const home = tmp('h');
    runClaude(home, { session_id: 's', cwd: home });
    for (let i = 0; i < 2; i++) assert.match(runClaude(home, { session_id: 's', cwd: home, prompt: 'neuer Plan bitte' }).stdout, /put the plan in plan-canvas/);
    assert.strictEqual(runClaude(home, { session_id: 's', cwd: home }).stdout, '');
});

test('ExitPlanMode is sent back once per session, and only when the plan is not on the canvas', () => {
    const home = tmp('h');
    const log = path.join(home, 'session.jsonl');
    const exit = (id, lines, h = home) => {
        fs.writeFileSync(log, lines.join('\n'));
        return runClaude(h, { hook_event_name: 'PreToolUse', tool_name: 'ExitPlanMode', tool_input: {}, session_id: id, transcript_path: log }, 'PreToolUse');
    };
    const rulesOnly = JSON.stringify({ attachment: { content: ROUTING_BLOCK } });
    const opened = JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cd "/x" && aos-plan-canvas open plan.md --await' } }] } });
    assert.strictEqual(exit('a', [rulesOnly]).status, 0, 'plan-canvas not installed');
    fs.mkdirSync(path.join(home, '.agents', 'skills', 'plan-canvas'), { recursive: true });
    const first = exit('a', [rulesOnly]);
    assert.strictEqual(first.status, 2);
    assert.match(first.stderr, /aos-plan-canvas open/);
    assert.strictEqual(exit('a', [rulesOnly]).status, 0, 'second try passes');
    assert.strictEqual(exit('b', [rulesOnly, opened]).status, 0, 'canvas was opened');
    const noLog = runClaude(home, { hook_event_name: 'PreToolUse', tool_name: 'ExitPlanMode', session_id: 'c' }, 'PreToolUse');
    assert.strictEqual(noLog.status, 0, 'no transcript: fail open');
});

test('rules-inject: once per session; SessionStart clear/compact re-arms it; other sessions are independent', () => {
    const home = tmp('once');
    const run = (o) => runHook(HOOK, home, JSON.stringify(o)).stdout;
    const p = (id) => ({ hook_event_name: 'UserPromptSubmit', session_id: id, prompt: 'hi' });
    assert.ok(run(p('s1')).includes('additionalContext'));
    assert.strictEqual(run(p('s1')), '', 'second prompt of the same session injects nothing');
    assert.ok(run(p('s2')).includes('additionalContext'), 'a new session injects again');
    assert.strictEqual(run({ hook_event_name: 'SessionStart', session_id: 's1', source: 'resume' }), '');
    assert.strictEqual(run(p('s1')), '', 'resume keeps the marker');
    assert.strictEqual(run({ hook_event_name: 'SessionStart', session_id: 's1', source: 'compact' }), '', 'SessionStart prints nothing');
    assert.ok(run(p('s1')).includes('additionalContext'), 'compact re-arms');
    run({ hook_event_name: 'SessionStart', session_id: 's1', source: 'clear' });
    assert.ok(run(p('s1')).includes('additionalContext'), 'clear re-arms');
    assert.ok(run({ conversationId: 'c9', workspacePaths: ['/x'] }).includes('injectSteps'));
    assert.strictEqual(run({ conversationId: 'c9', workspacePaths: ['/x'] }), '', 'agy: once per conversation');
});

test('rules-inject: markers older than 7 days are removed', () => {
    const home = tmp('ttl');
    const dir = path.join(home, '.aos', 'state', 'rules-seen');
    fs.mkdirSync(dir, { recursive: true });
    const old = path.join(dir, 'old');
    fs.writeFileSync(old, '1');
    const t = new Date(Date.now() - 8 * 24 * 3600 * 1000);
    fs.utimesSync(old, t, t);
    runHook(HOOK, home, JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'new', prompt: 'x' }));
    assert.ok(!fs.existsSync(old));
    assert.ok(fs.existsSync(path.join(dir, 'new')));
});

test('session-cap: small context profile caps SessionStart text at 1000 chars, default 2000', async () => {
    const { sessionStartCap, capText } = await import(path.join(ROOT, '.claude', 'hooks', 'session-cap.mjs'));
    const home = tmp('cap');
    assert.strictEqual(sessionStartCap(home), 2000);
    fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
    fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({ context: 'small' }));
    assert.strictEqual(sessionStartCap(home), 1000);
    assert.strictEqual(capText('x'.repeat(3000), home).length, 1000);
    fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({ context: 'worker' }));
    assert.strictEqual(sessionStartCap(home), 2000);
});
