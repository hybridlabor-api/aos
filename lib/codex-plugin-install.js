'use strict';
// Registers the bdb-aos Codex plugin through the real `codex plugin` CLI. Writing config entries
// alone does not install a plugin; `plugin add` is what populates the cache. Best effort: never
// throws, never touches skill folders, no mutation in check/dry-run.
const fs = require('fs');
const path = require('path');
const cliSpawn = require('./cli-spawn');

const PLUGIN = 'bdb-aos';
const DESIGN_PLUGIN = 'bdb-aos-design';
const PLUGIN_ID = `${PLUGIN}@bdb-aos`;
const DESIGN_PLUGIN_ID = `${DESIGN_PLUGIN}@bdb-aos`;
const MARKETPLACE = 'bdb-aos';
const GITHUB_SOURCE = 'hybridlabor-api/aos';

const statePath = (home, plugin = PLUGIN) => path.join(home, '.agents', plugin === PLUGIN ? '.bdb-codex-plugin.json' : `.bdb-codex-${plugin}.json`);
const readState = (home, plugin = PLUGIN) => { try { return JSON.parse(fs.readFileSync(statePath(home, plugin), 'utf8')); } catch { return {}; } };
const writeState = (home, s, plugin = PLUGIN) => {
    fs.mkdirSync(path.dirname(statePath(home, plugin)), { recursive: true });
    fs.writeFileSync(statePath(home, plugin), JSON.stringify(s, null, 2) + '\n');
};

// `codex plugin list` without a marketplace waits on the network for minutes (codex-cli 0.180.0); the
// per-marketplace form answers in under a second, and a 30 s cap bounds whatever is left.
const LIST_ARGS = ['plugin', 'list', '--marketplace', MARKETPLACE, '--json'];
const defaultRun = (cmd, args) => {
    const timeout = args[1] === 'marketplace' && args[2] === 'add' ? 300000 : args[1] === 'list' ? 30000 : 120000;
    const r = cliSpawn.run(cmd, args, { timeout });
    return { status: r.status === null ? 127 : r.status, stdout: r.stdout, stderr: r.timedOut ? `timed out after ${timeout / 1000} s` : r.stderr };
};
const onPath = (cmd, env = process.env) => cliSpawn.onPath(cmd, { env });
// An npx cache or an npm package dir (global or local) disappears on GC or uninstall; never register it with Codex.
const isNpxPath = (p) => /[\\/](_npx|node_modules)[\\/]/.test(String(p || ''));

const reason = (r) => String(r.stderr || r.stdout || `exit ${r.status}`).split('\n').filter((l) => l && !/^WARNING:/.test(l))[0] || `exit ${r.status}`;

// Reads `codex plugin list --json`: whether the bdb-aos marketplace is configured and what is installed.
function inspect(run, id = PLUGIN_ID) {
    const r = run('codex', LIST_ARGS);
    if (r.status !== 0) return { error: reason(r), raw: `${r.stderr || ''}\n${r.stdout || ''}` };
    let data;
    try { data = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))); } catch { return { error: 'unparseable `codex plugin list --json` output' }; }
    const all = [...(data.installed || []), ...(data.available || [])];
    const mine = all.filter((p) => p.marketplaceName === MARKETPLACE);
    const installed = (data.installed || []).find((p) => p.pluginId === id) || null;
    return { marketplace: mine.length > 0, marketplaceSource: (mine[0] || {}).marketplaceSource || null, installed };
}

// `- `bdb-aos` at <path>: marketplace root does not contain a supported manifest` -> <path>, but only for a
// package/cache path AOS itself would have registered, and only when that path is really gone (ENOENT).
function danglingSource(raw) {
    const m = new RegExp('`' + MARKETPLACE + '` at (.+?): marketplace root does not contain').exec(String(raw || ''));
    if (!m) return null;
    const p = m[1].replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
    if (!isNpxPath(p)) return null;
    try { fs.statSync(p); return null; } catch (e) { return e.code === 'ENOENT' ? p : null; }
}

function manualCommands(source) {
    return [`codex plugin marketplace add ${source}`, `codex plugin add ${PLUGIN_ID}`];
}

function installCodexPlugin({ home, pkgRoot, version, mode = 'on', dryRun = false, run = defaultRun, hasCodex = onPath, announce = () => {} } = {}) {
    const lines = [];
    const say = (m) => lines.push(`Codex plugin: ${m}`);
    const result = { ok: true, changed: false, lines, record: null };
    try {
        if (mode === 'off') return result;
        const local = pkgRoot && !isNpxPath(pkgRoot) && fs.existsSync(path.join(pkgRoot, '.agents', 'plugins', 'marketplace.json'));
        const source = local ? pkgRoot : GITHUB_SOURCE;
        const hint = () => { for (const c of manualCommands(source)) say(`  run: ${c}`); };
        if (!hasCodex('codex')) {
            say(`codex not found on PATH, skipped. Once Codex is installed, run: ${manualCommands(source).join(' && ')}`);
            return result;
        }
        const dry = dryRun || mode === 'check';
        const fail = (step, r) => {
            result.ok = false;
            const why = typeof r === 'string' ? r : reason(r);
            say(`${step} FAILED (${why}). Run manually:`);
            hint();
            // Codex itself cannot read its config: nothing AOS runs through codex can work until that is fixed.
            if (/failed to load configuration/i.test(why)) say('  Codex rejected its own configuration (~/.codex/config.toml or a project .codex/config.toml); fix the entry it names, then run `aos update` again.');
            return result;
        };

        let state = inspect(run);
        // Codex refuses every plugin command while our own marketplace points at a folder that is gone
        // (e.g. a removed npm package). Drop only that entry, and only when its path really is missing.
        const gone = state.error && danglingSource(state.raw);
        if (gone && !dry) {
            const r = run('codex', ['plugin', 'marketplace', 'remove', MARKETPLACE]);
            if (r.status !== 0) return fail('marketplace remove (dangling source)', r);
            say(`removed the ${MARKETPLACE} marketplace entry: its source ${gone} no longer exists`);
            const add = run('codex', ['plugin', 'marketplace', 'add', source]);
            if (add.status !== 0) return fail(`marketplace add ${source}`, add);
            say(`marketplace add ${source} ok`);
            writeState(home, { ...readState(home), addedMarketplace: true, source });
            state = inspect(run);
        }
        if (state.error) return fail('plugin list', state.error);
        if (state.installed && state.installed.enabled === false) {
            say(`${PLUGIN_ID} is disabled in Codex; leaving it disabled (enable it with: codex plugin enable ${PLUGIN_ID}).`);
            return result;
        }
        if (state.installed && state.installed.version === version) {
            say(`${PLUGIN_ID} ${version} already installed (skills as $bdb-aos:<cmd>).`);
            return result;
        }
        const verb = dry ? 'would ' : '';
        const stale = state.installed && state.installed.version !== version;
        const srcOf = state.marketplaceSource;
        const vanishing = srcOf && srcOf.sourceType === 'local' && (isNpxPath(srcOf.source) || !fs.existsSync(srcOf.source));
        const repoint = state.marketplace && srcOf && srcOf.sourceType === 'local' && srcOf.source !== source && (local || vanishing);
        const plan = [];
        if (repoint) plan.push(['marketplace remove (stale local source)', ['plugin', 'marketplace', 'remove', MARKETPLACE]]);
        if (!state.marketplace || repoint) plan.push([`marketplace add ${source}`, ['plugin', 'marketplace', 'add', source]]);
        else if (stale && srcOf && srcOf.sourceType === 'git') plan.push(['marketplace upgrade', ['plugin', 'marketplace', 'upgrade', MARKETPLACE], true]);
        plan.push([`plugin add ${PLUGIN_ID}${stale ? ` (${state.installed.version} -> ${version})` : ''}`, ['plugin', 'add', PLUGIN_ID]]);

        if (dry) {
            for (const [label] of plan) say(`${verb}${label}`);
            return result;
        }
        const record = Object.assign({}, readState(home));
        for (const [label, args, soft] of plan) {
            if (args[1] === 'marketplace' && args[2] === 'add' && source === args[3] && !local) announce(`Codex plugin: fetching ${source} from GitHub, this can take a few minutes...`);
            let r = run('codex', args);
            // A stale marketplace snapshot does not know the plugin: re-add it (same source) and retry once.
            if (r.status !== 0 && args[1] === 'add' && /not found in marketplace/i.test(`${r.stderr || ''}${r.stdout || ''}`)) {
                const from = (!repoint && srcOf && srcOf.source) || source;
                say(`${PLUGIN_ID} not found in marketplace; re-adding ${MARKETPLACE} from ${from}`);
                for (const again of [['plugin', 'marketplace', 'remove', MARKETPLACE], ['plugin', 'marketplace', 'add', from]]) {
                    const step = run('codex', again);
                    if (step.status !== 0) return fail(again.slice(1, 3).join(' '), step);
                }
                r = run('codex', args);
            }
            if (r.status !== 0) {
                if (soft) { say(`${label} skipped (${reason(r)}), using the cached snapshot.`); continue; }
                return fail(label, r);
            }
            result.changed = true;
            say(`${label} ok`);
            // Ownership is recorded only for what AOS created; a user's own install or marketplace
            // (present before this run) is never marked removable. Prior records are carried over.
            if (args[2] === 'add' && args[1] === 'marketplace' && !state.marketplace) record.addedMarketplace = true;
            if (args[1] === 'add' && !state.installed) record.installedPlugin = true;
        }
        const after = inspect(run);
        if (after.error || !after.installed) return fail('verify (`codex plugin list`)', after.error || `${PLUGIN_ID} not listed as installed`);
        if (after.installed.version !== version) {
            say(`installed ${after.installed.version}, expected ${version} (the marketplace snapshot is older); re-run after the next release or run: codex plugin marketplace upgrade ${MARKETPLACE} && codex plugin add ${PLUGIN_ID}`);
        } else say(`${PLUGIN_ID} ${version} installed and enabled. Use $bdb-aos:<cmd> (for example $bdb-aos:setup); restart Codex to pick it up.`);
        record.version = after.installed.version;
        record.source = source;
        writeState(home, record);
        result.record = record;
    } catch (e) {
        result.ok = false;
        say(`skipped (${e.message})`);
    }
    return result;
}

// The design plugin rides on the bdb-aos marketplace that installCodexPlugin registers; it never adds or
// removes a marketplace. Installed only when chosen or already there (wanted), never re-enabled once disabled.
function installCodexDesignPlugin({ home, version, wanted = false, mode = 'on', dryRun = false, run = defaultRun, hasCodex = onPath } = {}) {
    const id = `${DESIGN_PLUGIN}@${MARKETPLACE}`;
    const lines = [];
    const say = (m) => lines.push(`Codex design plugin: ${m}`);
    const result = { ok: true, changed: false, lines };
    const manual = [`codex plugin marketplace add ${GITHUB_SOURCE}`, `codex plugin add ${id}`];
    try {
        if (mode === 'off') return result;
        if (!hasCodex('codex')) {
            if (wanted) say(`codex not found on PATH, skipped. Once Codex is installed, run: ${manual.join(' && ')}`);
            return result;
        }
        const fail = (step, why) => {
            result.ok = false;
            say(`${step} FAILED (${why}). Run manually:`);
            for (const c of manual) say(`  run: ${c}`);
            return result;
        };
        const state = inspect(run, id);
        if (state.error) return fail('plugin list', state.error);
        if (!state.installed && !wanted) return result;
        if (state.installed && state.installed.enabled === false) { say(`${id} is disabled in Codex; leaving it disabled.`); return result; }
        if (state.installed && state.installed.version === version) { say(`${id} ${version} already installed.`); return result; }
        if (!state.marketplace) return fail(`marketplace ${MARKETPLACE}`, 'not configured; the bdb-aos Codex step registers it');
        if (dryRun || mode === 'check') { say(`would ${state.installed ? 'update' : 'install'} ${id}`); return result; }
        if (state.installed && state.marketplaceSource && state.marketplaceSource.sourceType === 'git') {
            const up = run('codex', ['plugin', 'marketplace', 'upgrade', MARKETPLACE]);
            if (up.status !== 0) say(`marketplace upgrade skipped (${reason(up)}), using the cached snapshot.`);
        }
        const add = run('codex', ['plugin', 'add', id]);
        if (add.status !== 0) return fail(`plugin add ${id}`, reason(add));
        const after = inspect(run, id);
        if (after.error || !after.installed) return fail('verify (`codex plugin list`)', after.error || `${id} not listed as installed`);
        // Ownership as for bdb-aos: only an install AOS made is removable; one the user had before is never recorded.
        const record = readState(home, DESIGN_PLUGIN);
        if (!state.installed) record.installedPlugin = true;
        record.version = after.installed.version;
        writeState(home, record, DESIGN_PLUGIN);
        say(`${id} ${after.installed.version} installed.`);
        result.changed = true;
    } catch (e) {
        result.ok = false;
        say(`skipped (${e.message})`);
    }
    return result;
}

// Removes only what the installer recorded: the plugin it installed and, for bdb-aos, the marketplace it added.
function uninstallCodexPlugin({ home, run = defaultRun, hasCodex = onPath, dryRun = false, plugin = PLUGIN } = {}) {
    const state = readState(home, plugin);
    const id = `${plugin}@${MARKETPLACE}`;
    const tag = plugin === PLUGIN ? 'Codex plugin' : 'Codex design plugin';
    if (!state.installedPlugin && !state.addedMarketplace) {
        if (!dryRun) { try { fs.unlinkSync(statePath(home, plugin)); } catch { /* absent */ } }
        return { lines: [], changed: false };
    }
    const lines = [];
    if (!hasCodex('codex')) {
        lines.push(`${tag}: codex not found; to remove by hand run \`codex plugin remove ${id}\`.`);
        return { lines, changed: false };
    }
    const steps = [];
    if (state.installedPlugin) steps.push(['plugin', 'remove', id]);
    if (state.addedMarketplace) steps.push(['plugin', 'marketplace', 'remove', MARKETPLACE]);
    let ok = true;
    for (const args of steps) {
        const label = `codex ${args.join(' ')}`;
        if (dryRun) { lines.push(`${tag}: would run ${label}`); continue; }
        const r = run('codex', args);
        if (r.status === 0) lines.push(`${tag}: ${label} ok`);
        else { ok = false; lines.push(`${tag}: ${label} FAILED (${reason(r)}); run it by hand.`); }
    }
    if (!dryRun && ok) { try { fs.rmSync(statePath(home, plugin), { force: true }); } catch { /* ignore */ } }
    return { lines, changed: !dryRun && ok };
}

module.exports = { installCodexPlugin, installCodexDesignPlugin, uninstallCodexPlugin, PLUGIN_ID, DESIGN_PLUGIN_ID, MARKETPLACE, GITHUB_SOURCE, statePath };
