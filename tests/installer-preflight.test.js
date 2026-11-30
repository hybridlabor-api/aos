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
});
