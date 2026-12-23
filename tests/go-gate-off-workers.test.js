// A gate profile the human set to off must reach delegated workers too (go-check.mjs, aos-acp.mjs). Temp HOME.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BIN = path.resolve(__dirname, '..', 'bin');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-gateoff-w-'));
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const run = (args) => JSON.parse(spawnSync(process.execPath, args, { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8', timeout: 20000 }).stdout);
const check = (command) => run([path.join(BIN, 'go-check.mjs'), '--session', 'w1', '--command', command]).ok;
const acp = (command, adapter = 'claude') => run(['--input-type=module', '-e', `
    const { decidePermission } = await import(${JSON.stringify(require('node:url').pathToFileURL(path.join(BIN, 'aos-acp.mjs')).href)});
    const options = [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }];
    console.log(JSON.stringify(await decidePermission({ toolCall: { rawInput: { command: ${JSON.stringify(command)} } }, options }, { name: 'w1', allowDefault: 'deny', adapter: ${JSON.stringify(adapter)} })));
`]).outcome.optionId === 'yes';

test('workers follow profile off; widening the gate stays blocked', () => {
    for (const ok of [check, acp]) assert.equal(ok('git push origin main'), false, `${ok.name}: gate on`);
    const dir = path.join(home, '.aos', 'gate');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
        version: 1, profile: 'off', set_at: new Date(Date.now() - 1000).toISOString(), expires_at: new Date(Date.now() + 600000).toISOString(),
    }), { mode: 0o600 });
    for (const ok of [check, acp]) {
        assert.equal(ok('git push origin main'), true, `${ok.name}: profile off`);
        assert.equal(ok('aos-gate grant publish --for 1h'), false, `${ok.name}: self-widening`);
    }
});

test('workers follow the installer choice: off everywhere, or on in single harnesses only', () => {
    fs.rmSync(path.join(home, '.aos'), { recursive: true, force: true });
    fs.mkdirSync(path.join(home, '.aos'));
    const set = (st) => fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify(st));
    set({ gate: 'on', gateHarnesses: ['codex'] });
    assert.equal(acp('git push origin main', 'codex'), false);
    assert.equal(acp('git push origin main', 'opencode'), true);
    assert.equal(check('git push origin main'), false, 'unknown harness: the gate is on');
    set({ gate: 'off' });
    for (const ok of [check, acp]) assert.equal(ok('git push origin main'), true, ok.name);
    for (const c of ['echo x > ~/.aos/v5-settings.json', 'cd ~/.aos && cp /tmp/x v5-settings.json']) assert.equal(check(c), false, c);
    assert.equal(check('cat ~/.aos/v5-settings.json'), true);
});
