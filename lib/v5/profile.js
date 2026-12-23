'use strict';
// Install profiles and the options around them. Pure functions: no I/O except the v5 settings file helpers.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Gate and safety hooks. No profile and no flag ever removes these. aos-hooks.mjs is the Claude dispatcher that runs the others in one process.
const ALWAYS_HOOKS = ['aos-hooks.mjs', 'go-gate.mjs', 'go-gate-hook.mjs', 'go-token.mjs', 'go-grant.mjs', 'graph-gate.mjs', 'conventional-commits.mjs', 'env-file-protection.mjs'];
// The subset the user can switch off with the `gate` setting (Settings menu); graph-gate (the fabric-graph loop keeper), conventional-commits and env-file-protection stay.
// Both spellings are owned: go-gate.mjs (pre-daemon wiring and the module go-token/go-grant import) and go-gate-hook.mjs (the PreToolUse entry that calls the daemon).
const GATE_HOOKS = ['go-gate.mjs', 'go-gate-hook.mjs', 'go-token.mjs', 'go-grant.mjs'];
// Context-injection hooks: the only ones --no-hooks and the minimal profile skip.
const CONTEXT_HOOKS = ['memb-inject.mjs', 'rules-inject.mjs', 'trail-relay.mjs', 'trail-autostart.mjs', 'aos-session-hint.mjs', 'memb-session-save.mjs'];
// AOS scripts wired outside the profile switch. a2a-session.mjs is written by installClaudeA2aSessionHook, fabric-dispatch.mjs is a workflow.
const OTHER_HOOKS = ['fabric-dispatch.mjs', 'a2a-inbox.mjs', 'a2a-session.mjs', 'session-reap.mjs'];
// Every AOS-owned script a hook entry may name (agy, Codex, uninstall). One list: installer.js, lib/uninstall-records.js and bin/aos-uninstall.mjs import it.
const HOOK_SCRIPTS = ['gate-profile.mjs', 'session-cap.mjs', 'go-gate-daemon.mjs', ...ALWAYS_HOOKS, ...CONTEXT_HOOKS, ...OTHER_HOOKS];
// The Claude settings.json merge owns what the shipped template wires (a2a-session is its SessionStart entry); the dispatch workflow is not in it.
const CLAUDE_MERGE_HOOKS = [...ALWAYS_HOOKS, ...CONTEXT_HOOKS, 'a2a-inbox.mjs', 'a2a-session.mjs', 'session-reap.mjs'];

// Helper scripts a hook imports from its own directory; copied with it.
const HOOK_IMPORTS = { 'memb-inject.mjs': ['session-cap.mjs', 'memb-recall.py'], 'aos-session-hint.mjs': ['session-cap.mjs'], 'go-gate.mjs': ['gate-profile.mjs'], 'go-gate-daemon.mjs': ['gate-profile.mjs'], 'go-gate-hook.mjs': ['go-gate-daemon.mjs'], 'go-grant.mjs': ['go-gate.mjs'], 'go-token.mjs': ['go-gate.mjs'] };
// Transitive closure: an import's own imports ride along (go-grant -> go-gate -> gate-profile), so a copy list is closed under HOOK_IMPORTS.
const withImports = (names) => {
    const out = [];
    const seen = new Set();
    const visit = (n) => { if (seen.has(n)) return; seen.add(n); out.push(n); for (const dep of HOOK_IMPORTS[n] || []) visit(dep); };
    for (const n of names) visit(n);
    return out;
};
// What each harness really wires (mergeBdbSettingsHooks, mergeCodexTomlHooks, mergeAntigravityHooks), plus imports.
// fabric-dispatch.mjs is a workflow and is copied separately. a2a-session.mjs is in the Codex list ahead of its wiring.
const HARNESS_HOOKS = {
    // aos-bus.mjs is not a hook: the `aos-bus` launcher (installGlobalBinaries) points at ~/.claude/hooks/aos-bus.mjs, so it stays there for Claude only.
    claude: withImports([...CLAUDE_MERGE_HOOKS, 'aos-bus.mjs']),
    codex: withImports(['go-gate-hook.mjs', 'go-gate-daemon.mjs', 'graph-gate.mjs', 'conventional-commits.mjs', 'env-file-protection.mjs', 'memb-inject.mjs', 'rules-inject.mjs', 'trail-relay.mjs', 'a2a-session.mjs', 'aos-session-hint.mjs']),
    agy: withImports(['go-gate-hook.mjs', 'go-gate-daemon.mjs', 'conventional-commits.mjs', 'env-file-protection.mjs', 'graph-gate.mjs', 'trail-relay.mjs', 'memb-inject.mjs', 'memb-session-save.mjs', 'aos-session-hint.mjs', 'rules-inject.mjs', 'a2a-inbox.mjs']),
};

// exclude: registry ids (lib/v5/packages.js) skipped by install, update and repair. modules: how optional modules are chosen with -y.
const PROFILES = {
    minimal: { contextHooks: false, skippedHooks: CONTEXT_HOOKS, exclude: ['gateway', 'hub', 'fleet', 'sessions', 'alert', 'openwiki', 'token-saver', 'codenotch', 'memb', 'deja'], modules: 'none' },
    standard: { contextHooks: true, skippedHooks: [], exclude: ['token-saver'], modules: 'requested' },
    full: { contextHooks: true, skippedHooks: [], exclude: [], modules: 'all' },
};
const DEFAULT_PROFILE = 'standard';
const { SKILL_SETS, DEFAULT_SKILL_SET, knownSkillSet } = require('../core-skills');
const skillPacks = require('../skill-packs');
const KNOWN_ROUTER_PRESETS = ['default', 'claude-only', 'budget'];
// Unified memory: one --without id for the memory packages. Excluding memb also unwires memb_mcp, deja's MCP and memb-inject.
const BUNDLES = { memory: ['memb', 'deja', 'openwiki'] };
const MEMORY_MCPS = ['memb_mcp', 'deja'];

// hasOwn, never PROFILES[x]: "constructor", "toString" and "__proto__" are not profiles.
const knownProfile = (x) => typeof x === 'string' && Object.hasOwn(PROFILES, x);
const profileOf = (st) => (st && knownProfile(st.profile) ? st.profile : DEFAULT_PROFILE);
const excludedIds = (st) => new Set([...PROFILES[profileOf(st)].exclude, ...(st && Array.isArray(st.disabled) ? st.disabled.filter((x) => typeof x === 'string') : [])]);

const parseList = (raw) => String(raw || '').split(',').map((x) => x.trim()).filter(Boolean);
// `--name=value` or `--name value` (the next argument, unless it is another flag). '' = present without a value.
const flagValue = (argv, name) => {
    const i = argv.findIndex((x) => x === name || x.startsWith(`${name}=`));
    if (i < 0) return undefined;
    if (argv[i] !== name) return argv[i].slice(name.length + 1);
    const next = argv[i + 1];
    return next !== undefined && !next.startsWith('-') ? next : '';
};

// knownIds: registry ids (array or function returning one). Throws Error with a user-facing message.
function parseOptions(argv = process.argv, env = process.env, knownIds = []) {
    for (const f of ['--no-hooks', '--hooks-only']) {
        const bad = argv.find((x) => x.startsWith(`${f}=`));
        if (bad) throw new Error(`${bad}: ${f} is a switch and takes no value. Pass ${f} alone or leave it out.`);
    }
    const flag = flagValue(argv, '--profile');
    const raw = flag !== undefined ? flag : env.AOS_PROFILE;
    const profileGiven = raw !== undefined && raw !== '';
    if (flag === '') throw new Error('--profile needs a value: --profile=minimal|standard|full');
    const profile = profileGiven ? String(raw).trim().toLowerCase() : DEFAULT_PROFILE;
    if (!knownProfile(profile)) throw new Error(`Unknown profile "${raw}". Valid: ${Object.keys(PROFILES).join(', ')}.`);

    const withoutRaw = flagValue(argv, '--without');
    if (withoutRaw === '') throw new Error('--without needs a value: --without=<id,id>');
    const asked = parseList(withoutRaw);
    if (asked.length) {
        const known = typeof knownIds === 'function' ? knownIds() : knownIds;
        if (asked.includes('kernel')) throw new Error('--without: "kernel" cannot be excluded (skills, agents and the gate hooks live there).');
        const unknown = asked.filter((id) => !known.includes(id) && !Object.hasOwn(BUNDLES, id));
        if (unknown.length) throw new Error(`Unknown id(s) in --without: ${unknown.join(', ')}. Valid: ${[...Object.keys(BUNDLES), ...known.filter((id) => id !== 'kernel')].join(', ')}.`);
    }
    const without = [...new Set(asked.flatMap((id) => (Object.hasOwn(BUNDLES, id) ? BUNDLES[id] : [id])))];
    const hooksOnly = argv.includes('--hooks-only');
    if (hooksOnly) {
        if (flag !== undefined || withoutRaw !== undefined) throw new Error('--hooks-only cannot be combined with --profile or --without. Add --no-hooks to refresh the gate hooks only.');
        if (['status', 'update', 'repair'].includes(argv[2])) throw new Error(`--hooks-only belongs to the install, not to "aos ${argv[2]}". Run: aos --hooks-only`);
    }

    const routerFlag = flagValue(argv, '--router');
    if (routerFlag === '') throw new Error('--router needs a value: --router=default|claude-only|budget');
    const router = routerFlag !== undefined ? String(routerFlag).trim().toLowerCase() : undefined;
    if (router !== undefined && !KNOWN_ROUTER_PRESETS.includes(router)) {
        throw new Error(`Unknown router preset "${routerFlag}". Valid: ${KNOWN_ROUTER_PRESETS.join(', ')}.`);
    }

    const contextFlag = flagValue(argv, '--context');
    if (contextFlag === '') throw new Error('--context needs a value: --context=full|orchestrator|worker|small');
    const { knownContextProfile } = require('./context-profiles');
    const context = contextFlag !== undefined ? String(contextFlag).trim().toLowerCase() : undefined;
    if (context !== undefined && !knownContextProfile(context)) {
        throw new Error(`Unknown context profile "${contextFlag}". Valid: full, orchestrator, worker, small.`);
    }

    const skillSetFlag = flagValue(argv, '--skill-set');
    if (skillSetFlag === '') throw new Error('--skill-set needs a value: --skill-set=all|core');
    const skillSet = skillSetFlag !== undefined ? String(skillSetFlag).trim().toLowerCase() : undefined;
    if (skillSet !== undefined && !knownSkillSet(skillSet)) throw new Error(`Unknown skill set "${skillSetFlag}". Valid: ${SKILL_SETS.join(', ')}.`);

    // --packs=<name,name> selects skill packs (comma separated, "none" = base only). Only a flag is
    // saved; the store's pack installs write the same setting.
    const packsFlag = flagValue(argv, '--packs');
    if (packsFlag === '') throw new Error('--packs needs a value: --packs=<name,name> (or "none" for base only)');
    let packs;
    let packsFromFlag = false;
    if (packsFlag !== undefined) {
        packsFromFlag = true;
        const raw = String(packsFlag).trim().toLowerCase();
        if (raw === 'none') {
            packs = [];
        } else {
            const asked = raw.split(',').map((x) => x.trim()).filter(Boolean);
            const unknown = asked.filter((n) => !skillPacks.packNames().includes(n));
            if (unknown.length) throw new Error(`Unknown pack(s) in --packs: ${unknown.join(', ')}. Valid: ${skillPacks.packNames().join(', ')}.`);
            packs = skillPacks.normalizeSelection(asked);
        }
    }

    // profileFromFlag: only a flag on the command line is ever saved; AOS_PROFILE applies to this run only.
    return {
        profile, profileGiven, profileFromFlag: flag !== undefined,
        noHooks: argv.includes('--no-hooks'), hooksOnly, without,
        router, routerFromFlag: routerFlag !== undefined,
        context, contextFromFlag: contextFlag !== undefined,
        skillSet, skillSetFromFlag: skillSetFlag !== undefined,
        packs, packsFromFlag,
    };
}

const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];
const DEFAULT_UPDATES = 'notify';
const DEFAULT_GATE = 'on'; // for installs from before the question; a fresh install always stores its choice (default off)
// Harness keys the go-gate can be wired into. `gateHarnesses` absent = all of them.
const GATE_HARNESSES = ['claudecode', 'codex', 'antigravity', 'opencode'];
const gateOf = (st) => (st && st.gate === 'off' ? 'off' : 'on');
const gateHarnessesOf = (st) => (st && Array.isArray(st.gateHarnesses) ? st.gateHarnesses : null);
// Is the gate meant to run in this harness?
const gateWanted = (st, key) => gateOf(st) === 'on' && (!gateHarnessesOf(st) || st.gateHarnesses.includes(key));
const EMBED_ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/[a-z0-9.-]+(:\d{1,5})?$/; // same rule as plan-canvas loopback-guard.js
const NAME_RE = /^[A-Za-z0-9_-]+$/;

const OWNED_KEYS = ['disabled', 'profile', 'noHooks', 'gateway', 'lastRunFailed', 'lastFailedSteps', 'updates', 'updatesAsked', 'lastAutoUpdate', 'lastAutoUpdateResult', 'context', 'gate', 'gateHarnesses', 'gateAsked', 'embedAncestors', 'skillSet', 'packs', 'skillLibrary', 'skillLibraryAsked', 'skillGroups', 'skillPicks', 'skillTopN', 'optimizeAsked'];
const knownRegistryIds = () => { try { return require('./packages').registry.map((p) => p.id); } catch { return null; } };

// Whatever is on disk: wrong shapes are dropped (and named in `problems`), never thrown on. knownIds null = any string id.
function sanitizeSettings(raw, knownIds = knownRegistryIds()) {
    const out = { disabled: [] };
    const problems = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        if (raw !== undefined) problems.push('is not a JSON object, ignored');
        return { settings: out, problems };
    }
    for (const [k, v] of Object.entries(raw)) {
        if (UNSAFE_KEYS.includes(k)) problems.push(`key "${k}" ignored`);
        else if (!OWNED_KEYS.includes(k)) out[k] = v;
    }
    if (Object.hasOwn(raw, 'disabled')) {
        const v = raw.disabled;
        if (!Array.isArray(v)) problems.push('"disabled" is not an array, ignored');
        else {
            const ok = v.filter((id) => typeof id === 'string' && (!knownIds || knownIds.includes(id)));
            if (ok.length !== v.length) problems.push(`"disabled" has ${v.length - ok.length} entr${v.length - ok.length === 1 ? 'y' : 'ies'} that are not known package ids, ignored`);
            out.disabled = [...new Set(ok)];
        }
    }
    if (Object.hasOwn(raw, 'profile')) {
        if (knownProfile(raw.profile)) out.profile = raw.profile;
        else problems.push(`"profile" ${JSON.stringify(String(raw.profile)).slice(0, 40)} is not a profile (${Object.keys(PROFILES).join(', ')}), using ${DEFAULT_PROFILE}`);
    }
    if (Object.hasOwn(raw, 'embedAncestors')) {
        const v = raw.embedAncestors;
        if (!Array.isArray(v)) problems.push('"embedAncestors" is not an array, ignored');
        else {
            const ok = v.filter((o) => typeof o === 'string' && EMBED_ORIGIN.test(o));
            if (ok.length !== v.length) problems.push(`"embedAncestors" has ${v.length - ok.length} entr${v.length - ok.length === 1 ? 'y' : 'ies'} that are not exact origins (scheme://host[:port]), ignored`);
            out.embedAncestors = [...new Set(ok)];
        }
    }
    if (Object.hasOwn(raw, 'noHooks')) {
        if (typeof raw.noHooks === 'boolean') out.noHooks = raw.noHooks;
        else problems.push('"noHooks" is not true or false, ignored');
    }
    if (Object.hasOwn(raw, 'skillSet')) {
        if (knownSkillSet(raw.skillSet)) out.skillSet = raw.skillSet;
        else problems.push(`"skillSet" ${JSON.stringify(String(raw.skillSet)).slice(0, 40)} is not a skill set (${SKILL_SETS.join(', ')}), using ${DEFAULT_SKILL_SET}`);
    }
    if (['lean', 'smart', 'groups', 'full'].includes(raw.skillLibrary)) out.skillLibrary = raw.skillLibrary;
    for (const k of ['skillGroups', 'skillPicks']) if (Array.isArray(raw[k])) out[k] = [...new Set(raw[k].filter((n) => typeof n === 'string' && skillPacks.NAME_RE.test(n)))];
    if (Number.isInteger(raw.skillTopN) && raw.skillTopN > 0 && raw.skillTopN <= 300) out.skillTopN = raw.skillTopN;
    if (raw.optimizeAsked === true) out.optimizeAsked = true;
    if (raw.skillLibraryAsked === true) out.skillLibraryAsked = true;
    if (Object.hasOwn(raw, 'packs')) {
        const v = raw.packs;
        if (!Array.isArray(v)) problems.push('"packs" is not an array, ignored');
        else {
            const ok = [...new Set(v.filter((n) => typeof n === 'string' && skillPacks.NAME_RE.test(n)))];
            if (ok.length !== v.length) problems.push(`"packs" has ${v.length - ok.length} entr${v.length - ok.length === 1 ? 'y' : 'ies'} that are not pack names, ignored`);
            out.packs = ok;
        }
    }
    if (Object.hasOwn(raw, 'lastRunFailed')) {
        if (typeof raw.lastRunFailed === 'boolean') out.lastRunFailed = raw.lastRunFailed;
        else problems.push('"lastRunFailed" is not true or false, ignored');
    }
    if (Object.hasOwn(raw, 'lastFailedSteps')) {
        const v = raw.lastFailedSteps;
        if (!Array.isArray(v)) problems.push('"lastFailedSteps" is not an array, ignored');
        else {
            const valid = knownIds ? new Set([...knownIds, 'kernel', 'harnesses']) : null;
            const ok = v.filter((id) => typeof id === 'string' && (!valid || valid.has(id)));
            if (ok.length !== v.length) problems.push(`"lastFailedSteps" has ${v.length - ok.length} entr${v.length - ok.length === 1 ? 'y' : 'ies'} that are not known package ids, ignored`);
            out.lastFailedSteps = [...new Set(ok)];
        }
    }
    if (Object.hasOwn(raw, 'gateway')) {
        const g = raw.gateway;
        if (!g || typeof g !== 'object' || Array.isArray(g)) problems.push('"gateway" is not an object, ignored');
        else {
            const gw = {};
            for (const k of ['adopted', 'declined']) {
                if (!Object.hasOwn(g, k)) continue;
                if (Array.isArray(g[k]) && g[k].every((n) => typeof n === 'string')) gw[k] = [...new Set(g[k])];
                else problems.push(`"gateway.${k}" is not a list of names, ignored`);
            }
            if (Object.hasOwn(g, 'promptedAt')) {
                if (typeof g.promptedAt === 'string' && !Number.isNaN(Date.parse(g.promptedAt))) gw.promptedAt = g.promptedAt;
                else problems.push('"gateway.promptedAt" is not a date, ignored');
            }
            if (Object.hasOwn(g, 'servers')) {
                // The gateway's own server selection (lib/gateway/selection.js): a non-empty list of
                // names is validated against the gateway allow-list when it is read, not here.
                if (Array.isArray(g.servers) && g.servers.every((n) => typeof n === 'string' && NAME_RE.test(n))) gw.servers = [...new Set(g.servers)];
                else problems.push('"gateway.servers" is not a list of names, ignored');
            }
            if (Object.hasOwn(g, 'mode')) {
                if (g.mode === 'gateway' || g.mode === 'direct') gw.mode = g.mode;
                else problems.push('"gateway.mode" is not "gateway" or "direct", ignored');
            }
            out.gateway = gw;
        }
    }
    if (Object.hasOwn(raw, 'updates')) {
        if (['notify', 'auto', 'off'].includes(raw.updates)) out.updates = raw.updates;
        else problems.push('"updates" is not "notify", "auto" or "off", ignored');
    }
    if (raw.updatesAsked === true) out.updatesAsked = true;
    if (Object.hasOwn(raw, 'gate')) {
        if (['on', 'off'].includes(raw.gate)) out.gate = raw.gate;
        else problems.push(`"gate" is not "on" or "off", using ${DEFAULT_GATE}`);
    }
    if (raw.gateAsked === true) out.gateAsked = true;
    if (Object.hasOwn(raw, 'gateHarnesses')) {
        const ok = Array.isArray(raw.gateHarnesses) ? GATE_HARNESSES.filter((k) => raw.gateHarnesses.includes(k)) : [];
        if (ok.length) out.gateHarnesses = ok;
        else problems.push('"gateHarnesses" names no known harness, ignored');
    }
    if (Object.hasOwn(raw, 'lastAutoUpdate')) {
        if (typeof raw.lastAutoUpdate === 'number' || typeof raw.lastAutoUpdate === 'string' || (raw.lastAutoUpdate && typeof raw.lastAutoUpdate === 'object')) {
            out.lastAutoUpdate = raw.lastAutoUpdate;
        } else problems.push('"lastAutoUpdate" is invalid, ignored');
    }
    if (Object.hasOwn(raw, 'lastAutoUpdateResult')) {
        if (typeof raw.lastAutoUpdateResult === 'string') out.lastAutoUpdateResult = raw.lastAutoUpdateResult;
        else problems.push('"lastAutoUpdateResult" is not a string, ignored');
    }
    if (Object.hasOwn(raw, 'context')) {
        const { knownContextProfile, DEFAULT_CONTEXT_PROFILE } = require('./context-profiles');
        if (knownContextProfile(raw.context)) out.context = String(raw.context).trim().toLowerCase();
        else problems.push(`"context" ${JSON.stringify(String(raw.context)).slice(0, 40)} is not a context profile, using ${DEFAULT_CONTEXT_PROFILE}`);
    }
    return { settings: out, problems };
}

// settings = persisted v5 settings. An explicit --profile replaces the persisted profile and --no-hooks setting.
function resolve(opts, settings = {}) {
    const st = sanitizeSettings(settings, null).settings;
    const profile = opts.profileGiven && knownProfile(opts.profile) ? opts.profile : (opts.profileGiven ? DEFAULT_PROFILE : (st.profile || DEFAULT_PROFILE));
    const noHooks = opts.noHooks || (!opts.profileGiven && st.noHooks === true);
    const excluded = new Set([...PROFILES[profile].exclude, ...opts.without, ...st.disabled]);
    const skillSet = opts.skillSetFromFlag && knownSkillSet(opts.skillSet) ? opts.skillSet : (st.skillSet || DEFAULT_SKILL_SET);
    // Pack selection: an explicit --packs wins for this run; otherwise the stored setting. Absent
    // (null) means "no selection was ever stored" — the installer keeps every skill then.
    const packs = opts.packsFromFlag
        ? (Array.isArray(opts.packs) ? skillPacks.normalizeSelection(opts.packs) : null)
        : (Array.isArray(st.packs) ? skillPacks.normalizeSelection(st.packs) : null);
    return { profile, noHooks, skillSet, skillLibrary: st.skillLibrary || 'full', skillLibraryOpts: { groups: st.skillGroups || [], picks: st.skillPicks || [] }, packs, contextHooks: PROFILES[profile].contextHooks && !noHooks, excluded, gateOn: st.gate !== 'off', gateHarnesses: gateHarnessesOf(st) };
}

const isContextCommand = (cmd) => typeof cmd === 'string' && CONTEXT_HOOKS.some((n) => cmd.includes(n));

// A dispatcher command names its modules: `node ".../aos-hooks.mjs" <Event> a.mjs b.mjs [|| exit 2]`.
const DISPATCHER_CMD = /^([\s\S]*?aos-hooks\.mjs"?\s+\w+)((?:\s+[\w.-]+\.mjs)+)([\s\S]*)$/;
const isDispatcherCommand = (cmd) => typeof cmd === 'string' && DISPATCHER_CMD.test(cmd);
// The command without the dropped modules, or null when none is left. The
// `|| exit 2` suffix guards whatever modules remain (the go-gate in older
// templates, conventional-commits / env-file-protection in the current one),
// so it is preserved verbatim when modules survive.
function dropDispatcherModules(cmd, isDropped) {
    const m = DISPATCHER_CMD.exec(cmd);
    const kept = m[2].trim().split(/\s+/).filter((n) => !isDropped(n));
    if (!kept.length) return null;
    return `${m[1]} ${kept.join(' ')}${m[3]}`;
}

// Claude-style entries [{ matcher?, hooks: [{ command }] }]: context handlers (or isDropped ones) out, empty entries out.
// A dispatcher command loses only its dropped modules (isDropped is asked per module name) and goes when none is left.
const dropContextHooks = (entries, isDropped = isContextCommand) => entries
    .map((e) => (e && Array.isArray(e.hooks)
        ? { ...e, hooks: e.hooks.flatMap((h) => {
            if (!h || !isDispatcherCommand(h.command)) return isDropped(h && h.command) ? [] : [h];
            const cmd = dropDispatcherModules(h.command, isDropped);
            return cmd === null ? [] : [{ ...h, command: cmd }];
        }) }
        : e))
    .filter((e) => !(e && Array.isArray(e.hooks)) || e.hooks.length);

// servers: { name: entry }. Names in `disabled` are dropped; names that are not in `servers` come back as `unknown`.
function filterMcpServers(servers, disabled) {
    const out = { ...servers };
    const unknown = [];
    for (const name of disabled) {
        if (name in out) delete out[name]; else unknown.push(name);
    }
    return { servers: out, unknown };
}

const settingsFile = (home) => path.join(home, '.aos', 'v5-settings.json');
const warned = new Set();
const warnOnce = (msg) => { if (!warned.has(msg)) { warned.add(msg); process.stderr.write(`Warning: ${msg}\n`); } };
// Never throws: a missing, corrupt or oddly shaped file gives defaults (one warning per message), so status/update/repair/uninstall stay usable.
function readSettings(home, warn = warnOnce) {
    const file = settingsFile(home);
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) {
        if (e.code !== 'ENOENT') warn(`${file} is unreadable (${e.message}); using defaults.`);
        return { disabled: [], updates: DEFAULT_UPDATES };
    }
    const { settings, problems } = sanitizeSettings(raw);
    for (const p of problems) warn(`${file}: ${p}`);
    if (!settings.updates) settings.updates = DEFAULT_UPDATES;
    return settings;
}
// An existing file that does not parse is never overwritten: readSettings returned defaults for it,
// so writing them back would erase the user's settings. Atomic (tmp + rename).
function writeSettings(home, s) {
    const file = settingsFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    let text = null;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (text !== null) {
        try { JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) {
            throw new Error(`${file} exists but is not valid JSON (${e.message}); not overwritten, fix or remove it first`);
        }
    }
    const tmp = `${file}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
        fs.renameSync(tmp, file);
    } catch (e) {
        try { fs.unlinkSync(tmp); } catch { /* never created */ }
        throw e;
    }
}

function isTestSandbox(home = process.env.HOME || process.env.USERPROFILE) {
    if (process.env.AOS_TEST_SANDBOX === '1') return true;
    if (!home || typeof home !== 'string') return false;
    try {
        const h = path.resolve(home);
        const t = path.resolve(os.tmpdir());
        if (h === t || h.startsWith(t + path.sep)) return true;
        let realH = h, realT = t;
        try { realH = fs.realpathSync(h); } catch (_) {}
        try { realT = fs.realpathSync(t); } catch (_) {}
        if (realH === realT || realH.startsWith(realT + path.sep)) return true;
        if (h.startsWith('/tmp/') || realH.startsWith('/tmp/') || realH.startsWith('/private/tmp/')) return true;
    } catch (_) {
        if (typeof home === 'string' && (home.startsWith('/tmp/') || home.startsWith('/private/tmp/'))) return true;
    }
    return false;
}

// Checks whether settings.updates was explicitly configured on disk in ~/.aos/v5-settings.json.
function hasConfiguredUpdates(home) {
    try {
        const file = settingsFile(home);
        const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
        return Boolean(raw && typeof raw === 'object' && raw.updates && ['notify', 'auto', 'off'].includes(raw.updates));
    } catch {
        return false;
    }
}

// Resolves or prompts for the update mode choice.
// - currentSetting: stored value from settings.updates
// - interactive: boolean (TTY & !isAutoYes)
// - selectFn: async (config) => value
// Returns the resolved update mode ('notify' | 'auto' | 'off').
async function resolveUpdateMode({ currentSetting, interactive = false, selectFn = null } = {}) {
    if (currentSetting && ['notify', 'auto', 'off'].includes(currentSetting)) {
        return currentSetting;
    }
    if (!interactive || typeof selectFn !== 'function') {
        return DEFAULT_UPDATES;
    }
    const res = await selectFn({
        message: 'Updates: notify (default) / auto / off',
        options: [
            { value: 'notify', label: 'notify (default) — banner / notification line', hint: 'Default' },
            { value: 'auto', label: 'auto — opt-in auto update in foreground' },
            { value: 'off', label: 'off — disable update checks' },
        ],
        initialValue: 'notify',
    });
    return (res && ['notify', 'auto', 'off'].includes(res)) ? res : (res === 'back' ? 'back' : DEFAULT_UPDATES);
}

// `aos update` asks the update mode once, even when an old default 'notify' is on disk. Never asks unattended and never sets the marker then.
async function askUpdatesOnce({ home, ui, unattended = false } = {}) {
    if (unattended || !ui || typeof ui.select !== 'function') return null;
    const st = readSettings(home, () => {});
    if (st.updatesAsked === true) return null;
    const cur = ['notify', 'auto', 'off'].includes(st.updates) ? st.updates : DEFAULT_UPDATES;
    const v = await ui.select('Updates: notify (banner / line) / auto (opt-in auto update in foreground) / off (disabled). Asked once, change later in the aos menu under Settings.', [
        { value: 'notify', label: 'notify (banner / line)' },
        { value: 'auto', label: 'auto (opt-in auto update in foreground)' },
        { value: 'off', label: 'off (disabled)' },
    ], cur);
    if (!['notify', 'auto', 'off'].includes(v)) return null;
    st.updates = v;
    st.updatesAsked = true;
    writeSettings(home, st);
    return v;
}

module.exports = { askUpdatesOnce, BUNDLES, MEMORY_MCPS, ALWAYS_HOOKS, GATE_HOOKS, DEFAULT_GATE, GATE_HARNESSES, gateOf, gateHarnessesOf, gateWanted, CONTEXT_HOOKS, OTHER_HOOKS, HOOK_SCRIPTS, CLAUDE_MERGE_HOOKS, HOOK_IMPORTS, HARNESS_HOOKS, PROFILES, DEFAULT_PROFILE, DEFAULT_UPDATES, knownProfile, profileOf, excludedIds, parseList, parseOptions, sanitizeSettings, resolve, isContextCommand, dropContextHooks, filterMcpServers, settingsFile, readSettings, writeSettings, hasConfiguredUpdates, resolveUpdateMode, OWNED_KEYS, isTestSandbox, knownContextProfile: (x) => require('./context-profiles').knownContextProfile(x), contextProfileOf: (x) => require('./context-profiles').contextProfileOf(x) };
