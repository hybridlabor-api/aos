const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('repo .claude/settings.json has no hooks key (installed hooks are the only source)', () => {
    const s = readJson('.claude/settings.json');
    assert.ok(!('hooks' in s), 'hooks belong in config/claude-hooks.json, or they run twice in an AOS checkout');
    assert.ok(Array.isArray(s.permissions && s.permissions.allow));
});

test('config/claude-hooks.json is the hook template: hooks only, matcher-partitioned entries per event', () => {
    const t = readJson('config/claude-hooks.json');
    assert.deepStrictEqual(Object.keys(t), ['hooks']);
    // PreToolUse is partitioned by matcher: Bash, file writes, Agent|Task, ExitPlanMode
    assert.strictEqual(t.hooks.PreToolUse.length, 4, 'four PreToolUse entries partitioned by matcher');
    const [preBash, preWrite, preAgent, prePlan] = t.hooks.PreToolUse;
    assert.strictEqual(preBash.matcher, 'Bash');
    assert.strictEqual(preWrite.matcher, 'Write|Edit|MultiEdit|NotebookEdit');
    assert.strictEqual(preAgent.matcher, 'Agent|Task');
    assert.strictEqual(prePlan.matcher, 'ExitPlanMode');
    // PostToolUse only runs for Agent|Task (subagent completion)
    assert.strictEqual(t.hooks.PostToolUse.length, 1);
    assert.strictEqual(t.hooks.PostToolUse[0].matcher, 'Agent|Task');
    // Stop, SessionStart, UserPromptSubmit, SessionEnd have one entry each
    for (const event of ['Stop', 'SessionStart', 'UserPromptSubmit', 'SessionEnd']) {
        assert.strictEqual(t.hooks[event].length, 1, `${event}: one entry`);
    }
    // No Notification, SubagentStop entries (trail-relay removed)
    assert.ok(!t.hooks.Notification, 'Notification: no trail-relay');
    assert.ok(!t.hooks.SubagentStop, 'SubagentStop: removed');
    // Each entry has at most one aos-hooks.mjs dispatcher call. The Bash
    // PreToolUse entry additionally carries the direct go-gate-hook.mjs
    // (daemon) call ahead of its dispatcher.
    for (const [event, entries] of Object.entries(t.hooks)) {
        for (const entry of entries) {
            const dispatchers = entry.hooks.filter((h) => h.command.includes('aos-hooks.mjs'));
            assert.ok(dispatchers.length <= 1, `${event}: at most one dispatcher per entry`);
            for (const h of entry.hooks) {
                assert.ok(h.command.includes('aos-hooks.mjs') || h.command.includes('go-gate-hook.mjs'), `${event}: dispatcher or go-gate-hook entry`);
            }
        }
    }
});

test('the installer reads the template from config/claude-hooks.json', () => {
    const src = fs.readFileSync(path.join(ROOT, 'installer.js'), 'utf8');
    assert.match(src, /path\.join\(srcDir, 'config', 'claude-hooks\.json'\)/);
    assert.ok(!/path\.join\(srcDir, '\.claude', 'settings\.json'\)/.test(src));
});

test('npm pack ships config/claude-hooks.json', () => {
    const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.strictEqual(r.status, 0, r.stderr);
    const files = JSON.parse(r.stdout)[0].files.map((f) => f.path);
    assert.ok(files.includes('config/claude-hooks.json'));
});
