'use strict';
// Gate-off removal. The v5 `gate` setting is 'off': the gate hook files the installer
// previously copied into each harness dir are removed (only the gate files, never the
// other hooks), the gate registrations are stripped from the claude settings, the Codex
// config and the agy hooks.json, the AOS-owned Codex gate rules file goes away, and the
// gate profile config (~/.aos/gate/config.json) moves to ~/.aos/backups (move, not delete).
// Per-session gate files (state, logs, grants) are never touched. Turning the gate back
// on reinstalls the files on the next install/update.
const fs = require('fs');
const path = require('path');
const v5Profile = require('./v5/profile.js');
const uninstallRecords = require('./uninstall-records.js');
const sweep = require('./uninstall-sweep.js');
const { claudeConfigDir } = require('./plugin-evidence');

// The gate script files (GATE_HOOKS — including go-gate.mjs and the daemon
// hook go-gate-hook.mjs — plus gate-profile.mjs, which go-gate.mjs imports,
// and go-gate-daemon.mjs, which the hook spawns/API calls).
const GATE_FILES = [...new Set([...v5Profile.GATE_HOOKS, 'gate-profile.mjs', 'go-gate-daemon.mjs'])];
const GATE_NAME_SET = new Set(GATE_FILES);
// agy named hooks that register the GO gate (aos-go-gate only; aos-graph-gate is the fabric-graph loop keeper and stays).
const AGY_GATE_NAMES = ['aos-go-gate'];

// A command or module name counts as gate-owned when it names one of the gate files.
const isGateRef = (x) => typeof x === 'string' && (GATE_NAME_SET.has(x) || GATE_FILES.some((f) => x.includes(f)));

// Hook dirs where the installer copied the gate files: claude, codex, agy (both dirs), plus
// the extra copies (~/.aos/bin, ~/.agents/lib, the OpenCode plugin hooks).
function gateHookDirs(home) {
    const dirs = [
        path.join(claudeConfigDir(home), 'hooks'),
        path.join(home, '.codex', 'hooks'),
        path.join(home, '.gemini', 'config', 'hooks'),
        path.join(home, '.aos', 'bin'),
        path.join(home, '.agents', 'lib'),
        path.join(home, '.config', 'opencode', 'plugins', 'aos-hooks'),
    ];
    if (fs.existsSync(path.join(home, '.gemini', 'antigravity-cli'))) dirs.push(path.join(home, '.gemini', 'antigravity-cli', 'hooks'));
    return dirs;
}

// The gate file paths the installer may have installed. Only files that exist are removed.
function gateFilePaths(home) {
    const out = [];
    for (const dir of gateHookDirs(home)) {
        for (const name of GATE_FILES) out.push(path.join(dir, name));
    }
    return out;
}

function removeGateFiles({ home } = {}) {
    const removed = [];
    for (const file of gateFilePaths(home)) {
        try {
            if (fs.existsSync(file) && fs.statSync(file).isFile()) {
                fs.unlinkSync(file);
                removed.push(file);
            }
        } catch { /* best effort: never fail the whole pass on one path */ }
    }
    return removed;
}

// Claude settings.json: drop the gate module names from dispatcher commands and the
// handlers that run only gate scripts. dropContextHooks is the same filter the
// installer's merge uses when the gate setting is off.
function stripClaudeGateHooks(settingsPath) {
    if (!fs.existsSync(settingsPath)) return null;
    let s;
    try {
        s = JSON.parse(fs.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
        try {
            const { parseJsonc } = require('./jsonc');
            s = parseJsonc(fs.readFileSync(settingsPath, 'utf8'));
        } catch { return null; }
    }
    if (!s || typeof s !== 'object' || Array.isArray(s) || !s.hooks || typeof s.hooks !== 'object') return null;
    let changed = false;
    for (const event of Object.keys(s.hooks)) {
        if (!Array.isArray(s.hooks[event])) continue;
        const kept = v5Profile.dropContextHooks(s.hooks[event], isGateRef);
        if (kept.length !== s.hooks[event].length) changed = true;
        if (kept.length) s.hooks[event] = kept; else delete s.hooks[event];
    }
    if (!changed) return null;
    fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2) + '\n');
    return settingsPath;
}

// Codex config.toml: drop the AOS hook groups whose command runs a gate file.
function stripCodexGateHooks(configPath) {
    if (!fs.existsSync(configPath)) return null;
    const text = fs.readFileSync(configPath, 'utf8');
    const dropped = [];
    const kept = uninstallRecords.dropAosHookGroups(text.split(/\r?\n/), GATE_FILES, dropped);
    if (kept.join('\n') === text) return null;
    fs.writeFileSync(configPath, kept.join('\n'));
    return configPath;
}

// agy hooks.json: drop the gate named hooks and any handler command naming a gate file.
function stripAgyGateHooks(hooksPath) {
    if (!fs.existsSync(hooksPath)) return null;
    let s;
    try {
        s = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
    } catch { return null; }
    if (!s || typeof s !== 'object') return null;
    let changed = false;
    for (const name of Object.keys(s)) {
        if (AGY_GATE_NAMES.includes(name)) { delete s[name]; changed = true; continue; }
        const spec = s[name];
        if (!spec || typeof spec !== 'object') continue;
        for (const event of Object.keys(spec)) {
            if (!Array.isArray(spec[event])) continue;
            const kept = [];
            for (const e of spec[event]) {
                if (!e || !Array.isArray(e.hooks)) { kept.push(e); continue; }
                const left = e.hooks.filter((h) => !(h && typeof h.command === 'string' && isGateRef(h.command)));
                if (left.length !== e.hooks.length) changed = true;
                if (!left.length) continue;
                kept.push({ ...e, hooks: left });
            }
            if (kept.length !== spec[event].length) changed = true;
            if (kept.length) spec[event] = kept; else delete spec[event];
        }
    }
    if (!changed) return null;
    fs.writeFileSync(hooksPath, JSON.stringify(s, null, 2) + '\n');
    return hooksPath;
}

// The AOS-owned Codex gate rules file (~/.codex/rules/aos-gate.rules) goes away.
function removeCodexGateRules({ home }) {
    const file = path.join(home, '.codex', 'rules', 'aos-gate.rules');
    try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch { /* best effort */ }
}

// The gate profile config moves to ~/.aos/backups (move, not delete). Per-session
// files in ~/.aos/gate are never touched.
function moveGateProfileConfig({ home }) {
    const file = path.join(home, '.aos', 'gate', 'config.json');
    try {
        if (!fs.existsSync(file)) return null;
    } catch { return null; }
    return sweep.moveToBackup({ home, file, stamp: 'gate-off' });
}

// The daemon service unit/plist the installer registered (launchd on macOS,
// systemd --user on Linux) and its Windows task: removed with the gate so no
// daemon keeps running or resurrects the gate after gate-off. Best effort
// unregister first, then unlink the unit file itself. Paths, unregister commands
// and the persisted-port orphan stop are shared with the uninstaller
// (lib/uninstall-records.js) so the two paths cannot drift apart.
function removeDaemonService({ home } = {}) {
    const removed = [];
    if (!home) return removed;
    const paths = uninstallRecords.goGateDaemonPaths(home);
    const { plist, unit, portFile } = paths;
    uninstallRecords.unregisterGoGateDaemon({ home });
    // A hook-spawned orphan (no service owned it) keeps listening after the
    // unregister: stop the listener on the persisted port, scoped to that pid.
    try { uninstallRecords.stopGoGateDaemonByPort({ home }); } catch { /* best effort */ }
    for (const file of [plist, unit]) {
        try {
            if (fs.existsSync(file) && fs.statSync(file).isFile()) { fs.unlinkSync(file); removed.push(file); }
        } catch { /* best effort: never fail the whole pass on one path */ }
    }
    try {
        if (uninstallRecords.goGatePortFileOurs(home)) { fs.unlinkSync(portFile); removed.push(portFile); }
    } catch { /* best effort */ }
    return removed;
}

// The whole gate-off pass: remove the gate files, strip the registrations and move
// the gate profile config. Idempotent: a second run removes nothing new.
function removeGateOffArtifacts({ home } = {}) {
    const removedFiles = removeGateFiles({ home });
    const settingsPath = path.join(claudeConfigDir(home), 'settings.json');
    const codexConfig = path.join(home, '.codex', 'config.toml');
    const agyHooksPath = path.join(home, '.gemini', 'config', 'hooks.json');
    const claudeChanged = stripClaudeGateHooks(settingsPath);
    const codexChanged = stripCodexGateHooks(codexConfig);
    const agyChanged = stripAgyGateHooks(agyHooksPath);
    removeCodexGateRules({ home });
    const daemonServiceRemoved = removeDaemonService({ home });
    const configMoved = moveGateProfileConfig({ home });
    return { removedFiles, claudeSettings: claudeChanged, codexConfig: codexChanged, agyHooks: agyChanged, daemonServiceRemoved, configMoved };
}

module.exports = {
    GATE_FILES,
    gateFilePaths,
    removeGateFiles,
    stripClaudeGateHooks,
    stripCodexGateHooks,
    stripAgyGateHooks,
    removeCodexGateRules,
    moveGateProfileConfig,
    removeDaemonService,
    removeGateOffArtifacts,
};
