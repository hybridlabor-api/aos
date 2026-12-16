# Bidibox Setup

> **Status: scaffold.** This checklist mirrors the structure of the Modal
> setup guide it is adapted from, but every Bidibox-specific value is a
> `TODO(user)` placeholder until the official Bidibox docs are supplied.
> Registration steps below use this repo's own MCP conventions; the
> Bidibox values plugged into them are marked.

Structure adapted from digitalsamba/agent-video-toolkit docs/modal-setup.md (MIT).

## 1. Create a Bidibox account

1. TODO(user): Bidibox signup URL and plan names — from official docs.
2. TODO(user): Whether a payment method is required before running jobs —
   from official docs.
3. TODO(user): Free-tier limits, if any — from official docs.

## 2. Credentials (environment variable only)

- TODO(user): Credential type (API key, bearer token, or other) and where
  it is created/rotated — from official docs.
- TODO(user): Official environment variable name for the credential. Until
  confirmed, this repo uses the local working name `BIDIBOX_API_KEY` as a
  placeholder only.

Rules (non-negotiable):

- The credential is passed via an environment variable **only**. Never put
  it in a committed file, never paste it into chat, and never commit a
  `.env` file.
- Reference it in MCP config by environment interpolation, the pattern
  already used in this repo's root `mcp_config.json`
  (`bdb_remoteos_mcp` passes `"REMOTEOS_API_KEY": "${REMOTEOS_API_KEY}"`).
- If a credential is ever pasted anywhere visible, treat it as compromised
  and rotate it.

Set it in your shell profile or harness environment, for example:

```bash
export BIDIBOX_API_KEY="<value from Bidibox dashboard>"   # placeholder name, see TODO above
```

## 3. Register the Bidibox MCP server per harness

Repo conventions this section follows (found in-repo, reusable for any
remote MCP server):

- Root template `mcp_config.json`: top-level `mcpServers` map; entries are
  `{command, args, env}` for local servers, with secrets interpolated from
  the environment (`${VAR}`) and bundled server paths via `__MCPS_DIR__`.
- Remote-server entry shape documented in `docs/mcp-gateway.md`:
  `{type: "streamable-http", url, headers}`.
- Per-harness config locations and formats: `lib/harnesses.json` and
  `docs/harness-table-design.md`. OpenCode uses the root key `mcp` instead
  of `mcpServers` (see `lib/mcp-secrets.js`, `lib/uninstall-records.js`).
- Tool names and argument schemas are always taken from `tools/list` after
  connecting — never invented here.

TODO(user): Bidibox transport type — local stdio command vs. remote URL —
and the server address. This decides which entry shape applies. Open
inputs #1 in `SKILL.md`.

Generic registration steps (add one `bidibox_render` entry; replace the
placeholder values once the official docs are supplied):

- **Claude Code:** add the entry under `mcpServers` in the global config
  (`$CLAUDE_CONFIG_DIR/.claude.json`, fallback `~/.claude.json`) or a
  workspace `.mcp.json`, per `docs/harness-table-design.md`.
- **Codex:** register the server in Codex's MCP config (the installer
  registers AOS servers there too — see `docs/plugin-migration.md`), then
  verify the entry appears via `codex mcp list --json` (see
  `docs/delegation-routing.md`).
  TODO(user): Confirm the exact Codex config file and key from the
  official Bidibox/Codex docs before writing it.
- **OpenCode:** add the entry under the root key `mcp` (not `mcpServers`)
  in the OpenCode config, following the entry shape the harness accepts.
- **agy:** add the entry under `mcpServers` in
  `~/.gemini/config/mcp_config.json` (global) or `.agents/mcp_config.json`
  (workspace), per `lib/harnesses.json`.

Placeholder skeleton (not runnable until the TODOs are filled):

```json
{
  "mcpServers": {
    "bidibox_render": {
      "type": "streamable-http",
      "url": "<TODO(user): Bidibox MCP server address>",
      "headers": {
        "Authorization": "Bearer ${BIDIBOX_API_KEY}"
      }
    }
  }
}
```

The header name and value format above are placeholders too:

- TODO(user): Auth header format (header name, scheme) required by Bidibox
  — from official docs.

## 4. First smoke job

1. Start the harness with the `bidibox_render` server registered and confirm
   it answers `tools/list` without an auth error.
2. TODO(user): The smallest official example job (for example a short TTS
   or a minimal media transform) from the Bidibox docs — use that exact
   example for the first run, not an invented one.
3. Run the smoke job end to end: pack, submit, collect, then verify the
   output locally (`ffprobe` for media, `file` for the rest) as described
   in `SKILL.md` section 3.4.

## 5. REST fallback

The REST API is a fallback for when the MCP path is unavailable (see
`SKILL.md` section 2).

- TODO(user): Bidibox REST API base URL — from official docs. Open inputs #3.
- TODO(user): REST auth header / signing method — from official docs.

## 6. Troubleshooting (placeholders — fill from real runs)

| Symptom | Check first |
| :--- | :--- |
| Server does not connect | TODO(user): Bidibox connectivity/port requirements from official docs. |
| Auth rejected despite a valid key | Confirm the environment variable actually reaches the server process (a harness may spawn MCP servers without inheriting your shell profile); then TODO(user): Bidibox token-scoping requirements from official docs. |
| Expected tool missing | Re-run `tools/list`; TODO(user): Bidibox tool-availability/version notes from official docs. |
| Job stuck or expired | TODO(user): Bidibox job lifetime and status semantics from official docs. |
| Partial outputs | Report them as partial (SKILL.md section 5); TODO(user): Bidibox partial-failure semantics from official docs. |

## 7. Costs and regions

- TODO(user): Cost model, free tier, and billing granularity — from
  official docs. Open inputs #7.
- TODO(user): Available regions and how to select one — from official
  docs. Open inputs #8.

## Open inputs (setup)

1. TODO(user): Bidibox signup URL, plan names, payment requirements, and free-tier limits.
2. TODO(user): Credential type, creation/rotation location, and official environment variable name.
3. TODO(user): MCP transport type (stdio vs. remote URL), server address, and auth header format.
4. TODO(user): Exact per-harness registration details (config file, root key, entry shape) confirmed against official docs.
5. TODO(user): Smallest official example job for the smoke test.
6. TODO(user): REST base URL and REST auth method (fallback path).
7. TODO(user): Troubleshooting facts (connectivity, token scoping, tool availability, job lifetime, partial-failure semantics).
