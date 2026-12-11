const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const run = (code) => execFileSync(process.execPath, ['-e', code, '--', '-y'], { cwd: ROOT, encoding: 'utf8' });

test('-y selection never includes heavy desktop-app MCPs on a fresh install', () => {
    const out = run(`const i = require('./installer.js'); i.promptMcpSelection('1').then((s) => console.log('SEL=' + JSON.stringify({ s, heavy: Object.keys(i.HEAVY_MCP_DIRS) })));`);
    const { s, heavy } = JSON.parse(/SEL=(.*)/.exec(out)[1]);
    assert.ok(heavy.includes('RhinoMCP') && heavy.includes('tdmcp') && heavy.includes('vectorworks-mcp'));
    assert.deepEqual(s.filter((m) => heavy.includes(m)), []);
});

test('heavyMcpNotice lists installed heavy servers and the removal command, nothing else', () => {
    const i = require('../installer.js');
    assert.equal(i.heavyMcpNotice(['github', 'mcsc']), null);
    const n = i.heavyMcpNotice(['RhinoMCP', 'tdmcp', 'mcsc']);
    assert.match(n, /bdb_rhino_mcp, bdb_td_minddesigner/);
    assert.match(n, /claude mcp remove/);
    assert.doesNotMatch(n, /mcsc/);
});
