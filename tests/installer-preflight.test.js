'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..');
const { checkSystemPrereqs } = require(path.join(REPO, 'installer.js'));

describe('checkSystemPrereqs (installer preflight)', () => {
    test('missing git on macOS throws with brew instructions', () => {
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: () => {} };

        assert.throws(
            () => checkSystemPrereqs({
                which: () => false,
                platform: 'darwin',
                logger,
                exitOnError: true,
            }),
            /brew install git \/ xcode-select --install/
        );
        assert.equal(process.exitCode, 1);
        process.exitCode = 0;

        assert.equal(errors.length, 1);
        assert.match(errors[0], /brew install git \/ xcode-select --install/);
    });

    test('missing git on Windows throws with winget and git-scm instructions', () => {
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: () => {} };

        assert.throws(
            () => checkSystemPrereqs({
                which: () => false,
                platform: 'win32',
                logger,
                exitOnError: true,
                isElevated: false,
            }),
            /git-scm\.com or winget install Git\.Git/
        );
        assert.equal(process.exitCode, 1);
        process.exitCode = 0;

        assert.equal(errors.length, 1);
        assert.match(errors[0], /git-scm\.com or winget install Git\.Git/);
    });

    test('missing git on Windows when elevated includes elevated PowerShell hint', () => {
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: () => {} };

        assert.throws(
            () => checkSystemPrereqs({
                which: () => false,
                platform: 'win32',
                logger,
                exitOnError: true,
                isElevated: true,
            }),
            (err) => {
                assert.match(err.message, /git-scm\.com or winget install Git\.Git/);
                assert.match(err.message, /Git may be installed for another user or missing from this shell's PATH/);
                return true;
            }
        );
        assert.equal(process.exitCode, 1);
        process.exitCode = 0;

        assert.equal(errors.length, 1);
        assert.match(errors[0], /git-scm\.com or winget install Git\.Git/);
        assert.match(errors[0], /Git may be installed for another user or missing from this shell's PATH/);
    });

    test('missing git on Linux throws with package manager instructions', () => {
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: () => {} };

        assert.throws(
            () => checkSystemPrereqs({
                which: () => false,
                platform: 'linux',
                logger,
                exitOnError: true,
            }),
            /apt install git \/ dnf install git/
        );
        assert.equal(process.exitCode, 1);
        process.exitCode = 0;

        assert.equal(errors.length, 1);
        assert.match(errors[0], /apt install git \/ dnf install git/);
    });

    test('missing git with exitOnError=false returns error object without throwing', () => {
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: () => {} };

        const res = checkSystemPrereqs({
            which: (bin) => bin === 'gh',
            platform: 'darwin',
            logger,
            exitOnError: false,
        });

        assert.equal(res.ok, false);
        assert.equal(res.missing, 'git');
        assert.match(res.instruction, /brew install git/);
        assert.equal(errors.length, 1);
    });

    test('missing gh on macOS warns with brew gh instructions but does not fail', () => {
        const warnings = [];
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: (msg) => warnings.push(msg) };

        const res = checkSystemPrereqs({
            which: (bin) => bin === 'git',
            platform: 'darwin',
            logger,
            exitOnError: true,
        });

        assert.equal(res.ok, true);
        assert.equal(res.git, true);
        assert.equal(res.gh, false);
        assert.equal(errors.length, 0);
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /brew install gh/);
    });

    test('missing gh on Windows warns with winget instructions', () => {
        const warnings = [];
        const logger = { error: () => {}, warn: (msg) => warnings.push(msg) };

        const res = checkSystemPrereqs({
            which: (bin) => bin === 'git',
            platform: 'win32',
            logger,
            exitOnError: true,
        });

        assert.equal(res.ok, true);
        assert.equal(res.git, true);
        assert.equal(res.gh, false);
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /winget install GitHub\.cli/);
    });

    test('both git and gh present succeeds with no warnings or errors', () => {
        const warnings = [];
        const errors = [];
        const logger = { error: (msg) => errors.push(msg), warn: (msg) => warnings.push(msg) };

        const res = checkSystemPrereqs({
            which: () => true,
            platform: 'darwin',
            logger,
            exitOnError: true,
        });

        assert.equal(res.ok, true);
        assert.equal(res.git, true);
        assert.equal(res.gh, true);
        assert.equal(errors.length, 0);
        assert.equal(warnings.length, 0);
    });
});

describe('memB install gates (python preflight, vbs guard, WebUI pins)', () => {
    const { membPreflight, assertVbsSafe, pickPython, WEBUI_PINS } = require(path.join(REPO, 'installer.js'));
    const noHome = path.join(REPO, 'no-such-home-for-test');
    const onlyPython = (ver) => (cmd, args) => {
        if (/python3\.12$/.test(cmd) || cmd === 'python3') return `Python ${ver}`;
        throw new Error('not found');
    };

    test('pickPython rejects an interpreter older than 3.10', () => {
        assert.equal(pickPython(undefined, { home: noHome, platform: 'darwin', run: () => 'Python 3.9.6' }), null);
        assert.deepEqual(pickPython(undefined, { home: noHome, platform: 'darwin', run: onlyPython('3.12.1') }).version, [3, 12]);
    });

    test('membPreflight skips with a reason when no Python >= 3.10 and no uv', () => {
        const res = membPreflight({ home: noHome, platform: 'darwin', run: () => { throw new Error('missing'); }, hasUv: false });
        assert.equal(res.ok, false);
        assert.match(res.reason, /no Python >= 3\.10 and no uv/);
    });

    test('membPreflight passes with uv alone or with a usable Python', () => {
        assert.equal(membPreflight({ home: noHome, platform: 'darwin', run: () => { throw new Error('missing'); }, hasUv: true }).ok, true);
        assert.equal(membPreflight({ home: noHome, platform: 'darwin', run: onlyPython('3.11.4'), hasUv: false }).ok, true);
    });

    test('assertVbsSafe refuses a double quote or line break and accepts plain paths', () => {
        assert.throws(() => assertVbsSafe('C:\\Users\\a"b\\x'), /double quote/);
        assert.throws(() => assertVbsSafe('C:\\ok', 'C:\\bad\nline'), /line break/);
        assert.doesNotThrow(() => assertVbsSafe('C:\\Users\\some user\\AppData\\Roaming'));
    });

    test('memB WebUI pins fastapi and uvicorn to the planned ranges', () => {
        assert.match(WEBUI_PINS, /"fastapi>=0\.110,<1"/);
        assert.match(WEBUI_PINS, /"uvicorn>=0\.29,<1"/);
    });

    test('pickPython on win32 uses the interpreter path from py -0p when only the launcher is installed', () => {
        const run = (cmd, args) => {
            if (cmd === 'py' && args.join(' ') === '-0p') return ' -V:3.12 *   C:\\Python312\\python.exe\r\n';
            throw new Error('not found');
        };
        const res = pickPython(undefined, { home: noHome, platform: 'win32', run });
        assert.equal(res.cmd, 'C:\\Python312\\python.exe');
        assert.deepEqual(res.version, [3, 12]);
    });

    test('pickPython on win32 skips a 3.15 launcher default and picks the supported minor', () => {
        const run = (cmd, args) => {
            if (cmd === 'py' && args.join(' ') === '-0p') return ' -V:3.15 *   C:\\Python315\\python.exe\r\n -V:3.13     C:\\Python313\\python.exe\r\n';
            throw new Error('not found');
        };
        const res = pickPython(undefined, { home: noHome, platform: 'win32', run });
        assert.equal(res.cmd, 'C:\\Python313\\python.exe');
        assert.deepEqual(res.version, [3, 13]);
    });

    test('pickPython on win32 rejects an old py launcher interpreter', () => {
        const run = (cmd, args) => (cmd === 'py' && args.join(' ') === '-3 --version' ? 'Python 3.9.13' : (() => { throw new Error('not found'); })());
        assert.equal(pickPython(undefined, { home: noHome, platform: 'win32', run }), null);
    });

    test('membPreflight probes uv through the injected run seam, not the real uv', () => {
        const calls = [];
        const run = (cmd, args) => {
            calls.push([cmd, args.join(' ')]);
            if (/uv/.test(cmd) && args[0] === '--version') return 'uv 0.7.0';
            throw new Error('missing');
        };
        const res = membPreflight({ home: noHome, platform: 'darwin', run });
        assert.equal(res.ok, true);
        assert.ok(calls.some(([cmd, a]) => /uv/.test(cmd) && a === '--version'), 'uv --version went through the seam');
    });

    test('assertVbsSafe also refuses cmd metacharacters used by the .bat wrappers', () => {
        for (const bad of ['C:\\50%off', 'C:\\a&b', 'C:\\a|b', 'C:\\a^b']) {
            assert.throws(() => assertVbsSafe(bad), /metacharacter/, bad);
        }
    });

    test('resolveAgentConfig warns once per concrete antigravity id and stays silent for tiers', () => {
        const { resolveAgentConfig } = require(path.join(REPO, 'installer.js'));
        const { log } = require('@clack/prompts');
        const original = log.warn;
        const warnings = [];
        log.warn = (msg) => warnings.push(String(msg));
        try {
            const cfg = { ut_agent: { models: { antigravity: 'gemini-9-concrete-id' } } };
            assert.equal(resolveAgentConfig('ut-agent', 'antigravity', cfg).model, 'gemini-9-concrete-id');
            resolveAgentConfig('ut-agent', 'antigravity', cfg);
            resolveAgentConfig('ut-agent', 'antigravity', { ut_agent: { models: { antigravity: 'flash' } } });
        } finally {
            log.warn = original;
        }
        const hits = warnings.filter((w) => w.includes('gemini-9-concrete-id') || w.includes('agy documents only'));
        assert.equal(hits.length, 1, warnings.join('\n'));
    });
});

describe('installMemB daemon gate (isolated HOME child process, macOS only)', () => {
    const { spawnSync } = require('child_process');
    const fs = require('fs');
    const os = require('os');
    const script = `
        const fs = require('fs'); const path = require('path');
        const inst = require(${JSON.stringify(path.join(REPO, 'installer.js'))});
        const M = process.env.MEMB_DIR;
        fs.mkdirSync(path.join(M, '.venv', 'bin'), { recursive: true });
        fs.writeFileSync(path.join(M, '.venv', 'bin', 'python'), '');
        fs.writeFileSync(path.join(M, 'requirements.txt'), 'pydantic\\n');
        fs.mkdirSync(path.join(M, 'src', 'backend'), { recursive: true });
        fs.writeFileSync(path.join(M, 'src', 'backend', 'server.py'), '');
        fs.mkdirSync(path.join(process.env.HOME, 'Library', 'LaunchAgents'), { recursive: true });
        const mode = process.env.MODE;
        inst.installMemB(false, {
            membDir: M,
            download: () => true,
            installDeja: async () => {},
            ensureVenv: () => ({ viaUv: false }),
            reconcile: () => ({ status: 'ok' }),
            runPip: (cmd) => (mode === 'pins-fail' && cmd.includes('fastapi') ? false : true),
        }).then((ok) => console.log('RESULT ' + JSON.stringify(ok)));
    `;
    const runChild = (mode) => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-memb-home-'));
        const membDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-memb-dir-'));
        const res = spawnSync(process.execPath, ['-e', script], {
            encoding: 'utf8',
            env: { ...process.env, HOME: home, MEMB_DIR: membDir, MODE: mode, AOS_TEST_SANDBOX: '1' },
            timeout: 120000,
        });
        const plist = path.join(home, 'Library', 'LaunchAgents', 'com.bdb.memb.webui.plist');
        return { out: `${res.stdout}\n${res.stderr}`, plist: fs.existsSync(plist), home, membDir };
    };

    test('dependency repair failure skips the WebUI daemon with a warning', { skip: process.platform !== 'darwin' }, () => {
        const r = runChild('repair-fail');
        assert.match(r.out, /memB WebUI daemon skipped: dependency repair failed/);
        assert.equal(r.plist, false, 'no LaunchAgent written when membOk is false');
    });

    test('a failed WebUI pins install warns and does not throw', { skip: process.platform !== 'darwin' }, () => {
        const r = runChild('pins-fail');
        assert.match(r.out, /memB WebUI fastapi\/uvicorn install failed/);
        assert.equal(r.plist, true, 'daemon still registered when the import check is not failing');
    });
});
