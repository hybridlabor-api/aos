'use strict';
// One parallel `npm view` per package, cached 24 h. Offline = remote 'unknown'; never throws.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const DAY = 24 * 3600 * 1000;
const cachePath = (home) => path.join(home, '.aos', 'cache', 'versions.json');

const npmView = (name) => new Promise((resolve, reject) => {
    const inv = require('../cli-spawn').invocation('npm', ['view', name, 'version']);
    execFile(inv.file, inv.args, { timeout: 8000, encoding: 'utf8', windowsHide: true, ...inv.options }, (e, out) => (e ? reject(e) : resolve(String(out).trim())));
});

function readCache(home) {
    try { return JSON.parse(fs.readFileSync(cachePath(home), 'utf8')); } catch { return {}; }
}

function readCacheEntry(home, name) {
    const hit = readCache(home)[name];
    return hit && typeof hit.v === 'string' && typeof hit.t === 'number' ? hit : null;
}

function writeCacheEntries(home, fresh) {
    if (!fresh || !Object.keys(fresh).length) return;
    try {
        fs.mkdirSync(path.dirname(cachePath(home)), { recursive: true });
        fs.writeFileSync(cachePath(home), JSON.stringify({ ...readCache(home), ...fresh }));
    } catch { /* cache is optional */ }
}

function writeCacheEntry(home, name, v, t) {
    writeCacheEntries(home, { [name]: { v, t } });
}

// Latest version of one package through the shared cache: a fresh hit never hits the network; a miss fetches
// (bounded by npmView's timeout) and is returned as fetched so the caller can persist it in one write.
// A failed fetch resolves the floor (a version known to exist) or 'unknown'; never throws.
async function lookupLatest(name, { home, now = Date.now(), ttlMs = DAY, npmView: view = npmView, isNewer = (l, r) => l !== r, floor } = {}) {
    const hit = readCacheEntry(home, name);
    const stale = hit && floor && isNewer(hit.v, floor);
    if (hit && !stale && now - hit.t < ttlMs) return { remote: hit.v, fromCache: true };
    try {
        const v = await view(name);
        const clean = v ? String(v).trim().split(/\s+/)[0] : '';
        if (clean) return { remote: clean, fromCache: false, fetched: { v: clean, t: now } };
    } catch { /* offline or registry down */ }
    return { remote: floor || 'unknown', fromCache: false };
}

// Independent lookups in parallel, persisted in one cache write. Returns { [npmName]: remoteOrUnknown }.
async function primeLatestCache(names, opts = {}) {
    const results = await Promise.all([...new Set(names || [])].map(async (name) => ({ name, r: await lookupLatest(name, opts) })));
    const fresh = {};
    for (const { name, r } of results) if (r.fetched) fresh[name] = r.fetched;
    writeCacheEntries(opts.home, fresh);
    return Object.fromEntries(results.map(({ name, r }) => [name, r.remote]));
}

// pkgs: [{ id, npm, local, pin? }]; a pin replaces the registry lookup (the installer installs exactly that version); opts.isNewer(local, remote) is installer.isNewerVersion.
// opts.floor: { npmName: version } of packages known to exist at least that new (the running kernel). A cache entry
// older than its floor is stale, so a release made after the last lookup is never reported as the latest.
async function checkAll(pkgs, { home, now = Date.now(), npmView: view = npmView, isNewer = (l, r) => l !== r, floor = {} } = {}) {
    const fresh = {};
    const rows = await Promise.all(pkgs.map(async (p) => {
        if (p.pin) return { id: p.id, local: p.local || null, remote: p.pin, outdated: Boolean(p.local) && isNewer(p.local, p.pin) };
        const { remote, fetched } = await lookupLatest(p.npm, { home, now, npmView: view, isNewer, floor: floor[p.npm] });
        if (fetched) fresh[p.npm] = fetched;
        // A non-semver local (openwiki's 'ok' sentinel when its banner carries no version) is unknown, not
        // older: declaring it outdated made every update reinstall a current CLI.
        const semverish = (v) => /^\d+\.\d+\.\d+/.test(String(v || ''));
        const outdated = remote !== 'unknown' && semverish(p.local) && semverish(remote) && isNewer(p.local, remote);
        return { id: p.id, local: p.local || null, remote, outdated };
    }));
    writeCacheEntries(home, fresh);
    return rows;
}

module.exports = { checkAll, cachePath, DAY, readCache, readCacheEntry, writeCacheEntry, writeCacheEntries, lookupLatest, primeLatestCache };
