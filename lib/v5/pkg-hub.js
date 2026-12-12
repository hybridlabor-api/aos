'use strict';
// v5 package contract for the AOS Hub service. Same shape as pkg-gateway:
// launchd plist on macOS, systemd user unit on Linux, a Startup-folder .vbs on
// Windows. ctx = { home, run, dryRun, platform, log, nodePath, aosRoot, env? }.
const fs = require('fs');
const path = require('path');
const http = require('http');
const win = require('./win-startup');
const { runsScript, xml, uidOf, sayOf, svc, systemctl, schtasks, legacyTask, launchctl } = require('./svc');

const LABEL = 'com.bdb.aos.hub';
const UNIT = `${LABEL}.service`;
const WIN_TASK = 'AOS_Hub';
const HUB_PORT = 7900;
// Written by beta.2 for the scheduled task; only cleaned up now.
const WIN_XML_NAME = 'aos-hub-task.xml';

const plistPath = (home) => path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`);
const unitPath = (home) => path.join(home, '.config', 'systemd', 'user', UNIT);
const hubBin = (aosRoot) => path.join(aosRoot, 'bin', 'aos-hub.mjs');

function buildPlist({ nodePath, aosRoot, home, pathEnv }) {
    const str = (s) => `<string>${xml(s)}</string>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    ${str(LABEL)}
    <key>ProgramArguments</key>
    <array>
        ${str(nodePath)}
        ${str(hubBin(aosRoot))}
        ${str('--serve')}
        ${str('--watch')}
        ${str('--port')}
        ${str(String(HUB_PORT))}
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>10</integer>
    <key>StandardOutPath</key>
    ${str(path.join(home, '.aos', 'hub', 'stdout.log'))}
    <key>StandardErrorPath</key>
    ${str(path.join(home, '.aos', 'hub', 'stderr.log'))}
    <key>EnvironmentVariables</key>
    <dict>
        <key>HOME</key>
        ${str(home)}
        <key>PATH</key>
        ${str(pathEnv)}
    </dict>
</dict>
</plist>
`;
}

// Systemd quoting: ExecStart arguments in double quotes, backslash and quote escaped.
function buildUnit({ nodePath, aosRoot, pathEnv }) {
    const q = (s) => `"${String(s).replace(/["\\]/g, '\\$&')}"`;
    return `[Unit]
Description=AOS Hub

[Service]
ExecStart=${q(nodePath)} ${q(hubBin(aosRoot))} --serve --watch --port ${HUB_PORT}
Environment=${q(`PATH=${pathEnv}`)}
Restart=always
RestartSec=5
StandardOutput=append:%h/.aos/hub/stdout.log
StandardError=append:%h/.aos/hub/stderr.log

[Install]
WantedBy=default.target
`;
}

// Probe /api/health; true only when an aos-hub answers.
const hubAnswers = (port = HUB_PORT, timeoutMs = 800) => new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: timeoutMs }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { text += c; });
        res.on('end', () => {
            try { resolve(res.statusCode === 200 && JSON.parse(text).ok === true && JSON.parse(text).service === 'aos-hub'); }
            catch { resolve(false); }
        });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
});

// A manual hub (no --watch, no service manager) already bound to 7900: a
// second hub would only lose the port race. Install skips instead.
async function manualHubRunning(ctx) {
    // Once the service is installed, the hub on the port is the service's own: an update must go through.
    if (detect(ctx) || needsMigration(ctx)) return false;
    if (!await hubAnswers(ctx.hubPort || HUB_PORT)) return false; // hubPort: tests only
    try {
        const rec = JSON.parse(fs.readFileSync(path.join(ctx.home, '.aos', 'hub', 'hub.json'), 'utf8'));
        if (Number.isInteger(rec.pid) && rec.pid > 0 && rec.pid !== process.pid) return true;
    } catch { /* no hub.json: still a foreign listener, report it */ }
    return true;
}

function planActions(ctx, verb) {
    const a = ctx.platform !== 'darwin' ? [] : [`write ${plistPath(ctx.home)}`, verb === 'update' ? `launchctl kickstart -k gui/<uid>/${LABEL} (fallback: bootout + bootstrap)` : `launchctl bootout gui/<uid>/${LABEL} (ignored if not loaded)`, ...(verb === 'update' ? [] : [`launchctl bootstrap gui/<uid> ${plistPath(ctx.home)}`])];
    if (ctx.platform === 'linux') a.push(`write ${unitPath(ctx.home)}`, 'systemctl --user daemon-reload', `systemctl --user enable --now ${UNIT}`);
    if (ctx.platform === 'win32') a.push(`schtasks /End + /Delete /TN ${WIN_TASK} (legacy task, ignored if absent)`, 'stop the running hub (powershell Stop-Process by script path)', `write ${win.vbsPath(ctx, LABEL)}`, `wscript.exe ${win.vbsPath(ctx, LABEL)}`);
    return a;
}

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

async function apply(ctx, verb) {
    const hubStart = Date.now();
    const { home, platform, nodePath, aosRoot } = ctx;
    const say = sayOf(ctx);
    const sayTiming = () => say(`[timing] hub ${verb}: ${((Date.now() - hubStart) / 1000).toFixed(1)}s`);
    const actions = planActions(ctx, verb);
    if (ctx.dryRun) return { ok: true, dryRun: true, actions };

    // Unchanged service definition + an answering hub: rewriting the file and restarting would only churn
    // the service. Changed hub code still reaches the running hub on its own: its --watch loop exits on a
    // newer code stamp and launchd/systemd restarts it (bin/aos-hub.mjs codeStamp).
    if (verb === 'update') {
        const svc = platform === 'darwin' ? [plistPath(home), buildPlist({ nodePath, aosRoot, home, pathEnv: pathEnvOf(ctx) })]
            : platform === 'linux' ? [unitPath(home), buildUnit({ nodePath, aosRoot, pathEnv: pathEnvOf(ctx) })]
                : platform === 'win32' ? [win.vbsPath(ctx, LABEL), win.buildVbs(home, [nodePath, hubBin(aosRoot), '--serve', '--watch', '--port', String(HUB_PORT)])] : null;
        if (svc && readText(svc[0]) === svc[1] && await hubAnswers(ctx.hubPort || HUB_PORT)) {
            say(`hub unchanged: service definition matches; not rewritten or restarted`);
            sayTiming();
            return { ok: true, actions, started: false, unchanged: true };
        }
    }

    const doubleStart = await manualHubRunning(ctx);
    if (doubleStart) {
        say(`an AOS Hub is already answering on 127.0.0.1:${HUB_PORT} but was not started by the service; stop it first (aos-hub stop), nothing installed`);
        return { ok: false, skipped: true, actions, detail: 'manual hub already running on the port' };
    }

    let started = false;
    if (platform === 'darwin') {
        const plist = plistPath(home);
        fs.mkdirSync(path.dirname(plist), { recursive: true });
        fs.writeFileSync(plist, buildPlist({ nodePath, aosRoot, home, pathEnv: pathEnvOf(ctx) }), { mode: 0o644 });
        const domain = `gui/${uidOf(ctx)}`;
        const target = `${domain}/${LABEL}`;
        // bootout can return before launchd has fully unloaded the job; one delayed retry covers that race.
        const reload = async () => {
            await launchctl(ctx, ['bootout', target]);
            if (await launchctl(ctx, ['bootstrap', domain, plist])) return true;
            await (ctx.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))))(500);
            return launchctl(ctx, ['bootstrap', domain, plist]);
        };
        const ok = verb === 'update' ? (await launchctl(ctx, ['kickstart', '-k', target])) || (await reload()) : await reload();
        started = !!ok;
        if (!ok) say(`launchctl ${verb === 'update' ? 'kickstart/bootstrap' : 'bootstrap'} reported an error; check "launchctl list | grep ${LABEL}"`);
    } else if (platform === 'linux') {
        const unit = unitPath(home);
        fs.mkdirSync(path.dirname(unit), { recursive: true });
        fs.writeFileSync(unit, buildUnit({ nodePath, aosRoot, pathEnv: pathEnvOf(ctx) }), { mode: 0o644 });
        const err = (await systemctl(ctx, ['daemon-reload'])) || (await systemctl(ctx, ['enable', '--now', UNIT])) || (verb === 'install' ? null : await systemctl(ctx, ['restart', UNIT]));
        started = !err;
        if (err) say(`${err}; start it with "aos-hub start"`);
    } else if (platform === 'win32') {
        // beta.2 registered a scheduled task (admin only); drop it so a logon cannot start a second hub.
        await legacyTask(ctx, WIN_TASK, ['/End', '/TN', WIN_TASK]);
        await legacyTask(ctx, WIN_TASK, ['/Delete', '/TN', WIN_TASK, '/F']);
        unlinkIfPresent(path.join(home, '.aos', 'hub', WIN_XML_NAME));
        await svc(ctx, 'powershell', win.stopArgs([hubBin(aosRoot)]));
        const vbs = win.vbsPath(ctx, LABEL);
        fs.mkdirSync(path.dirname(vbs), { recursive: true });
        fs.writeFileSync(vbs, win.buildVbs(home, [nodePath, hubBin(aosRoot), '--serve', '--watch', '--port', String(HUB_PORT)]));
        const err = await svc(ctx, 'wscript.exe', [vbs]);
        started = !err;
        if (err) say(`${err}; start it with "aos-hub start"`);
    } else say('no service is registered on this platform yet; start it with "aos-hub start"');

    sayTiming();
    return { ok: true, actions, started };
}

// PATH for the service environment: node's dir plus the usual local bins, so
// the service finds git/npm like a login shell would.
function pathEnvOf(ctx) {
    if (typeof ctx.pathEnv === 'string' && ctx.pathEnv) return ctx.pathEnv;
    const parts = [path.dirname(ctx.nodePath || process.execPath), path.join(ctx.home, '.local', 'bin'), '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
    return [...new Set(parts)].join(path.delimiter);
}

function detect(ctx) {
    const svc = ctx.platform === 'darwin' ? plistPath(ctx.home) : ctx.platform === 'linux' ? unitPath(ctx.home) : ctx.platform === 'win32' ? win.vbsPath(ctx, LABEL) : null;
    return !!svc && fs.existsSync(svc) && fs.existsSync(hubBin(ctx.aosRoot));
}

// beta.2 left only its task XML (the task itself needed admin and often never ran): not installed,
// but `aos update` must still migrate it to the .vbs and a fresh install must still install it.
const needsMigration = (ctx) => ctx.platform === 'win32' && !detect(ctx) && fs.existsSync(path.join(ctx.home, '.aos', 'hub', WIN_XML_NAME)) && fs.existsSync(hubBin(ctx.aosRoot));
// Registry row: `migrate` makes `aos update` treat the hub as installed.
const detectRow = (ctx) => ({ installed: detect(ctx), migrate: needsMigration(ctx), version: null });

// Service definition written by AOS: independent of the hub bin, so an uninstall after the files are gone still finds it.
function present(ctx) {
    const f = ctx.platform === 'darwin' ? plistPath(ctx.home) : ctx.platform === 'linux' ? unitPath(ctx.home) : ctx.platform === 'win32' ? win.vbsPath(ctx, LABEL) : null;
    try { return !!f && runsScript(fs.readFileSync(f, 'utf8'), 'aos-hub.mjs'); } catch { return false; }
}

const install = (ctx) => apply(ctx, 'install');
// Regenerates the service definition; the hub's own data (hub.json, logs) stays.
const update = (ctx) => apply(ctx, 'update');

// The hub answering /api/health is the whole contract; a short retry covers the launchd/systemd start delay.
// Windows: a cold node start behind wscript + the watchdog + antivirus routinely takes longer than 5 s.
async function verify(ctx, { tries = ctx.platform === 'win32' ? 30 : 10 } = {}) {
    const sleep = ctx.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    let last = { ok: false, detail: 'not probed' };
    for (let i = 0; i < tries; i++) {
        const up = await hubAnswers(HUB_PORT);
        last = up ? { ok: true, detail: `hub answers on 127.0.0.1:${HUB_PORT}` } : { ok: false, detail: `no hub on 127.0.0.1:${HUB_PORT}` };
        if (last.ok) return last;
        if (i < tries - 1) await sleep(500);
    }
    return last;
}

const unlinkIfPresent = (file) => {
    try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
};

async function uninstall(ctx) {
    const { home, platform } = ctx;
    const files = [plistPath(home), unitPath(home), win.vbsPath(ctx, LABEL), path.join(home, '.aos', 'hub', WIN_XML_NAME)];
    const actions = [`launchctl bootout gui/<uid>/${LABEL}`, ...files.map((f) => `remove ${f}`)];
    if (ctx.dryRun) return { ok: true, dryRun: true, actions };

    if (platform === 'darwin') await launchctl(ctx, ['bootout', `gui/${uidOf(ctx)}/${LABEL}`]);
    else if (platform === 'linux') {
        await systemctl(ctx, ['disable', '--now', UNIT]);
        await systemctl(ctx, ['daemon-reload']);
    } else if (platform === 'win32') {
        await legacyTask(ctx, WIN_TASK, ['/End', '/TN', WIN_TASK]);
        await legacyTask(ctx, WIN_TASK, ['/Delete', '/TN', WIN_TASK, '/F']);
        // Removing the .vbs only stops the next logon start; the running hub would keep the port.
        await svc(ctx, 'powershell', win.stopArgs([hubBin(ctx.aosRoot)]));
    }
    // No service manager (container) or a hand-started hub: stop it by hub.json, then drop its runtime state.
    try { await svc(ctx, ctx.nodePath || process.execPath, [hubBin(ctx.aosRoot), 'stop']); } catch { /* bin gone or no hub running */ }
    const aosDir = path.join(home, '.aos');
    files.push(path.join(aosDir, 'hub', 'hub.json'), path.join(aosDir, 'status.json'), path.join(aosDir, 'endpoints.json'));
    files.forEach(unlinkIfPresent);
    return { ok: true, actions };
}

module.exports = { hubAnswers, id: 'hub', name: 'AOS Hub', detect, present, needsMigration, detectRow, install, update, verify, uninstall, buildPlist, buildUnit, LABEL, UNIT, WIN_TASK, HUB_PORT };
