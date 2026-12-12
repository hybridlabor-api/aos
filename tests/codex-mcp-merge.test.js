const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { mergeCodexTomlMcpServers } = require('../installer.js');
const { membShared, parseCodexTables } = require('../lib/mcp-secrets.js');

describe('mergeCodexTomlMcpServers', () => {
    test('merges AOS servers into config.toml, skips user-owned tables, and is idempotent', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-codex-mcp-'));
        const file = path.join(tmp, 'config.toml');
        fs.writeFileSync(file, '[features]\nhooks = true\n\n[mcp_servers.openwiki]\ncommand = "openwiki"\n');

        const servers = {
            openwiki: { command: 'x' },
            memb_mcp: { command: '/py', args: ['/run.py'], env: { GEMINI_API_KEY: '' } },
        };

        const skipped = mergeCodexTomlMcpServers(file, servers);
        const afterFirst = fs.readFileSync(file, 'utf8');

        assert.deepEqual(skipped, ['openwiki']);
        assert.equal(
            afterFirst.split('\n').filter((l) => l === '[mcp_servers.openwiki]').length,
            1,
            'user-owned openwiki table must not be duplicated'
        );
        assert.ok(afterFirst.includes('[mcp_servers.memb_mcp]'));
        assert.ok(afterFirst.includes('# AOS:MCP:START'));
        assert.ok(afterFirst.includes('# AOS:MCP:END'));
        assert.ok(!afterFirst.includes('env = { GEMINI_API_KEY'), 'secret variables are declared to the launcher, not written as env');
        const memb = parseCodexTables(afterFirst).memb_mcp;
        assert.ok(memb && !memb.unparsed.length, 'memb_mcp table parses');
        assert.deepEqual(memb.env, {}, 'no inline env on the memb_mcp entry');
        if (membShared()) {
            // Shared daemon (POSIX, AOS_MEMB_SHARED unset): memb_mcp is the stdio shim
            // `node <shim> memb`; the shim resolves GEMINI_API_KEY for the daemon it starts,
            // so the entry carries no --vars declaration (fallback below keeps it).
            assert.equal(memb.fields.command, 'node');
            assert.match(memb.fields.args[0], /aos-mcp-shim\.mjs$/);
            assert.deepEqual(memb.fields.args.slice(1), ['memb']);
            assert.ok(!memb.fields.args.includes('--vars'), 'shim entry declares no launcher vars');
        } else {
            assert.ok(afterFirst.includes('"--vars", "GEMINI_API_KEY"'));
        }

        mergeCodexTomlMcpServers(file, servers);
        const afterSecond = fs.readFileSync(file, 'utf8');

        assert.equal(afterSecond, afterFirst, 're-run must not change the file');
        assert.equal(
            afterSecond.split('# AOS:MCP:START').length - 1,
            1,
            'exactly one AOS:MCP block after re-run'
        );

        fs.rmSync(tmp, { recursive: true, force: true });
    });
});
