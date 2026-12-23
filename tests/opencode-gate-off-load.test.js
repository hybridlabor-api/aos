// gate:false must not make the plugin depend on go-gate.mjs: missing or stale gate file => plugin still loads.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

function install(flag, gateFile) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-oc-gateoff-'));
    fs.mkdirSync(path.join(dir, 'plugins'));
    fs.copyFileSync(path.join(ROOT, '.opencode', 'plugins', 'bdb-aos.js'), path.join(dir, 'plugins', 'bdb-aos.js'));
    fs.cpSync(path.join(ROOT, '.opencode', 'plugins', 'lib'), path.join(dir, 'plugins', 'lib'), { recursive: true });
    const hooks = path.join(dir, 'plugins', 'aos-hooks');
    fs.cpSync(path.join(ROOT, '.claude', 'hooks'), hooks, { recursive: true });
    fs.writeFileSync(path.join(hooks, 'aos-profile.json'), JSON.stringify(flag));
    if (gateFile === 'missing') fs.rmSync(path.join(hooks, 'go-gate.mjs'));
    if (gateFile === 'stale') fs.writeFileSync(path.join(hooks, 'go-gate.mjs'), 'export const slug = (s) => s;\n');
    return dir;
}
const load = (dir) => import(pathToFileURL(path.join(dir, 'plugins', 'bdb-aos.js')).href);

for (const gateFile of ['present', 'missing', 'stale']) {
    test(`gate:false loads the plugin with a ${gateFile} go-gate.mjs`, async () => {
        const dir = install({ contextHooks: true, gate: false }, gateFile);
        try {
            const mod = await load(dir);
            const hooks = await mod.default.server({ directory: dir, client: {} });
            assert.ok(hooks['tool.execute.before'], 'tool hook registered');
        } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
    });
}

test('gate on with a missing go-gate.mjs still fails loudly', async () => {
    const dir = install({ contextHooks: true }, 'missing');
    try { await assert.rejects(load(dir)); } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
