// aos-uninstall cleans up the retired control mod of older installs. Temp HOME, fake service and harness CLIs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

test('aos-uninstall removes a leftover control mod entry', { skip: process.platform === 'win32' }, () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-ctl-'));
    try {
        const bin = path.join(home, 'bin');
        const calls = path.join(home, 'calls.log');
        fs.mkdirSync(bin);
        // launchctl is keyed by uid, not HOME: never let the real one run.
        for (const n of ['launchctl', 'systemctl', 'claude', 'codex', 'agy']) fs.writeFileSync(path.join(bin, n), `#!/bin/sh\necho "${n} $*" >> "${calls}"\nexit 0\n`, { mode: 0o755 });
        const settings = path.join(home, '.claude', 'settings.json');
        fs.mkdirSync(path.dirname(settings));
        fs.writeFileSync(settings, JSON.stringify({ model: 'x', enabledPlugins: { 'bdb-aos-control@bdb-marketplace': true, 'other@x': true } }));
        const stray = path.join(home, '.agents', 'x.txt');
        fs.mkdirSync(path.dirname(stray));
        fs.writeFileSync(stray, 'x');
        fs.writeFileSync(path.join(home, '.agents', '.bdb-install-manifest.json'), JSON.stringify({ [stray]: { sha256: require('crypto').createHash('sha256').update('x').digest('hex') } }));
        const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'aos-uninstall.mjs'), '--yes'], { cwd: home, encoding: 'utf8', timeout: 90000, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, USERPROFILE: home, NODE_PATH: process.env.NODE_PATH || '' } });
        assert.strictEqual(r.status, 0, r.stderr + r.stdout);
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(settings, 'utf8')).enabledPlugins, { 'other@x': true });
        assert.match(fs.readFileSync(calls, 'utf8'), /^claude plugin uninstall bdb-aos-control@bdb-marketplace$/m);
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
