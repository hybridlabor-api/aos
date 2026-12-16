# Bidibox Setup

> **Status: partially verified (2026-12-16).** This checklist mirrors the
> structure of the Modal setup guide it is adapted from. Bidibox values
> below are verified against the live endpoints, public pages and product
> source (evidence: `docs/bidibox-api-mcp.md`); remaining `TODO(user)`
> items are genuine unknowns (Q1–Q12 there). Registration steps use this
> repo's own MCP conventions.

Structure adapted from digitalsamba/agent-video-toolkit docs/modal-setup.md (MIT).

## 1. Create a Bidibox account

1. Entry point: <https://bidibox.rcentry.pro/new> (verified 2026-12-16:
   302-redirects to `/login`; app login at
   <https://app.bidibox.rcentry.pro/login>). Registration itself runs
   through the IdP at `https://id.rcentry.pro` (internal handoff 2026-11-30;
   IdP did not connect during research on 2026-12-16 — see Q2/Q11 in
   `docs/bidibox-api-mcp.md`). Plan names: Micro, Pro, Legend, Legend
   Bundle (Terms §3, <https://bidibox.rcentry.pro/terms.html>).
2. Payment method: required at sign-up for the Micro free trial (Terms §3).
   No payment method is documented as required before a paid plan's trials
   (only Micro has one).
3. Free tier: no free tier beyond the Micro 1-month free trial on monthly
   billing; Pro/Legend/Legend Bundle have no trial (Terms §3).

## 2. Credentials (environment variable only)

- Credential types (verified 2026-12-16, `docs/bidibox-api-mcp.md` §3.2/§6.1):
  MCP accepts only an OAuth 2.1 Bearer JWT from the Bidibox IdP
  (`https://id.rcentry.pro`, public PKCE client `bidibox-mcp`). REST accepts
  that same JWT **or** a Sanctum personal access token (Bearer), team-wide,
  with abilities `read|write|deploy|delete` mapped from scopes
  `mcp:read|write|deploy|delete`.
  TODO(user): where Sanctum tokens are created/rotated in the UI, and the
  per-harness token injection/refresh path for MCP — not verifiable behind
  login. See Q7 there.
- Official environment variable name: `BIDIBOX_API_TOKEN` (Bearer token for
  REST and for the CLI's MCP snippet; verified in the Bidibox CLI source,
  `packages/bidibox-cli/src/cli.mjs`). This replaces the earlier local
  working name `BIDIBOX_API_KEY`, which was never an official name.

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
export BIDIBOX_API_TOKEN="<value issued by Bidibox>"   # official CLI env var name (verified 2026-12-16)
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

Bidibox transport is **remote Streamable HTTP** (verified live + source,
`docs/bidibox-api-mcp.md` §3.1): POST JSON-RPC to
`https://mcp.bidibox.rcentry.pro/mcp`, GET opens the SSE progress stream.
So the `{type: "streamable-http", url, headers}` entry shape below is the
correct one — no local stdio command exists.

Generic registration steps (add one `bidibox_render` entry with the
verified values from section 3 above):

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

Registration skeleton (shape verified via the Bidibox CLI's own
`bidibox mcp config` snippet; runnable once a valid token is supplied):

```json
{
  "mcpServers": {
    "bidibox_render": {
      "type": "streamable-http",
      "url": "https://mcp.bidibox.rcentry.pro/mcp",
      "headers": {
        "Authorization": "Bearer ${BIDIBOX_API_TOKEN}"
      }
    }
  }
}
```

The header format is verified (live 401 challenge + OAuth metadata +
CLI snippet, `docs/bidibox-api-mcp.md` §3.2): `Authorization: Bearer <token>`
is the only bearer method. The token itself is an OAuth 2.1 JWT from
`https://id.rcentry.pro` (client `bidibox-mcp`, scopes
`mcp:read|write|deploy|delete`) — a static env value works only until the
JWT expires.
TODO(user): confirm per harness whether interactive OAuth or injected
Bearer is the supported registration path. See Q7 there.

## 4. First smoke job

1. Start the harness with the `bidibox_render` server registered and confirm
   it answers `tools/list` without an auth error.
2. No published example job was found on any public page or in the MCP
   skill catalog. Smallest sequence derivable from the verified tool
   schemas (`docs/bidibox-api-mcp.md` §4): `sandbox_create` →
   `sandbox_exec` with a trivial command → `sandbox_kill`.
   TODO(user): confirm a sanctioned smoke example with the Bidibox owner
   (e.g. an `ffmpeg -version` exec) before the first real run.
3. Run the smoke job end to end: pack, submit, collect, then verify the
   output locally (`ffprobe` for media, `file` for the rest) as described
   in `SKILL.md` section 3.4.

## 5. REST fallback

The REST API is a fallback for when the MCP path is unavailable (see
`SKILL.md` section 2).

- REST API base URL: `https://app.bidibox.rcentry.pro/api/v1` (verified:
  source defaults + live 401s; `docs/bidibox-api-mcp.md` §6).
- REST auth: `Authorization: Bearer <token>` — either an IdP JWT (then send
  `X-Tenant-Id` when the user belongs to several teams) or a team-wide
  Sanctum token with the route's ability. Unauthenticated → 401; wrong
  tenant → 403 `tenant_forbidden`; missing ability → 403
  `insufficient_token_ability` (`docs/bidibox-api-mcp.md` §6.1).
- Known broken path: MCP `manage_serverless` targets
  `/v1/serverless/functions*` (live 404); REST owns `/v1/serverless*` with
  no invoke route. Use the sandbox tools for agent-run jobs until this is
  resolved (`docs/bidibox-api-mcp.md` §6.3, Q3).

## 6. Troubleshooting (behaviour verified from source; live-run notes still TODO)

| Symptom | Check first |
| :--- | :--- |
| Server does not connect | Public MCP endpoint is HTTPS on `mcp.bidibox.rcentry.pro` (default 443; the server's internal port 8787 sits behind a proxy and is not client-facing). Check `GET /health` returns 200. |
| Auth rejected despite a valid key | Confirm the env var reaches the server process (a harness may spawn MCP servers without inheriting your shell profile). Then check the verified failure modes: JWT `iss`/`aud`/`exp` and tenant claim (MCP verifier, fail-closed); REST needs `X-Tenant-Id` when ambiguous and a **team-wide** token (403 `team_wide_token_required` / `tenant_forbidden`). TODO(user): token creation/scoping UI path — behind login (Q7 in `docs/bidibox-api-mcp.md`). |
| Expected tool missing | Re-run `tools/list` after auth. Sandbox tools return `sandbox_unavailable` when E2B is not configured server-side; serverless `invoke` currently 404s (known bug, Q3). TODO(user): confirm live `tools/list` matches the 16 source tools (Q1). |
| Job stuck or expired | Async tasks: `queued → working → completed\|failed\|cancelled`, in-memory TTL 1 h (lost on restart). Sandbox lifetime ≤3600 s, one exec ≤300 s. Poll `tasks/get` or SSE `GET /mcp?taskId=…`. TODO(user): recommended polling interval (Q8). |
| Partial outputs | Report them as partial (SKILL.md section 5). Verified causes: exec output truncated at 1 MiB (text), transfer SHA-256 mismatch errors, in-memory artifact store lost on restart/deploy. TODO(user): >5 MiB binary extraction path from sandboxes (Q6). |

## 7. Costs and regions

- Costs (Terms §3, <https://bidibox.rcentry.pro/terms.html>): Micro $19,
  Pro $49, Legend $99, Legend Bundle $149 per month (USD); Micro 1-month
  free trial (payment method required); sandboxes capped at
  $0.19/sandbox-hour; GPU jobs billed by usage; serverless included in plan
  limits (fair use).
  TODO(user): GPU per-unit price — not published (Q4 in
  `docs/bidibox-api-mcp.md`).
- Regions (Terms §2, Privacy §5): default EU `europe-west3` (Google Cloud
  Frankfurt); sandbox/GPU capacity may run on US-based providers (E2B,
  Modal Labs, RunPod).
  TODO(user): region selection method (Q10 there).

## Open inputs (setup)

Verified 2026-12-16 (evidence: `docs/bidibox-api-mcp.md`). Open remainders:

1. Signup/plans/trial — **filled** (entry `bidibox.rcentry.pro/new` →
   login/IdP; Micro $19 with 1-month trial, payment method required).
   TODO(user): canonical signup URL once the IdP answers again (Q2/Q11).
2. Credential type + env var — **filled** (OAuth JWT for MCP; JWT or
   Sanctum PAT for REST; `BIDIBOX_API_TOKEN`). TODO(user): token
   creation/rotation location + per-harness injection (Q7).
3. MCP transport/address/auth header — **filled** (Streamable HTTP,
   `https://mcp.bidibox.rcentry.pro/mcp`, `Authorization: Bearer`).
4. Per-harness registration — generic shapes from repo conventions stand;
   TODO(user): exact Codex config file/key against official docs.
5. Smoke job — smallest sequence derived from verified schemas (create →
   exec → kill); TODO(user): owner-confirmed sanctioned example.
6. REST base URL + auth — **filled**; known-broken serverless path noted
   (Q3).
7. Troubleshooting facts — **filled from source** (connectivity, token
   abilities/team-wide rule, sandbox availability error, task TTL/statuses,
   output truncation/integrity); TODO(user): Q1/Q6/Q8 remainders.
