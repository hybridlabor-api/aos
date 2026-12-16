---
name: bidibox-render
description: >-
  Run AOS video jobs — TTS, rendering and media transforms — on Bidibox serverless GPU/CPU via MCP 2.0 (REST fallback) instead of Modal or RunPod.
category: media-eventtech
user-invocable: true
---

# Bidibox Render — Agent Guide

> **Status: partially verified (2026-12-16).** This skill runs AOS video jobs
> on Bidibox. MCP address, auth shape, tool names, limits, plans and regions
> below are verified against the live endpoints and the Bidibox product
> source; the remaining `TODO(user)` items are genuine unknowns listed in
> `docs/bidibox-api-mcp.md` §9. Do not invent those values.
> Setup steps: `references/bidibox-setup.md`. Evidence: `docs/bidibox-api-mcp.md`.

## 1. When to use

Use this skill when an AOS video job needs cloud compute instead of a local
run:

- Text-to-speech, rendering, or media transforms packaged by another skill
  (for example `pb-code-video` or `godmode-media-creation`) that should run
  on Bidibox serverless GPU/CPU rather than Modal or RunPod.
- A local run is too slow, lacks the required hardware, or the task
  explicitly asks for the Bidibox backend.

Do not use it for live show control, interactive editing sessions, or jobs
that must run offline.

## 2. Binding decision: MCP first, REST fallback

Bidibox exposes both a REST API and an MCP 2.0 server. This skill binds the
**MCP 2.0 server first**; the REST API is a fallback only. Verified
2026-12-16: MCP endpoint `https://mcp.bidibox.rcentry.pro/mcp`, Streamable
HTTP, protocol `2025-06-18`, server `@bidibox/mcp-server` 2.0.0 (live
`/health` + OAuth metadata; source `services/bidibox-mcp/src/server.mjs` in
the Bidibox product repo — full evidence in `docs/bidibox-api-mcp.md` §3).

- Use MCP for submit, status, and output collection whenever the required
  tools are present in `tools/list`.
- Fall back to REST only for a concrete, stated reason (tool missing,
  transport failure) — and say so in the report. Never switch transports
  silently, and never mix paths inside one job without flagging it.

## 3. Job lifecycle

### 3.1 Pack the job

1. Gather the job inputs under one directory: scripts/prompts, media files,
   and every parameter the job needs.
2. Write a short manifest next to the inputs: input files, parameters, and
   the expected outputs (file names and formats). Verification in step 3.4
   checks against this manifest.
3. Input transfer (verified 2026-12-16, `docs/bidibox-api-mcp.md` §4/§7):
   MCP request body ≤8 MiB; `upload_artifact` base64 ≤5 MiB into the tenant
   artifact store; `sandbox_files` write ≤5 MiB UTF-8 text directly into a
   sandbox; larger files via `prepare_large_upload` presigned R2 PUT
   (validity 60–900 s).
   TODO(user): how a stored/R2 artifact gets into a sandbox filesystem for
   >5 MiB media — no such tool found. See `docs/bidibox-api-mcp.md` Q5.
4. Runtime limits (verified, sandbox path): one `sandbox_exec` ≤300 s;
   sandbox lifetime ≤3600 s; async task state TTL 1 h (in-memory).
   TODO(user): serverless/GPU max runtime per job — not documented. See Q9.

### 3.2 Submit via Bidibox MCP 2.0

1. Connect to the Bidibox MCP server and confirm it answers `tools/list`.
   Authenticate with the credential from the environment (section 4).
2. Take tool names and argument schemas from `tools/list` only. Never guess
   a tool name or an argument name.
3. Verified tool surface (source, 2026-12-16 — `docs/bidibox-api-mcp.md` §4):
   there is **no dedicated video-submit tool**. For video work use the
   sandbox path — `sandbox_create` → `sandbox_exec` (`cmd` ≤8192 chars,
   timeout ≤300 s) → `sandbox_files` / `sandbox_kill` — or
   `manage_serverless` deploy. `manage_serverless` **invoke is broken**
   (its REST target `/v1/serverless/functions/{id}/invoke` returns 404
   live); do not plan a job around it. Transfer: `upload_artifact`,
   `download_artifact`, `prepare_large_upload`, `prepare_large_download`.
   TODO(user): confirm this list against live `tools/list` after OAuth
   login (unauthenticated `tools/list` is 401). See Q1.
4. Submit the packaged job and record the returned job identifier in the
   job manifest directory.

### 3.3 Poll and collect outputs

1. Poll the job status until it reaches a terminal state (done or failed).
   Verified status vocabulary for async MCP tasks: `queued` → `working` →
   `completed` | `failed` | `cancelled`; poll via `tasks/get` or subscribe
   to SSE `GET /mcp?taskId=<id>` (`docs/bidibox-api-mcp.md` §5).
   TODO(user): recommended polling interval — not documented anywhere. See Q8.
2. Collect every output artifact the manifest expects.
   Verified delivery: `sandbox_files` read (≤5 MiB text),
   `download_artifact` (≤5 MiB base64, SHA-256 checked), or
   `prepare_large_download` presigned GET (validity 60–900 s) for
   artifacts in the tenant store.
   TODO(user): how >5 MiB **binary** media produced inside a sandbox gets
   out — `sandbox_exec` stdout is text capped at 1 MiB. See Q6.
3. If some outputs are missing, report the job as partial (section 5) —
   never present a partial result as complete.

### 3.4 Verify artifacts locally

Before hand-off, check every collected artifact on this machine:

- `ffprobe` each media file: stream present, duration and dimensions match
  the manifest expectation.
- `file` check each non-media artifact type.
- Compare against the manifest from step 3.1: every expected output present,
  no unexpected extras silently dropped.

A job is done only when verification passes. Failed verification is reported
as a failed or partial job, with the failing check named.

## 4. Configuration (verified 2026-12-16 — see `docs/bidibox-api-mcp.md` §2/§3/§6)

Setup checklist: `references/bidibox-setup.md`.

- MCP server address: `https://mcp.bidibox.rcentry.pro/mcp`
  (Streamable HTTP; live `/health` 200 + OAuth metadata 200, unauthenticated
  `/mcp` → 401 Bearer challenge — `docs/bidibox-api-mcp.md` §2/§3).
- Authentication: OAuth 2.1 Bearer JWT issued by `https://id.rcentry.pro`
  (public PKCE client `bidibox-mcp`, callback port 8788, scopes
  `mcp:read|write|deploy|delete`; header `Authorization: Bearer <JWT>` —
  `docs/bidibox-api-mcp.md` §3.2). The credential is passed via an
  environment variable only, never committed or pasted into chat; the
  CLI-verified variable name is `BIDIBOX_API_TOKEN`.
  TODO(user): per-harness token injection (interactive OAuth flow vs.
  static env Bearer + manual refresh) — JWTs expire. See Q7.
- REST fallback base URL: `https://app.bidibox.rcentry.pro/api/v1`
  (source default in MCP config + CLI; live 401 on routed paths —
  `docs/bidibox-api-mcp.md` §6).

## 5. Failure rules

- **No silent local fallback.** If Bidibox fails, never re-run the job
  locally without saying so explicitly. A local re-run is a different job
  with different cost and quality characteristics; the user decides.
- **Partial outputs are reported, not hidden.** Missing, truncated, or
  failed artifacts are named in the report with the job identifier.
- **Transport switches are stated.** If REST was used instead of MCP, the
  report says which path ran and why.
- **No invented values.** If a needed Bidibox value is still a placeholder,
  stop and ask for the official docs value instead of guessing.

## 6. Cost and region notes

- Cost model (Terms, <https://bidibox.rcentry.pro/terms.html> §3): plans in
  USD/month — Micro $19 (1-month free trial on monthly billing; payment
  method required at trial sign-up), Pro $49, Legend $99, Legend Bundle
  $149. Sandboxes billed by usage capped at $0.19/sandbox-hour; GPU jobs
  billed by usage; serverless included within plan limits (fair use).
  TODO(user): GPU per-unit price — no rate published. See Q4.
- Regions (Terms §2 + Privacy §5): default compute in EU (Google Cloud
  Frankfurt, `europe-west3`); sandbox/GPU capacity may come from US-based
  providers (E2B, Modal Labs, RunPod subprocessors).
  TODO(user): how a region is selected — no region parameter exists in the
  MCP tool schemas. See Q10.
- Until the GPU rate is filled in, quote no GPU price to the user; report
  only the job identifier so spend can be read from the Bidibox billing
  view.

## Open inputs

The following items were verified 2026-12-16 (evidence:
`docs/bidibox-api-mcp.md`). Only the narrowed remainders are still open:

1. MCP server address — **filled**: `https://mcp.bidibox.rcentry.pro/mcp`.
2. Auth method — **filled**: OAuth 2.1 Bearer JWT (IdP
   `https://id.rcentry.pro`, client `bidibox-mcp`); CLI env var
   `BIDIBOX_API_TOKEN`. TODO(user): per-harness token injection/refresh
   (Q7 in `docs/bidibox-api-mcp.md`).
3. REST API base URL — **filled**: `https://app.bidibox.rcentry.pro/api/v1`.
4. Tool names/schemas/status vocabulary — **filled from product source**;
   TODO(user): confirm against live `tools/list` after OAuth login (Q1),
   and fix or work around the broken serverless `invoke` (404) (Q3).
5. Input transfer + max size — **filled** (≤8 MiB body, ≤5 MiB direct);
   TODO(user): artifact→sandbox ingress for >5 MiB media (Q5).
6. Output collection — **filled** (files/artifact/presigned download);
   TODO(user): >5 MiB binary extraction from sandboxes (Q6).
7. Cost model — **filled** from Terms; TODO(user): GPU unit price (Q4).
8. Regions — **default filled** (EU `europe-west3`); TODO(user): region
   selection method (Q10).
9. Runtime limits — **sandbox filled** (exec ≤300 s, lifetime ≤3600 s);
   TODO(user): serverless/GPU limits (Q9).
10. Documentation URL — **filled**: public pages under
    <https://bidibox.rcentry.pro/>; evidence collected in
    `docs/bidibox-api-mcp.md`. TODO(user): a public developer/API reference
    page does not exist yet (`/docs` redirects to login) — confirm if one
    is planned (Q12).

Setup pattern adapted from digitalsamba/agent-video-toolkit docs/modal-setup.md (MIT). Bidibox facts verified 2026-12-16 against the live endpoints, public pages and product source — see `docs/bidibox-api-mcp.md`; remaining `TODO(user)` items there (Q1–Q12) are the open questions for the user.
