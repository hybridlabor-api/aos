# Bidibox API + MCP Reference

Verified 2026-12-16. This is the evidence base for the `bidibox-render` skill
(`skills/media-eventtech/bidibox-render/`). Facts are marked by provenance:

- **Live** — probed over HTTPS on 2026-12-16 (unauthenticated GET/POST only).
- **Public page** — fetched from the public Bidibox website on 2026-12-16.
- **Source** — read in the Bidibox product repo `bdb-cbs` on 2026-12-16
  (`services/bidibox-mcp/`, `packages/bidibox-cli/`,
  `infra/bidibox/slice4/`). Source is cited repo-relative; line numbers are
  from the checkout read on this date.
- **Internal handoff** — `bdb-cbs/production_artifacts/HANDOFF-2026-11-30-bidibox-mcp2-cicd.md`
  (internal, not public documentation).

Unverified items are **not** filled in silently. They are listed as exact
questions in section 9.

## 0. Headline verdict

- **Publicly documented:** product overview, plans/prices, free trial, hosting
  regions, sandbox price cap — on the marketing/legal pages only. There is
  **no public developer/API reference page**: `/docs` redirects to the login
  page, and no `bidibox.com` / `bidibox.io` / `docs.*` site resolved on
  2026-12-16 (DNS/connect failure).
- **Verified live (unauthenticated):** the MCP host exists, answers `/health`,
  serves OAuth protected-resource metadata, and rejects unauthenticated
  `/mcp` calls with a Bearer challenge. The REST API base answers 401 on
  existing routes and 404 on `/v1/serverless/functions`.
- **Verified in source (deployed via Forgejo CI, per internal handoff):** the
  full MCP tool list with schemas, the OAuth 2.1 flow, the async task engine,
  the transfer tools, the REST route table, both accepted REST credential
  types, and the CLI environment variables.
- **Login-walled:** `tools/list` over the live endpoint (needs an OAuth token —
  not fetchable without completing the user login), the `/agents` connect
  page, and every app-UI page behind login.
- **Absent / broken:** there is **no dedicated video/TTS/render job tool**, no
  GPU-job submit endpoint in the tool list, and the MCP `manage_serverless`
  `invoke` action calls a REST route (`/v1/serverless/functions/{id}/invoke`)
  that returns **404 live** — the REST route table has no such route. A
  published GPU price rate also does not exist (only "billed by usage").

One reachability caveat: `https://id.rcentry.pro` (the identity provider) did
not connect from the research machine on 2026-12-16 (3 attempts, HTTP 000),
although the internal handoff recorded it healthy on 2026-11-30 and 2026-12-12.
IdP discovery (`/.well-known/oauth-authorization-server`) could therefore not
be re-verified live today; the MCP host's own metadata page (live, below)
names it as the authorization server.

## 1. Overview

Bidibox is Hybridlabor Global LLC's own compute platform, not a third-party
vendor: "Sites, a private workspace, AI endpoints, GPU jobs and sandboxes for
your agents … run from one console" (Public page:
<https://bidibox.rcentry.pro/>). The Terms describe the components relevant
here as "AI Endpoints … Serverless Functions and GPU Jobs: On-demand
execution of serverless code and GPU workloads" and "Sandboxes (Preview):
Isolated machines for agents" (Public page:
<https://bidibox.rcentry.pro/terms.html>). Each sandbox is "a Firecracker
microVM per sandbox, its own filesystem and network, root for the agent"
(Public page: <https://bidibox.rcentry.pro/sandboxes.html>). For AOS video
jobs the usable surfaces today are: (a) MCP sandbox tools to run commands
(e.g. `ffmpeg`) inside a tenant sandbox, (b) serverless deploy via the REST
`/v1/serverless*` routes (the MCP serverless paths are broken, §6.3), and
(c) AI endpoints for LLM inference (not media rendering). There is no
black-box "render this video" tool.

## 2. Surfaces and addresses

| Surface | Address | Provenance |
|---|---|---|
| Marketing/legal site | `https://bidibox.rcentry.pro/` (+ `/de/`, `/sandboxes.html`, `/terms.html`, `/privacy.html`) | Public page |
| Web app (console) | `https://app.bidibox.rcentry.pro/` (`/login` answers 200 live) | Live |
| MCP server | `https://mcp.bidibox.rcentry.pro/mcp` — Streamable HTTP, JSON-RPC 2.0 | Live + Source |
| MCP health | `https://mcp.bidibox.rcentry.pro/health` → `{"ok":true,"protocol":"2025-06-18","capabilities":["tools","resources","prompts","tasks","apps","transfer"]}` (HTTP 200) | Live |
| OAuth metadata | `https://mcp.bidibox.rcentry.pro/.well-known/oauth-protected-resource` → resource `https://mcp.bidibox.rcentry.pro`, authorization server `https://id.rcentry.pro`, scopes `mcp:read mcp:write mcp:deploy mcp:delete`, `bearer_methods_supported: ["header"]` (HTTP 200) | Live |
| REST API base | `https://app.bidibox.rcentry.pro/api/v1` | Source (MCP client default `bdb-cbs/services/bidibox-mcp/src/config.mjs`; CLI default `bdb-cbs/packages/bidibox-cli/src/config.mjs`) + Live (401 on routed paths) |
| Identity provider (IdP) | `https://id.rcentry.pro` | Live (named in MCP metadata) + Source |
| Tenant gatekeeper | `https://tenants.bidibox.rcentry.pro/health` (did not connect during research; recorded healthy 2026-11-30 in internal handoff) | Internal handoff |
| CLI | `bidibox` (`@bidibox/cli` 0.1.0, `bdb-cbs/packages/bidibox-cli/`) | Source |

MCP server internals (not client-facing): Node ≥20, listens on port 8787
behind a reverse proxy in production; package description "BIDIBOX MCP 2.0
Server (Streamable HTTP, OAuth 2.1 RFC 9728, Tasks, Apps, Skills, Transfer)"
(Source: `bdb-cbs/services/bidibox-mcp/package.json`,
`bdb-cbs/services/bidibox-mcp/src/config.mjs`).

## 3. MCP server

### 3.1 Transport and protocol

- Remote **Streamable HTTP**: `POST /mcp` for JSON-RPC, `GET /mcp` opens an
  SSE stream (task progress events, optional `?taskId=` filter), `OPTIONS`
  answers CORS preflight. JSON-RPC batches up to 25 messages. Request body
  cap 8 MiB (Source: `bdb-cbs/services/bidibox-mcp/src/server.mjs:12-13,1114-1285`).
- Protocol version `2025-06-18`; `initialize` returns serverInfo
  `@bidibox/mcp-server` version `2.0.0`, capabilities `tools`, `resources`,
  `prompts`, plus experimental `tasks` (list/cancel) and `ui`
  (`text/html+mcp`) (Source: `server.mjs:10,838-857`).
- Unauthenticated calls are rejected before dispatch: `GET`/`POST /mcp`
  without a token returns HTTP 401
  `{"error":"unauthorized","message":"Valid Bearer token required"}` with
  header `WWW-Authenticate: Bearer resource_metadata="https://mcp.bidibox.rcentry.pro/.well-known/oauth-protected-resource"`
  (Live, 2026-12-16).

### 3.2 Authentication (OAuth 2.1, Bearer JWT)

- Header format: `Authorization: Bearer <access token>` — and nothing else;
  `bearer_methods_supported` is `["header"]` only (Live metadata, section 2).
- The token is a JWT issued by the IdP at `https://id.rcentry.pro`. The MCP
  verifier checks: alg allowlist RS256/EdDSA, signature against the IdP JWKS
  (discovery at `/.well-known/oauth-authorization-server`), `iss`, `exp`/`nbf`,
  `aud` must equal `https://mcp.bidibox.rcentry.pro`, and a tenant claim
  (`tenant_id`/`team_id`/`org_id` — never `sub`). Fail-closed: any miss → 401
  (Source: `bdb-cbs/services/bidibox-mcp/src/oauth.mjs:156-245`).
- Scopes/abilities: `mcp:read`, `mcp:write`, `mcp:deploy`, `mcp:delete`
  (Live metadata; Source: `oauth.mjs:7-12`). Each tool declares its required
  scope(s); insufficient scope → JSON-RPC error `-32003` (Source:
  `server.mjs:891-898`).
- Interactive login flow (internal handoff, 2026-11-30): public PKCE client
  `bidibox-mcp` with redirect `http://127.0.0.1:8788/callback`;
  registration example
  `claude mcp add --transport http bidibox https://mcp.bidibox.rcentry.pro/mcp --client-id bidibox-mcp --callback-port 8788`.
  Dynamic client registration is intentionally off (no
  `registration_endpoint` in discovery). A static Bearer value in harness
  config only works until that JWT expires — there is no documented
  long-lived MCP API-key credential (Internal handoff:
  `bdb-cbs/production_artifacts/HANDOFF-2026-11-30-bidibox-mcp2-cicd.md` §7).
- Harness registration snippet shipped in the CLI (`bidibox mcp config`)
  prints `{"mcpServers": {"bidibox": {"url": "https://mcp.bidibox.rcentry.pro/mcp", "headers": {"Authorization": "Bearer ${BIDIBOX_API_TOKEN}"}}}}`
  — i.e. the product's own docs pattern is env-interpolated Bearer
  (Source: `bdb-cbs/packages/bidibox-cli/src/commands/mcp.mjs`).

### 3.3 Resources, prompts, apps, skills (beyond tools)

- Resources: 5 skill resources under `bidibox://skills/*`
  (`deploy-static-edge`, `manage-ai-endpoints`, `deploy-serverless`,
  `run-agent-sandbox`, `encrypt-tenant-data`) and 4 UI apps under
  `ui://bidibox/*` (`deploy-card`, `sandbox-control`, `ai-pool-meter`,
  `site-preview`) (Source: `bdb-cbs/services/bidibox-mcp/src/skills/catalog.mjs`,
  `bdb-cbs/services/bidibox-mcp/src/apps/widgets.mjs`).
- Prompts expose the same 5 skills as prompt names `bidibox-skill-<slug>`
  (Source: `catalog.mjs` listSkillPrompts).

## 4. MCP tool list (verified in source; live `tools/list` needs OAuth)

16 tools. Required scope in brackets. All schemas are `additionalProperties: false`.

Platform tools (Source: `bdb-cbs/services/bidibox-mcp/src/server.mjs:31-512`):

| Tool | Scope | Purpose (key args) |
|---|---|---|
| `list_projects` | read/write | List tenant projects (`status?`, `limit` 1–100) → `GET /projects` |
| `deploy_app` | deploy | Trigger deployment (`projectId`, `environment` preview/staging/production, `ref?`) → `POST /projects/{id}/deployments` |
| `manage_sites` | deploy/write/delete by action | Sites deploy/rollback/update/delete (`project`, `deploy_id?`, `custom_domain?`, `config?`) |
| `manage_ai_endpoints` | read/write/delete | AI inference endpoints list/create/update/delete (`endpointId?`, `name?`, `model?`, `settings?`) |
| `get_ai_usage` | read/write | Usage metrics (`period` 24h/7d/30d) → `GET /ai/usage` |
| `manage_serverless` | read/write/deploy/delete | Serverless list/deploy/invoke/delete (`functionId?`, `name?`, `runtime?`, `payload?`) — **invoke broken, see §6.3** |
| `manage_sandboxes` | read/write/delete | Firecracker/Incus sandboxes list/create/start/stop/delete (`slug?`, `size` small/medium/large, `template?`) |

Sandbox tools, E2B-backed (Source: `server.mjs:514-696`; requires server-side
`E2B_API_KEY`, else error `sandbox_unavailable`):

| Tool | Scope | Purpose + hard limits |
|---|---|---|
| `sandbox_create` | write | Create isolated E2B sandbox (`template` default `base`, `timeout_sec` ≤3600, default 300) |
| `sandbox_exec` | write | Run shell command (`sandbox_id`, `cmd` ≤8192 chars, `cwd?`, `timeout_sec` ≤300 default 60); stdout/stderr each truncated at 1 MiB |
| `sandbox_files` | read/write | Read/write one UTF-8 **text** file (`action` read/write, `path`, `content?`); >5 MiB rejected |
| `sandbox_kill` | delete | Kill sandbox |
| `sandbox_list` | read | List own sandboxes |

Transfer tools (Source: `bdb-cbs/services/bidibox-mcp/src/transfer/files.mjs:3-7,348-538`):

| Tool | Scope | Purpose + limits |
|---|---|---|
| `upload_artifact` | write | Base64 upload ≤5 MiB, tenant-scoped, encrypted by default (`encrypt` default true, AES-256-GCM envelope) |
| `download_artifact` | read | Base64 download ≤5 MiB, auto-decrypts, SHA-256 integrity checked |
| `prepare_large_upload` | write | SigV4 presigned R2 **PUT** URL for >5 MiB; validity clamped 60–900 s (default 300) |
| `prepare_large_download` | read | SigV4 presigned R2 **GET** URL for >5 MiB; validity clamped 60–900 s |

Caveats from source: the deployed server constructs the transfer module with
no explicit store (`createTransferModule()` in `src/index.mjs`), so the
default store is **in-memory** (artifacts do not survive a restart/deploy)
unless production env supplies R2 — unconfirmed. Presigned tools fail with
`R2_NOT_CONFIGURED` when R2 credentials are absent
(Source: `files.mjs:52,206-228,539-541,700`).

## 5. Async tasks (the job lifecycle primitive)

Any `tools/call` can be made async (`params.async`, `arguments.async`, or
`_meta.async` = true). The server returns `{taskId, status: "queued", tool}`
immediately and runs the tool in its in-process task engine
(Source: `server.mjs:883-925`).

- Status vocabulary: `queued → working → completed | failed | cancelled`
  (terminal: completed/failed/cancelled). Cancel aborts the running handler
  via AbortSignal; completed/failed tasks are untouched by cancel
  (Source: `bdb-cbs/services/bidibox-mcp/src/tasks/engine.mjs:3,256-375`).
- Poll with `tasks/get` / `tasks/list` or subscribe via SSE
  `GET /mcp?taskId=<id>` (events `connected`, `task`, 25 s keepalive)
  (Source: `server.mjs:1025-1057,1114-1162`).
- Engine retention: terminal tasks expire after 1 h (TTL 3,600,000 ms);
  max 100 tasks per tenant; state is in-memory (lost on restart)
  (Source: `engine.mjs:135`).
- **Not documented anywhere found:** a recommended polling interval.

## 6. REST API

Base URL: `https://app.bidibox.rcentry.pro/api/v1` (Source defaults above +
Live 401s). JSON in/out.

### 6.1 Authentication — two credential types accepted

1. **IdP JWT** (same `https://id.rcentry.pro` RS256/EdDSA JWTs as MCP; audience
   check `https://mcp.bidibox.rcentry.pro`). Tenant comes from the
   `X-Tenant-Id` header when the token's user belongs to multiple teams
   (ambiguous → 403 `tenant_forbidden`); only team owners/admins may use a
   JWT. Scopes map `mcp:read→read`, `mcp:write→write`, `mcp:deploy→deploy`,
   `mcp:delete→delete` (Source:
   `bdb-cbs/infra/bidibox/slice4/app/Http/Middleware/AuthenticateIdJwt.php`).
2. **Sanctum personal access token** (Bearer), minted in the app UI; must be
   **team-wide** and carry the per-route ability, else 403
   (`team_wide_token_required` / `insufficient_token_ability`) (Source:
   `bdb-cbs/infra/bidibox/slice4/app/Http/Middleware/EnsureBidiboxApiAbility.php`,
   route comments in `bdb-cbs/infra/bidibox/slice4/routes/bidibox-api.php:14-15`).
3. Browser-session cookie auth also works for the same routes (web UI).
   Unauthenticated → HTTP 401 `{"message":"Unauthenticated."}` (Live).

Official client env vars (Source:
`bdb-cbs/packages/bidibox-cli/src/cli.mjs:40-41`): `BIDIBOX_API_TOKEN`
(Bearer token, overrides config file), `BIDIBOX_API_URL` (default above).
The CLI stores credentials via `bidibox login --token <tok>` in a `0600`
config file.

### 6.2 Routes (Bidibox-owned `/api/v1/*`, abilities in brackets)

Source: `bdb-cbs/infra/bidibox/slice4/routes/bidibox-api.php` (whole file).
Live unauthenticated probes on 2026-12-16 returned 401 for each of these
(existing route behind auth) — corroboration only.

| Method + path | Ability | Notes |
|---|---|---|
| `POST /v1/sites/deploy`, `POST /v1/sites/rollback` | deploy | SitesDeployController |
| `PATCH /v1/sites/{project}`, `DELETE /v1/sites/{project}` | write / delete | SitesDeployController |
| `ANY /v1/ai/{path}` (catch-all) | write | AiProxyController proxy to AI gateway |
| `GET /v1/ai-usage` | read | AiProxyController::usage |
| `GET|POST /v1/endpoints`, `PATCH|DELETE /v1/endpoints/{slug}` | read/write/delete | EndpointsController (AI endpoints CRUD) |
| `GET|POST /v1/serverless`, `PATCH|DELETE /v1/serverless/{slug}` | read/write/delete | ServerlessController; create requires `name`, `image`, `min_scale`, `max_scale` (Source: `bdb-cbs/infra/bidibox/slice4/app/Http/Controllers/Api/ServerlessController.php` store validation) |
| `GET|POST /v1/sandboxes`, `POST /v1/sandboxes/{slug}/start|stop`, `DELETE /v1/sandboxes/{slug}` | read/write/deploy/delete | SandboxesController |

Also under `/api/v1`: core platform routes inherited from the underlying
Coolify-derived app, e.g. `/projects` (Live 401; confirmed as a core route in
`bidibox-api.php:17-19` comment) and `POST /projects/{id}/deployments` used by
MCP `deploy_app`. The full core route list is upstream app surface, not
re-documented here.

### 6.3 Known MCP↔REST mismatches (verified)

- MCP `manage_serverless` calls `/serverless/functions` (+ `/{id}/invoke`),
  `/ai/endpoints`, `/ai/usage`. Live probes 2026-12-16:
  `/api/v1/serverless/functions` → **404** (no such route); `/api/v1/serverless`
  → 401. **Therefore serverless `invoke` (and MCP serverless list/deploy/
  delete against `/functions`) cannot work against the deployed REST API as
  of this date.** The REST-owned paths are `/v1/serverless*` (no invoke at
  all) and `/v1/endpoints*` + `/v1/ai-usage`; `/v1/ai/{path}` catch-all makes
  `/v1/ai/endpoints` and `/v1/ai/usage` answer 401 unauthenticated but their
  authenticated semantics are whatever the AI gateway proxy does — not
  verified end-to-end. Treat MCP serverless/AI-endpoint actions as
  **unverified against the live app** until a token-authenticated smoke test
  proves otherwise.
- Serverless execution model (route comment only): "Knative (K3s in Incus
  QEMU) + RunPod/Modal GPU offload" (Source:
  `bdb-cbs/infra/bidibox/slice4/routes/bidibox.php:11`). No invoke route, GPU
  job endpoint, or job-status vocabulary for serverless/GPU was found in the
  REST routes or MCP tools.

### 6.4 Rate limits

None found: no rate-limit middleware/config in the MCP server, the REST
route file, or the public pages (only `rate limits` mentioned as a field in
an internal skill text, `catalog.mjs:83`). Whether the AI gateway proxy or
the IdP throttles is not documented in the sources read.

## 7. Job lifecycle for video work (mapped to what exists)

There is no purpose-built video job API. The verified building blocks map to
an AOS video job as follows:

1. **Pack inputs.** Small text inputs/scripts: `sandbox_files` write
   (≤5 MiB UTF-8) directly into the sandbox, or `upload_artifact`
   (≤5 MiB base64) into the tenant artifact store. Larger media:
   `prepare_large_upload` presigned R2 PUT (60–900 s validity) — but **no
   tool was found that moves a stored artifact/R2 object into a sandbox
   filesystem**; see question Q5.
2. **Submit.** Sandbox path: `sandbox_create` → `sandbox_exec`. Async
   wrapper: call any tool with `async: true` to get a `taskId` (§5).
   Serverless path: `manage_serverless` deploy is unverified (§6.3) and
   `invoke` is broken (404), so no verified "submit job to a function"
   path exists today.
3. **Poll.** `tasks/get` until `completed|failed|cancelled`, or SSE
   `GET /mcp?taskId=…`. No documented interval; task state TTL is 1 h and
   in-memory. Sandbox lifetime ≤3600 s; a single exec ≤300 s — long renders
   must be chunked or run as background processes inside the sandbox with
   polling execs (design choice, not documented guidance).
4. **Collect outputs.** `sandbox_files` read (text ≤5 MiB),
   `download_artifact` (≤5 MiB base64, SHA-256 verified), or
   `prepare_large_download` presigned GET (≤900 s) for >5 MiB artifacts
   **in the artifact store**. Binary media produced inside a sandbox cannot
   come back through `sandbox_exec` stdout (1 MiB text cap) — it must be
   written to a file ≤5 MiB text or moved to the store by a mechanism that
   is currently undocumented (Q5/Q6).
5. **Verify locally** (AOS side, unchanged): `ffprobe`/`file` against the
   job manifest, as the skill already prescribes.

## 8. Costs and regions (public pages)

- Plans (USD, monthly): Micro $19, Pro $49, Legend $99 (5 seats), Legend
  Bundle $149 (Legend + BOYS). Micro includes a **1-month free trial** on
  monthly billing; a payment method is required at trial sign-up. Pro/Legend
  have no trial (Public page: <https://bidibox.rcentry.pro/terms.html> §3;
  same figures in page metadata at <https://bidibox.rcentry.pro/>).
- Usage charges: sandboxes billed by usage, **capped at $0.19 per
  sandbox-hour** (Preview); "GPU jobs are also billed by usage" (no unit rate
  published); AI pool overage billed at published rates; serverless included
  within plan limits under fair use (Public page: terms.html §3; cap repeated
  at <https://bidibox.rcentry.pro/sandboxes.html>).
- Regions: compute runs in the EU by default (Google Cloud Frankfurt,
  `europe-west3`); static sites via Cloudflare R2/edge; AI gateway on Oracle
  Cloud Frankfurt; identity/SSO on Google Cloud USA; sandbox/GPU capacity
  may come from US-based providers (subprocessors E2B, Modal Labs, RunPod)
  (Public pages: terms.html §2/§5-hosting note,
  <https://bidibox.rcentry.pro/privacy.html> §5). **How a user selects a
  region (tool arg, console setting, plan-gated?) is not documented** in any
  source read — no region parameter exists in the MCP tool schemas above.

## 9. Not publicly documented — questions for the user

Every item below was searched for in the MCP source, CLI source, slice4
routes/controllers/middleware, internal handoffs, and the public pages listed
in §10, and not found (or found only as noted). Phrased as exact questions:

**User answers (2026-12-16, Tim):** Q2 — unknown ("keine Ahnung"); IdP
health to be re-checked. Q3/Q4 — the GPU-job surface at the end is Modal /
Fluence.AI / RunPod, all behind the respawn API acting as router inside
Bidibox; Bidibox itself is scheduled to be finished being built over the
weekend of 2026-12-19/20. Until that build completes, the live 404 on the
serverless invoke path and the absent GPU endpoint stand as documented
below. Q6 was explained to the user in plain terms on 2026-12-16 (how large
binary output gets out of a sandbox); the answer is still open and tied to
Q5's transfer-store question.

- **Q1 (live tool confirmation):** After OAuth login, does live `tools/list`
  on `https://mcp.bidibox.rcentry.pro/mcp` return exactly the 16 tools in §4
  (and `serverInfo` `@bidibox/mcp-server` 2.0.0)? — cannot be fetched
  unauthenticated; source-verified only as of 2026-12-16.
- **Q2 (IdP health):** `https://id.rcentry.pro` did not connect on
  2026-12-16 from this machine (HTTP 000 ×3, incl.
  `/.well-known/openid-configuration`). Is the IdP up, and is
  `/.well-known/oauth-authorization-server` serving JSON with `jwks_uri`
  (required by the verifier in `oauth.mjs:176-184`) right now?
  — User (2026-12-16): unknown; re-check after the weekend build.
- **Q3 (serverless invoke):** MCP `manage_serverless` invoke/list/deploy/
  delete target `/v1/serverless/functions*`, which returns 404 live, while
  REST owns `/v1/serverless*` with no invoke route. Is fixing the MCP paths
  (or adding invoke) planned? Until then, is serverless usable at all from
  an agent?
- **Q4 (GPU jobs):** Terms say GPU jobs are billed by usage and subprocessors
  include Modal/RunPod, but no GPU submit/status endpoint or MCP tool was
  found. What is the actual GPU-job surface — endpoint, tool, price per
  unit, runtime limits?
  — User (2026-12-16): backends are Modal / Fluence.AI / RunPod behind the
  respawn API router inside Bidibox; Bidibox build completion targeted for
  the weekend of 2026-12-19/20. Concrete endpoint/tool names still to be
  confirmed against that finished build (this also covers Q3's fix).
- **Q5 (artifact → sandbox):** `upload_artifact` stores in the MCP transfer
  store, `sandbox_files` writes sandbox FS directly. Is there a supported
  way to get a >5 MiB stored/R2 artifact into a sandbox (tool, shared
  bucket, in-sandbox download from presigned URL)? Does the deployed
  transfer store use R2 or the in-memory default, and is
  `BIDIBOX_MASTER_KEK` set in production (encryption on/off)?
- **Q6 (binary outputs >5 MiB):** How does binary media produced inside a
  sandbox reach the client today (presigned upload from inside the sandbox?
  size ceilings)? `sandbox_exec` stdout is text ≤1 MiB.
  (Plain terms: the render finishes inside the cloud VM as a binary file,
  e.g. a 50 MB MP4. The exec tool only returns text (≤1 MiB), so the video
  cannot come back that way — which transfer path (download-HTTP tools,
  presigned URLs, R2 store) is the supported way out, and what are its size
  ceilings? Answer still open; tied to Q5.)
- **Q7 (token lifecycle):** For MCP harnesses (Claude Code/Codex/OpenCode/
  agy): is interactive OAuth per harness the supported path, or is a
  static `BIDIBOX_API_TOKEN` Bearer expected to be refreshed manually?
  Where are Sanctum REST tokens created/rotated in the UI (`/agents` page?
  API keys page?) — not verified behind login.
- **Q8 (polling):** Any recommended `tasks/get` polling interval or webhook
  alternative? None documented; SSE exists (§5).
- **Q9 (limits):** Serverless/GPU max runtime, max input size, and request
  rate limits (AI proxy/IdP throttling?) — none documented in sources read.
  Sandbox limits are in §4.
- **Q10 (regions):** How is a region selected for sandboxes/serverless/GPU
  jobs (if at all)? Default is EU `europe-west3` (§8); no region arg exists
  in the MCP schemas read.
- **Q11 (signup path):** `https://bidibox.rcentry.pro/new` 302-redirects to
  `/login` (Live). Registration itself runs through the IdP
  (`id.rcentry.pro`, per internal handoff/memB) — confirm the canonical
  public signup URL to put in the skill once the IdP answers again (Q2).
- **Q12 (public developer docs):** Is a public API/MCP reference page
  planned anywhere (the `/docs` path currently redirects to login)? If
  yes, its URL should replace source citations in the skill.

## 10. Sources (all fetched/read 2026-12-16 unless dated otherwise)

Live/public URLs fetched:

1. <https://bidibox.rcentry.pro/> — hero, pricing meta (Micro first month free, then $19; Pro $49; Legend $99; Bundle $149), canonical host.
2. <https://bidibox.rcentry.pro/sandboxes.html> — Firecracker microVM, $0.19/sandbox-hour cap.
3. <https://bidibox.rcentry.pro/terms.html> — components, plans, trial + payment method, usage billing, regions/subprocessors (§2, §3, §5).
4. <https://bidibox.rcentry.pro/privacy.html> — subprocessors incl. E2B/Modal/RunPod for sandboxes/GPU (§5), token hashing, TLS (§8).
5. <https://bidibox.rcentry.pro/app.js> — landing content source (pricing strings; no API reference).
6. <https://mcp.bidibox.rcentry.pro/health> — 200, protocol/capabilities (quoted §2).
7. <https://mcp.bidibox.rcentry.pro/.well-known/oauth-protected-resource> and `.../mcp` — identical metadata (quoted §2).
8. `GET`/`POST https://mcp.bidibox.rcentry.pro/mcp` unauthenticated — 401 + `WWW-Authenticate` (quoted §3.1); `GET /` → 404 `not_found`.
9. <https://app.bidibox.rcentry.pro/login> (200), `/api/v1/projects|serverless|endpoints|ai/endpoints|ai/usage|ai-usage|sandboxes|sites` (401 each), `/api/v1/serverless/functions` (404), `/register` (302), unauthenticated body `{"message":"Unauthenticated."}`.
10. <https://bidibox.rcentry.pro/new> → 302 → `/login` (final 200 at `https://bidibox.rcentry.pro/login`); <https://bidibox.rcentry.pro/docs> → same redirect.
11. Failed connects (recorded as evidence of absence/unreachability, not as sources): `https://bidibox.com`, `https://bidibox.io`, `https://docs.bidibox.com`, `https://id.rcentry.pro/health` + `/.well-known/openid-configuration` + `/.well-known/oauth-authorization-server` (HTTP 000), `https://tenants.bidibox.rcentry.pro/health` (HTTP 000).

memB (searched 2026-12-16: "bidibox", "bidibox api", "bidibox mcp"): yields
product-internal notes only — live hostnames (`bidibox.rcentry.pro`,
`app.bidibox.rcentry.pro`), plan prices ($19/$49/$99/$149), "gatekeeper
tenant API", IdP login via `id.rcentry.pro` (OIDC clients `bidibox-app`,
`cardion-app`), GPU/Serverless as a Micro-paywall feature. No stored MCP
endpoint, tool name, or auth header facts beyond what the live probes and
source above verify.

Repo source read (bdb-cbs checkout, 2026-12-16):
`services/bidibox-mcp/package.json`, `src/config.mjs`, `src/index.mjs`,
`src/server.mjs` (all 1315 lines), `src/oauth.mjs`, `src/api-client.mjs`,
`src/transfer/files.mjs` (tool defs + store/R2 guards), `src/tasks/engine.mjs`,
`src/skills/catalog.mjs`, `src/apps/widgets.mjs`, `src/e2b.mjs`;
`packages/bidibox-cli/src/cli.mjs`, `src/client.mjs`, `src/config.mjs`,
`src/commands/mcp.mjs`;
`infra/bidibox/slice4/routes/bidibox-api.php`,
`app/Http/Middleware/AuthenticateIdJwt.php`,
`app/Http/Middleware/EnsureBidiboxApiAbility.php`,
`app/Http/Controllers/Api/ServerlessController.php` (store validation), and
the route comment in `routes/bidibox.php:11`;
`production_artifacts/HANDOFF-2026-11-30-bidibox-mcp2-cicd.md` (live-state
table, OAuth client flow §7).
