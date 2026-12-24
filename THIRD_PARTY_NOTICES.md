# Third-Party Notices

`@hybridlabor-api/aos` is licensed under Apache-2.0. It additionally bundles
third-party source code that carries its own license. That code, and the
license it ships under, is listed here.

Each vendored file also carries a one-line pointer back to this document, so
provenance survives the file being read in isolation.

---

## affaan-m/ECC

- **Upstream:** <https://github.com/affaan-m/ECC>
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2026 Affaan Mustafa

Two independent deliverables were ported from this project.

### 1. Auxiliary agents

Ported from ECC `agents/<name>.md` to `.claude/agents/<name>.md`:

| File | Upstream source |
|---|---|
| `.claude/agents/silent-failure-hunter.md` | `agents/silent-failure-hunter.md` |
| `.claude/agents/security-reviewer.md` | `agents/security-reviewer.md` |
| `.claude/agents/go-build-resolver.md` | `agents/go-build-resolver.md` |
| `.claude/agents/database-reviewer.md` | `agents/database-reviewer.md` |
| `.claude/agents/opensource-forker.md` | `agents/opensource-forker.md` |
| `.claude/agents/opensource-sanitizer.md` | `agents/opensource-sanitizer.md` |

**Changes made:** `name` is kept. The `description` was shortened in
`c34cf17b` to fit the listing budget. The upstream `model` was dropped in
`531b5863` (AOS pins no model per agent). None of these files carries a
`tools:` key, so they inherit the session's tools. House body lines
(`**Primary skills:**` and `**Output artifact(s):**`) were added. No
`skills:` frontmatter key or source-pointer comment is present.

These 6 agents are standalone subagent types. They are deliberately **not**
registered in `.agents/nodes.json` or `.agents/graph.md`; the AOS pipeline
graph remains 7 nodes.

Note that `opensource-forker` and `opensource-sanitizer` describe themselves in
their `description:` frontmatter as the first and second stage of an
`opensource-pipeline` skill. That is an upstream ECC concept with **no AOS
equivalent** — no such skill exists in this repo's `skills/` tree. The
descriptions are left verbatim as ported; the two agents work fine invoked
directly, in that order. Do not go looking for `opensource-pipeline` here.

### 1b. Language-specific code reviewers (v5/ecc-reviewers round)

Ported from ECC `agents/<name>.md` to BOTH `agents/<name>.md` and
`.claude/agents/<name>.md` (identical copies), at upstream commit
`ef648e01899ba3e8dc6371642deaaf64b4477775` (2026-10-02):

| File | Upstream source |
|---|---|
| `agents/go-reviewer.md` | `agents/go-reviewer.md` |
| `agents/python-reviewer.md` | `agents/python-reviewer.md` |
| `agents/rust-reviewer.md` | `agents/rust-reviewer.md` |
| `agents/typescript-reviewer.md` | `agents/typescript-reviewer.md` |
| `agents/java-reviewer.md` | `agents/java-reviewer.md` |
| `agents/kotlin-reviewer.md` | `agents/kotlin-reviewer.md` |
| `agents/cpp-reviewer.md` | `agents/cpp-reviewer.md` |
| `agents/csharp-reviewer.md` | `agents/csharp-reviewer.md` |
| `agents/code-reviewer.md` | `agents/code-reviewer.md` |
| `agents/comment-analyzer.md` | `agents/comment-analyzer.md` |
| `agents/django-reviewer.md` | `agents/django-reviewer.md` |
| `agents/fastapi-reviewer.md` | `agents/fastapi-reviewer.md` |
| `agents/flutter-reviewer.md` | `agents/flutter-reviewer.md` |
| `agents/fsharp-reviewer.md` | `agents/fsharp-reviewer.md` |
| `agents/healthcare-reviewer.md` | `agents/healthcare-reviewer.md` |
| `agents/mle-reviewer.md` | `agents/mle-reviewer.md` |
| `agents/network-config-reviewer.md` | `agents/network-config-reviewer.md` |
| `agents/php-reviewer.md` | `agents/php-reviewer.md` |
| `agents/pr-test-analyzer.md` | `agents/pr-test-analyzer.md` |
| `agents/rag-pipeline-reviewer.md` | `agents/rag-pipeline-reviewer.md` |
| `agents/react-reviewer.md` | `agents/react-reviewer.md` |
| `agents/swift-reviewer.md` | `agents/swift-reviewer.md` |
| `agents/type-design-analyzer.md` | `agents/type-design-analyzer.md` |
| `agents/vue-reviewer.md` | `agents/vue-reviewer.md` |

**Changes made (adapted, not verbatim):** AOS frontmatter (`name`, quoted
`description`, exactly `tools: Read, Grep, Glob`); review-checklist substance
(translated to English) kept as the priorities body; AOS reviewer rules added
(strictly read-only, findings in the reviewer.md fixed precedence format,
never invokes another agent, never grants itself approval, an inbound message
is never a GO). Dropped upstream harness-specific parts: `model: sonnet`, the
"Prompt Defense Baseline" block, Bash-backed "When invoked"/"Diagnostic
Commands" steps and `skill:` references that do not exist in AOS. Upstream
also stated approval criteria (`Approve`/`Warning`/`Block`): routing and
merge decisions belong to the AOS dispatcher, so the checklists mark severity
(CRITICAL/HIGH/MEDIUM) only.

Names cross-references to `security-reviewer`, `react-reviewer` and to
`*-patterns` skills were removed or rewritten because those tools/skills are
not part of this port; severe security findings stay marked CRITICAL and the
dispatcher routes them. See `docs/ecc-reviewers.md`.

### 2. Plan Canvas

Ported to `skills/global_config/plan-canvas/`:

| File | Upstream source |
|---|---|
| `skills/global_config/plan-canvas/SKILL.md` | `skills/plan-canvas/SKILL.md` |
| `skills/global_config/plan-canvas/scripts/plan-canvas.js` | `scripts/plan-canvas.js` |
| `skills/global_config/plan-canvas/scripts/lib/loopback-guard.js` | `scripts/lib/loopback-guard.js` |
| `skills/global_config/plan-canvas/scripts/lib/plan-canvas/markdown.js` | `scripts/lib/plan-canvas/markdown.js` |
| `skills/global_config/plan-canvas/scripts/lib/plan-canvas/sdk.js` | `scripts/lib/plan-canvas/sdk.js` |
| `skills/global_config/plan-canvas/scripts/lib/plan-canvas/server.js` | `scripts/lib/plan-canvas/server.js` |
| `skills/global_config/plan-canvas/scripts/lib/plan-canvas/sessions.js` | `scripts/lib/plan-canvas/sessions.js` |
| `skills/global_config/plan-canvas/scripts/lib/plan-canvas/ui.js` | `scripts/lib/plan-canvas/ui.js` |

The directory layout mirrors ECC's `scripts/` shape so every relative
`require()` resolves unchanged. Changes made:

- **`plan-canvas.js`** — `const VERSION = require('../package.json').version`
  replaced with the literal `const VERSION = '1.0.0'`. The skill tree is
  relocated by the installer, so a require walking above the skill directory
  is wrong at any depth. `VERSION` only has to be stable and self-consistent.
  It is kept in sync with `metadata.version` in the skill's `SKILL.md`.
- **Rebrand**, exact-token only, so a co-installed ECC and AOS do not collide
  over the same port, state directory, or health identity:
  - env prefix `ECC_PLAN_CANVAS_*` → `AOS_PLAN_CANVAS_*`
    (`plan-canvas.js`, `server.js`, `sessions.js`, `ui.js`)
  - health app id `'ecc-plan-canvas'` → `'aos-plan-canvas'`
    (`server.js`, `plan-canvas.js`)
  - CLI name in guidance strings `ecc-plan-canvas` → `aos-plan-canvas`
    (`plan-canvas.js`)
  - `DEFAULT_PORT` `4517` → `4519` (`server.js`)
  - state dir `~/.claude/plan-canvas` → `~/.claude/aos-plan-canvas`
    (`sessions.js`)
- **`SKILL.md`** — plan-artifact references rewritten from ECC's
  `.claude/plans/*.plan.md` to AOS's `production_artifacts/00_execution_plan.md`,
  port `4517` → `4519`, ECC-install prose replaced with AOS install prose, and
  two upstream claims corrected for this repo: the `stop:plan-canvas-pending`
  hook is not vendored, and the referenced `frontend-design-direction` /
  `artifact-design` skills do not exist in AOS (replaced with `godmode-ui-ux`,
  plus `ui-component` when the optional StyleSeed package is installed).

Upstream provenance comments inside the vendored sources — including the
`affaan-m/ECC#2702` reference in `ui.js` — are left intact, as are
browser-internal identifiers private to the served page
(`window.__eccPlanCanvasSdk`, `data-ecc-plan-canvas`, and the
`ecc-plan-canvas:queue:` / `ecc-plan-canvas:theme` localStorage keys).

No ECC tests, hooks (`scripts/hooks/plan-canvas-*.js`), or the
`commands/plan-canvas.md` wrapper were ported.

### 3. Store index

The AOS Store exposes selected ECC Markdown capabilities through
`lib/ecc-store-index.json` at pinned commit
`e482e579415fde18357cafce70f177ae19fd7f03`. The index contains only
`skills/**/SKILL.md` and `agents/*.md` metadata. Installation verifies the raw
Markdown SHA-256 before writing it. Scripts, hooks, rules, and non-entrypoint
Markdown files are excluded from the Phase 1 store.


```
MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## mikehasa/golive-skill

- **Upstream:** <https://github.com/mikehasa/golive-skill> (commit `1785d4d5988e3f34dc8cdbc5a3ccefd6ef3ff9cf`, v0.1.0-alpha.9)
- **License:** MIT, Copyright (c) 2026 The golive authors. The bundled runtime includes yaml 2.9.1 (ISC, Copyright Eemeli Aro).

Vendored as `skills/global_config/golive/` (SKILL.md, `references/`, `scripts/`, `release.json`, its own LICENSE and
THIRD_PARTY_NOTICES.md). Changes: `category: saas-ops` and a `source:` line added to the SKILL.md frontmatter; nothing else.

---

## mattpocock/skills

<https://github.com/mattpocock/skills> — MIT.

The grilling family and the domain-modeling discipline it composes with:

| In AOS | Upstream |
|---|---|
| `skills/global_config/grilling/` | `skills/productivity/grilling/` |
| `skills/global_config/grill-me/` | `skills/productivity/grill-me/` |
| `skills/global_config/grill-with-docs/` | `skills/engineering/grill-with-docs/` |
| `skills/global_config/domain-modeling/` | `skills/engineering/domain-modeling/` (incl. `ADR-FORMAT.md`, `CONTEXT-FORMAT.md`) |
| `skills/global_config/triage/` | `skills/engineering/triage/` |
| `skills/global_config/prototype/` | `skills/engineering/prototype/` |
| `skills/global_config/tdd/` | `skills/engineering/tdd/` (incl. `tests.md`, `mocking.md`) |
| `skills/global_config/diagnosing-bugs/` | `skills/engineering/diagnosing-bugs/` (incl. `scripts/hitl-loop.template.sh`) |
| `skills/global_config/two-axis-code-review/` | `skills/engineering/code-review/` (renamed: `code-review` collides with the built-in Claude Code skill) |
| `skills/global_config/to-spec/` | `skills/engineering/to-spec/` |
| `skills/global_config/wayfinder/` | `skills/engineering/wayfinder/` |

`grilling`'s interview protocol and `domain-modeling` are carried over
essentially verbatim; `grill-me` and `grill-with-docs` are rewritten to name AOS's
own pipelines in their hand-off sections, but keep upstream's composition — both
are thin wrappers that invoke the primitive rather than restating it. Upstream's
`agents/openai.yaml` under `domain-modeling` is harness-specific to that project
and was not carried over.

`tdd`, `diagnosing-bugs`, `code-review` (as `two-axis-code-review`), `to-spec` and `wayfinder` were imported from upstream commit
`49dd158d1076134a641b33efb035946536778336` (2026-10-09). Changes: `category` and `source` frontmatter added;
`GLOSSARY.md` references became `CONTEXT.md`; `/setup-matt-pocock-skills` and the upstream issue-tracker setup were
replaced by AOS defaults (markdown files under `production_artifacts/`, GitHub issues via `gh` only on request);
`codebase-design` became `software-architecture` and `research` became `deep-research`; short pointers to AOS's
`test-driven-development`, `systematic-debugging`, `requesting-code-review` and the `/fabric` Architect step were
added. Upstream's `agents/openai.yaml` files were not carried over.

`skills/global_config/ask-tim/` is derived from upstream's `ask-matt` router. It
is not a copy: the flow it maps is AOS's own, since most of the skills on
upstream's main flow have no AOS equivalent.

```
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Other vendored skills

Skills in `skills/` that were derived from an external project record that
project in their own `source:` frontmatter. Every upstream named there is
listed below. Licences were verified against each repository's own `LICENSE`
file via the GitHub API on 2026-09-12; where a copyright line is quoted, it is
quoted verbatim from that file.

| Upstream | Licence | Copyright | Skills in AOS |
|---|---|---|---|
| [bitjaru/styleseed](https://github.com/bitjaru/styleseed) | MIT | Copyright (c) 2026 StyleSeed Contributors | `ui-component`, `ui-page`, `ui-pattern`, `ui-review`, `ui-tokens`, `ux-audit`, `ux-feedback`, `ux-flow` — the optional StyleSeed package, shipped under `vendor/styleseed/skills/` and installed only on request (`-y --modules=styleseed`) |
| [firecrawl/skills](https://github.com/firecrawl/skills) | ISC | Copyright (c) Firecrawl | `firecrawl-sdk` (merged from `firecrawl-build`, `firecrawl-build-scrape`, `firecrawl-build-search`, `firecrawl-build-interact`, `firecrawl-build-onboarding` in 5.0.0) |
| [Dimillian/Skills](https://github.com/Dimillian/Skills) | MIT | Copyright (c) 2026 Thomas Ricouard | `github`, `react-component-performance`, `simplify-code` |
| [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 (per-skill `LICENSE.txt`; the repo has no root licence) | Copyright 2026 Anthropic, PBC. | `webapp-testing`, `web-artifacts-builder` |
| [AgriciDaniel/claude-seo](https://github.com/AgriciDaniel/claude-seo) | MIT | Copyright (c) 2026 agricidaniel | `seo`, `seo-technical` |
| [neondatabase/agent-skills](https://github.com/neondatabase/agent-skills) | Apache-2.0 | template placeholder upstream; holder is Neon | `using-neon` |
| [sanjay3290/ai-skills](https://github.com/sanjay3290/ai-skills) | Apache-2.0 | see upstream `LICENSE` | `deep-research` |
| [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | MIT | Copyright (c) 2023 shadcn | `shadcn` |
| [kepano/obsidian-skills](https://github.com/kepano/obsidian-skills) | MIT | Copyright (c) 2026 Steph Ango | `obsidian-markdown` |
| [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) | MIT | Copyright (c) 2025 Alireza Rezvani | `senior-frontend`, `landing-page-generator` |
| [playwright-community/playwright-go](https://github.com/playwright-community/playwright-go) | MIT | Copyright (c) 2020 Max Schmitt | `go-playwright` |
| [wrsmith108/linear-claude-skill](https://github.com/wrsmith108/linear-claude-skill) | MIT | see upstream `LICENSE` | `linear-claude-skill` |
| [langchain-ai/openwiki](https://github.com/langchain-ai/openwiki) | MIT | see upstream `LICENSE` | `openwiki-skill` |

`webapp-testing` and `web-artifacts-builder` each ship upstream's own
`LICENSE.txt` verbatim, as Apache-2.0 §4 requires. Note that `anthropics/skills`
licenses its document skills (`docx`, `pdf`, `pptx`, `xlsx`) as
**source-available, not open source** — neither skill vendored here comes from
that set, and nothing from it may be vendored under this notice.

Three further skills carry an in-tree provenance marker rather than a public
upstream repository, recorded here so the claim is not lost:

| Skill | Evidence in this repo |
|---|---|
| `react-best-practices` | `metadata.json` → `"organization": "Vercel Engineering"` |
| `postgres-best-practices` | `metadata.json` → `"organization": "Supabase"` |
| `playwright-skill` | `package.json` → `"author": "lackeyjb"`, `"license": "MIT"` |

### Unresolved provenance

These upstreams publish no licence file. The skills ship as published; this note
records the missing licence. Upstream authors who object can open an issue and
the skill is removed.

| Upstream | Problem | Skills affected |
|---|---|---|
| `vibeforge1111/vibeship-spawner-skills` | Repository has **no `LICENSE` file**. Its README states "Apache 2.0", but a README statement is not a licence grant — absent a licence file the default is all rights reserved. | `agent-tool-builder`, `ai-product`, `browser-automation`, `crewai`, `neon-postgres`, `rag-engineer`, `vercel-deployment` |
| `jackjin1997/ClawForge` | No `LICENSE` file; README claims MIT. | `clean-code` |
| `CloudAI-X/threejs-skills` | No `LICENSE` file; README claims MIT. | `threejs-skills` |
| `Shpigford/skills` | Repository returns **404** — deleted, renamed, or made private. Provenance cannot be verified at all. | `readme` |

## tt-a1i/archify

<https://github.com/tt-a1i/archify> — MIT. Copyright (c) 2026 tt-a1i (Archify),
Copyright (c) 2025 Cocoon AI (based on Cocoon-AI/architecture-diagram-generator, MIT).

`skills/global_config/archify/` is upstream `archify/` at commit `9e35d2b`,
without `test/`, rendered example HTML, and the remote update check
(`scripts/check-update.mjs`, `scripts/update-contract.mjs`); AOS pins the version.
The skill's own `LICENSE` and `THIRD_PARTY_NOTICES.md` ship alongside it.

---

## sodiumsun/agenttrail

<https://github.com/sodiumsun/agenttrail> — MIT.

`skills/global_config/agenttrail/` carries the Map runtime only
(`bin/agenttrail.mjs`, `public/index.html`) at commit `e4ba2da`, with its
`LICENSE`. Kitchen is not included. Four patches, each marked `// AOS patch:`:
a `--plan <path>` flag, a `hook --agent <name>` flag, serving files under
`production_artifacts/` so a card's relative `url:` opens, and AOS wording in
the page when `--plan` is set (real plan path, no upstream init/backfill hints).

---

## duriantaco/skylos

<https://github.com/duriantaco/skylos> — Apache-2.0. Copyright duriantaco.

Tracked in `.agents/vendor-manifest.json` at pinned commit
`0c95b002424453983d5c96708cf7865939745d98`. Diff-based AST and static security
analyzer feeding the shipping gate, for `bdb-security-audit` and
`godmode-shipping`.

---

## SnailSploit/claude-red

<https://github.com/SnailSploit/claude-red> — MIT.
Copyright (c) 2024-2025 SnailSploit / Kai Aizen.

Tracked in `.agents/vendor-manifest.json` at pinned commit
`739512a8588b28ff3b554e669391c22508602878`. Defensive audit heuristics and
vulnerability checklists for `bdb-security-audit` and `security-reviewer`;
the upstream offensive exploit content is stripped and not carried over.

---

## talkvalue/event-agency-skills

<https://github.com/talkvalue/event-agency-skills> — Apache-2.0.
Copyright talkvalue contributors. Upstream carries no explicit copyright line
in `README.md`, `CONTRIBUTING.md`, or the plugin manifests; the attribution
above is the repository's own `LICENSE` grant.

Prose techniques adapted into `skills/basic/bdb-eventagency-skill/SKILL.md`:
stakeholder-type inbox classification with temporal priority overrides,
vendor-type failure-impact tiers, phase-based escalation thresholds
(T-30 → show day), BLOCKED-means-ours item semantics, the speaker materials
deadline framework (D-30 / D-21 / D-14 / D-7 / D-1), and post-event
performance-tier reporting. Upstream scripts, Composio tool bindings, and all
Python were not carried over; the skill is self-contained prose with no
dependency.

---

## BuilderIO/skills

<https://github.com/BuilderIO/skills> — MIT. Copyright (c) 2026 Builder.io.
Ported from upstream `main` at commit `530d9eee0453be9672960ef7b0a265c949cd8b08`
(2026-10-03; final five ports completed 2026-10-06). Thirteen skills are
adapted under `skills/global_config/`: nine Factory skills — four earlier
(`factory-human-digest`, `factory-collect`, `factory-lookback`,
`factory-review-prs`) plus five new (`factory`, `factory-babysit-pr`,
`factory-ship`, `factory-watchdog`, `factory-recover`) — and four earlier
non-Factory skills (read-the-damn-docs, stay-within-limits, quick-recap,
plan-arbiter).

Per-skill adaptations:

- **All thirteen** — AOS safety rules / GO gate section added; `category` and
  `source` frontmatter keys added (upstream `installer-group` dropped where
  present); the upstream skill-side relative Factory guide link
  (`../../docs/factory.md`, which does not resolve after installer relocation)
  replaced by the plain text `docs/factory.md in the AOS repo` plus the
  upstream URL, with no relative path.
- **The nine Factory skills** — in every skill that upstream has perform an
  external write (reply, close, approve, merge, publish, push, notify, resume,
  schedule creation), those steps are reduced to draft-or-prepare-only and need
  the user's literal GO for that exact action. `factory-watchdog` is
  report-only (it no longer sends reminders unattended) and `factory-recover`
  is a read-only resume-candidate report.
- **plan-arbiter** — drops `agents/openai.yaml` and adds an AOS section on
  double plans.
- **stay-within-limits** — pins `ccusage` to 20.0.26 instead of `@latest`.
- **quick-recap** — no longer asks the installer to inject a managed
  `AGENTS.md` / `CLAUDE.md` block.
- **read-the-damn-docs** — AOS adds a Verification section, the `category:`
  key (Builder's own validator forbids one, AOS requires it), a
  division-of-labour note against the `AGENTS.md` *Zero guesswork* rule, and a
  pointer to the installed `firecrawl` skill (search, scrape).
  Prose only — the upstream `agents/openai.yaml` and README were not carried
  over, and no executable from the repo is referenced.
- **factory-collect, factory-lookback, factory-review-prs** (earlier ports) —
  reply, close, approve, merge and publish actions reduced to drafts or
  readiness reports that need the user's GO.

The other 8 skills in that repo (as of commit 0dba9ef) are **not** vendored.
Three of them (`an`, `turn-into-app`, `rewind`) plus three others
are build artefacts synced from a different upstream by
`scripts/sync-agent-native-skills.mjs`, and the repo's own documentation says
not to treat them as standalone. Its `.mcp.json` and plugin manifests register
external HTTP MCP servers without a prompt, so the plugin surface must never be
installed.

```
MIT License

Copyright (c) 2026 Builder.io

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## obra/superpowers

<https://github.com/obra/superpowers> — MIT. Copyright (c) 2025 Jesse Vincent.

Tracked in `.agents/vendor-manifest.json` at pinned commit
`8ca22dba9a94f28898bbce59f2537ff4d87c747d` (v6.4.2).

Five workflow skills are vendored under `skills/global_config/`, each carried
whole with its companion files: `verification-before-completion`,
`requesting-code-review` (plus `code-reviewer.md`),
`finishing-a-development-branch`, `using-git-worktrees`, and
`dispatching-parallel-agents`. A sixth, `writing-plans`, **replaces** the AOS
version of that skill; the superseded AOS original, `writing-plans-legacy`, was retired in 5.0.0.

AOS modifications: `category:`, `source:` and `date_added:` added to the
frontmatter; the `superpowers:` namespace prefix stripped from cross-skill
references so they resolve to AOS skill names. AOS adaptations to
`writing-plans`: the plan output path is kept at AOS's `docs/plans/` rather
than upstream's `docs/superpowers/plans/`, and the AOS `risk: critical` marker
is carried over.

AOS already vendored four other skills from this repository earlier
(`brainstorming`, `test-driven-development`, `executing-plans`,
`subagent-driven-development`) without recording it here. Those imports still
carry the `superpowers:` prefix in their cross-references.

---

## akin-ozer/cc-devops-skills

<https://github.com/akin-ozer/cc-devops-skills> — Apache-2.0.
Copyright [yyyy] [name of copyright owner] (upstream ships the unfilled
Apache-2.0 notice).

Tracked in `.agents/vendor-manifest.json` at pinned commit
`276af751e659315aaf56d3ad13d7c26f4e72e28a`.

Four generator/validator pairs are vendored under `skills/global_config/`, each
carried whole including its `references/`, `scripts/`, `examples/`, `docs/` and
`test/` subtrees: `github-actions-generator` + `github-actions-validator`,
`dockerfile-generator` + `dockerfile-validator`, `bash-script-generator` +
`bash-script-validator`, `makefile-generator` + `makefile-validator`. In 5.0.0
the last three pairs were merged: the Docker pair into
`docker-expert/{generator,validator}/`, the Bash pair into
`os-scripting/{generator,validator}/`, the Makefile pair into
`makefile-pro/{generator,validator}/`, each upstream SKILL.md body kept as
`GUIDE.md` with its subtrees unchanged.

AOS modifications: `category:`, `source:` and `date_added:` added to the
frontmatter; the `devops-skills:` namespace prefix stripped from cross-skill
references so they resolve to AOS skill names; the Docker example user
`appuser` renamed to `app` throughout `dockerfile-generator` and
`dockerfile-validator` to satisfy the E-PATH01 username check.

---

## davila7/claude-code-templates

<https://github.com/davila7/claude-code-templates> — MIT.
Copyright (c) 2025 Daniel (San) Ávila.

`conventional-commits` (`.claude/hooks/conventional-commits.mjs`) and
`env-file-protection` (`.claude/hooks/env-file-protection.mjs`) are ported from
upstream's `conventional-commits.py` and `env-file-protection.json`, selected
from a set of 62 hooks. Tracked in `.agents/vendor-manifest.json`.

Both are ports, not verbatim copies, and the differences are behavioural:

- **Python to .mjs.** Upstream ships Python. Node is already a hard AOS install
  dependency and every other AOS hook is `.mjs`; `python3` is absent on a stock
  Windows install, where the installer also runs.
- **Both harnesses.** Upstream's `env-file-protection` is an inline `echo`
  guarded by a matcher `if` field, which Antigravity and the Gemini CLI ignore —
  there it would fire on every write. The check lives in code instead, and both
  hooks emit the Antigravity `{"decision":...}` stdout form as well as the
  Claude Code stderr/exit-2 form.
- **`.env.example` and friends are allowed.** Upstream's matcher blocks
  `.env*`, which contradicts its own advice to put new values in
  `.env.example`. Templates (`example`, `sample`, `template`, `dist`) are
  committed and hold no live secret, so they are exempt here.
- **Both hooks fail open.** An unreadable payload or an unextractable commit
  message allows the call, unlike `go-gate`, which fails closed. A regex miss
  must not wedge a commit.

Upstream's `secret-scanner`, `tdd-gate`, and `dangerous-command-blocker` were
reviewed and **not** shipped; they remain available on demand from the ECC
store. Reasons are in the branch description for
`feat/cicd-skills-import`.

---

## humanlayer/skills

<https://github.com/humanlayer/skills> — MIT. Copyright (c) 2026 HumanLayer.

Tracked in `.agents/vendor-manifest.json` at pinned commit
`ca7c8088db69e315a8b2deea43820270457f8f3c`.

One skill is vendored as `skills/global_config/design-control-loop/`
(`SKILL.md` plus its 10 `references/` files, including the unmodified
`agent-iteration.ts` and `workflow-template.yml` templates). The upstream
`.claude-plugin/plugin.json` was not carried over.

AOS modifications, all in `SKILL.md` only: `category:`, `source:` and `license:`
added to the frontmatter; one delimited "AOS notes" section inserted directly
after the H1. Upstream prose and all `references/` files are byte-identical.

```
MIT License

Copyright (c) 2026 HumanLayer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Note on `mcps/`

Sub-repositories vendored under `mcps/` carry their own `LICENSE` files in
their own directories and are not restated here.

---

## scenario-labs/skills

- **Upstream:** <https://github.com/scenario-labs/skills>
- **License:** MIT
- **Copyright:** Copyright (c) 2026 Scenario
- **Pinned commit:** `5786accd3bb6d79808330230c698898862e8a1d4`

### Store index (second AOS Store source)

The AOS Store lists a starter set of skills from this project through
`lib/scenario-store-index.json` (regenerated by
`scripts/build-scenario-store-index.mjs` from a local clone and the pinned
commit). The index holds metadata and a per-file SHA-256 list only. The files
are not vendored: they are downloaded from
`https://raw.githubusercontent.com/scenario-labs/skills/<pinned commit>/` on
demand, only after an explicit `--net` or UI confirmation, and each file is
verified against its SHA-256 before anything is written.

Some of these skills contain Python and C# scripts, one of which
(`scenario-unity-expert`) executes code received through a local channel
without authentication. The store and its UI mark this before installation.

The MIT license covers the software and documentation in that repository. The
Scenario name and logo are trademarks of their owner and are **not** licensed
by it; AOS does not use the logo.

```
MIT License

Copyright (c) 2026 Scenario

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## keli-wen/agentic-harness-patterns-skill

- **Upstream:** <https://github.com/keli-wen/agentic-harness-patterns-skill> (commit 17549f5)
- **License:** MIT
- **Copyright:** Copyright (c) 2026

Ported to `skills/global_config/agentic-harness-patterns/` (English variant only; the `-zh` variant is not shipped):

| File | Upstream source |
|---|---|
| `skills/global_config/agentic-harness-patterns/SKILL.md` | `skills/agentic-harness-patterns/SKILL.md` (frontmatter: added `category` and `metadata`) |
| `skills/global_config/agentic-harness-patterns/metadata.json` | `skills/agentic-harness-patterns/metadata.json` |
| `skills/global_config/agentic-harness-patterns/references/**` | `skills/agentic-harness-patterns/references/**` (unchanged) |

---

## DeusData/codebase-memory-mcp

- **Upstream:** <https://github.com/DeusData/codebase-memory-mcp>
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2025 DeusData

Not vendored: the AOS installer ships no upstream code or binary — it only references the
upstream MCP server (opt-in registration in `mcp_picks.json`, gated on the binary being
installed) and curates `skills/codebase-memory/SKILL.md` as original documentation of it.

---

## mpiton/tauri-pilot

- **Upstream:** <https://github.com/mpiton/tauri-pilot> (commit ba5912ee6baf914b7e7362295ea6ddfb1f18b0e5)
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2026 Mathieu Piton

What was carried: `SKILL.md` only, ported to `vendor/rustauri/skills/tauri-pilot/SKILL.md`.

Changes made:

- Frontmatter: `category`, `source`, and a one-line quoted `description`; the body is otherwise the upstream text.
- Added a "Prerequisites and safety" section, built from the upstream `Cargo.toml`, `README.md`, `docs/src/content/docs/guides/plugin-setup.md` and `SECURITY.md`. The upstream "Safety" section is kept as "Operating rules".

Not carried: `assets/` and `scripts/` from the upstream repository.

---

## morluto/rea

- **Upstream:** <https://github.com/morluto/rea> (commit `d69acc3455c33f90a2fc4381db43d38b6af50622`)
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2026 morluto

Ported to `skills/global_config/reverse-engineer-anything/`:

| File | Upstream source |
|---|---|
| `skills/global_config/reverse-engineer-anything/SKILL.md` | `.agents/skills/reverse-engineer-anything/SKILL.md` (frontmatter: added `category`, `risk`, `source`, `metadata`; shortened description; added Authorized use safety block) |
| `skills/global_config/reverse-engineer-anything/references/**` | `.agents/skills/reverse-engineer-anything/references/**` (added source pointer comment) |

### License text

```
MIT License

Copyright (c) 2026 morluto

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```


## sohaibt/product-mode

- **Upstream:** <https://github.com/sohaibt/product-mode>
- **License:** MIT (`SPDX-License-Identifier: MIT`)

Adapted Product framing methodology.

```
MIT License

Copyright (c) 2026 Sohaib Thiab

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## blixvip/NullMotion

<https://github.com/blixvip/NullMotion> — MIT.
Copyright (c) 2026 blixvip and Null Motion contributors

Adapted ideas for rough-versus-final review per section in the `pb-code-video` playbook.

```
MIT License

Copyright (c) 2026 blixvip and Null Motion contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## cbrock84/headcount

<https://github.com/cbrock84/headcount> — MIT.
Copyright (c) 2026 Chris Brock

Adapted ideas for namespaced domain groups in the `pb-code-video` playbook.

```
MIT License

Copyright (c) 2026 Chris Brock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## smixs/creative-director-skill

- **Upstream:** <https://github.com/smixs/creative-director-skill> (commit `ac06eb2`)
- **License:** CC-BY-4.0 (Creative Commons Attribution 4.0 International). Full text in `skills/global_config/creative-direction/LICENSE`.
- **Copyright:** Copyright (c) 2026 Serge Shima. Credit: Serge Shima — <https://t.me/aimastersme> · <https://sergeshima.com> · <https://aimasters.me>

`skills/global_config/creative-direction/` is upstream `creative-director/` (SKILL.md, `references/`, `references/legendary-campaigns/` library, `assets/output-templates.md`, `scripts/`) with:

- the skill renamed to `creative-direction` and its description rewritten for AOS routing (`design-ui-ux`);
- `[[wikilinks]]` in SKILL.md converted to plain backtick paths so the AOS validator can check them;
- an AOS handoff section (godmode-ui-ux, prototype, bdbdesignpro) added to SKILL.md;
- the library README names the new skill.

Method, scoring rubric and card contents are unchanged. The upstream `NOTICE` file ships alongside. The upstream README, README.ru.md and header images are not vendored.

---

## google-gemini/demolab

- **Upstream:** <https://github.com/google-gemini/demolab> (commit `6a5e364114af46a31afd64f833a41e3d83271da6`)
- **License:** Apache-2.0 (Apache License, Version 2.0)
- **Author:** Google Gemini (per upstream `SKILL.md` metadata)

Attribution: the skills below are adapted from google-gemini/demolab, licensed under the Apache License, Version 2.0.

- `skills/global_config/deep-research/SKILL.md`: the budget (8 to 12 steps per subagent), primary-source verification, straggler and Unresolved rules from upstream `skills/deep-research/SKILL.md` were merged into the existing AOS skill, rewritten in our own words. Harness-specific subagent names are mapped to generic wording.
- `skills/global_config/gemini-frontend-design/SKILL.md`: adapted from upstream `skills/gemini-frontend-design/SKILL.md`, condensed and made brand-neutral. Shipped as an opt-in pack (`frontend-design-opt-in` in `lib/skill-packs.json`), not in any default pack.

The `deep-research` skill contains merged ideas from demolab deep-research in rewritten form, not verbatim text. The Apache License 2.0 text for demolab sits in `skills/global_config/gemini-frontend-design/LICENSE`.

---

## buildwithomar/scroll-beat-kit

- **Upstream:** <https://github.com/buildwithomar/scroll-beat-kit> (kit version 1.1.0 per upstream `manifest.json`)
- **License:** MIT (full text in `skills/global_config/scroll-beat-kit/LICENSE`)
- **Copyright:** Copyright (c) 2026 Omar Farook (@buildwithomar)

Discrepancy: the upstream `manifest.json` declares `"license": "community"` and `"owner": "buildwithomar"`, while the upstream `LICENSE` file is MIT. This notice follows the LICENSE file, which governs. Which of the two the author intended is unverified.

`skills/global_config/scroll-beat-kit/SKILL.md` is written in our own words from the upstream `RESOURCE.md` and `README.md`. `skills/global_config/scroll-beat-kit/assets/template/` is a copy of the upstream `template/` folder (engine, gallery, scripts, docs, templates) with no edits; the default brand stays the neutral wireframe. The upstream `manifest.json`, `README.md`, `RESOURCE.md` at the kit root, `CHANGELOG.md` and `icon.svg` are not vendored.

---

## Phase 2 (video) method sources — summarized in own words, not vendored

The Phase 2 video additions were written from the methods and principles of
the projects below. No upstream code, scripts, or verbatim text was vendored;
each shipped file is written in our own words and carries a one-line
attribution. All seven projects were screened with NVIDIA SkillSpector
(static pass, 2026-12-15) before use; see
`production_artifacts/aos-skills-tools-integration/scan-results.md` in the
integration worktree history.

- **brenoepics/video-to-skill** — MIT, Copyright (c) 2026 Breno Epics
  (<https://github.com/brenoepics/video-to-skill>): the video-to-skill
  pipeline method behind `skills/global_config/video-to-skill/SKILL.md`,
  reimplemented in our own words. The upstream step that downloads an
  external binary was deliberately not adopted (SkillSpector SC2 external
  script fetching).
- **JuneYaooo/rea-video** — Apache-2.0
  (<https://github.com/JuneYaooo/rea-video>): the shot-by-shot breakdown and
  remake method behind
  `skills/global_config/video-to-skill/references/shot-breakdown-rea.md`.
- **Leonxlnx/cinetic** — MIT, Copyright (c) 2026 Leonxlnx
  (<https://github.com/Leonxlnx/cinetic>): cinematic launch-film style
  principles behind `skills/global_config/brag/references/styles-cinetic.md`.
- **Tejashmakwana/motionmaxxing** — Apache-2.0
  (<https://github.com/Tejashmakwana/motionmaxxing>): anti-slop motion
  principles (`/unslopvideo`) behind
  `skills/global_config/brag/references/styles-unslop.md`.
- **precious112/demo-director** — MIT, Copyright (c) 2026 precious112
  (<https://github.com/precious112/demo-director>): the planned-walkthrough
  (demo-script-first) pattern behind
  `skills/playbooks/pb-launch-video/references/demo-director-pattern.md`.
- **iart-ai/motion-skills** — MIT, Copyright (c) 2026 iart.ai
  (<https://github.com/iart-ai/motion-skills>): pack descriptions curated
  (pointers only, nothing vendored) in
  `skills/basic/godmode-media-creation/references/motion-packs-curated.md`.
  Two packs (`javascript-animation`, `talking-head-b-roll`) scored
  DO_NOT_INSTALL in the scan and are excluded there.
- **usefulagents/screencli** — MIT, Copyright (c) 2026 Dan Leshem
  (<https://github.com/usefulagents/screencli>): one-line optional-tooling
  watchlist note in the same curated reference; not vendored.

---

## b3-blender-studio

- **Upstream:** local project `~/dev/bdb-dev/b3-blender-studio` (manifest: `plugin.json` in that tree, name `b3-blender-studio`, version 1.1.2)
- **License:** Apache-2.0 — full text in `vendor/b3-blender-studio/LICENSE`; `vendor/b3-blender-studio/NOTICE` ships alongside it
- **Copyright:** Copyright 2026 Hybridlabor Global LLC (per upstream `NOTICE`)

`vendor/b3-blender-studio/` is an opt-in AOS vendor package (module id `b3-blender-studio`, installed only on request via `-y --modules=b3-blender-studio` or `aos package install b3-blender-studio`). Copied verbatim from the upstream tree, excluding `__pycache__/`, `.git/` and every component the Phase 3 audit (`production_artifacts/aos-skills-tools-integration/phase3-b3-audit.md`) classified unused or broken-reference: the working/stub-referenced parts of `skills/` (with `category: media-eventtech` added to frontmatter, the only edits made), `agents/visual-qa-critic.md`, all of `commands/`, `hooks/`, the working `tools/` + `tools/blender_lib/` modules, `scripts/`, `bin/`, `plugin.json`, `package.json`, `upstreams.json`, `LICENSE`, `NOTICE` and `README.md`, plus an AOS-authored `README-AOS.md` and `references/shot-specs.md` (own-words summary of the digitalsamba/agent-video-toolkit `docs/blender.md` shot-spec method, MIT). The 46 upstream clones named in `upstreams.json` are not vendored and keep their own licences.

The upstream `install.py` / `install.sh` / `bootstrap_upstreams.*` are deliberately **not** adopted: upstream `install.py` clones 25 repos by default, executes a freshly cloned upstream's `install.sh`, and `rmtree`s existing skill directories under `~/.claude/skills` and `~/.agents/skills`. AOS installs this package through its own installer sync instead. The MCP transport for this package is the already-bundled `mcps/blender-mcp/` registration (`bdb_blender_mcp`); no second Blender MCP server is registered for it.

## Phase 4 (toolkit) method sources — summarized in own words, not vendored

The Phase 4 additions were written from the concepts and methods of the
projects below. No upstream code, scripts, or verbatim text was vendored;
each shipped file is written in our own words and carries a one-line
attribution. All were screened with NVIDIA SkillSpector (static pass,
2026-12-15) before use.

- **digitalsamba/agent-video-toolkit** — MIT, Copyright (c) 2024 Digital Samba
  (<https://github.com/digitalsamba/agent-video-toolkit>): brand/template
  concepts and the single-design-source rule behind
  `skills/playbooks/pb-code-video/references/brands-and-templates.md`; the
  Modal setup structure behind
  `skills/media-eventtech/bidibox-render/references/bidibox-setup.md`
  (Bidibox specifics intentionally left as TODO placeholders until the
  official Bidibox docs are supplied — no endpoints invented).
- **MakersMCP/easybrandkit** — MIT, Copyright (c) 2026 Emin Budak
  (<https://github.com/MakersMCP/easybrandkit>): the live-site brand-scan
  method behind `skills/global_config/creative-direction/references/brand-scan.md`
  (step 0 of the brand flow). Its container/credential surface (SkillSpector
  PE5/PE3) was deliberately not adopted.
- **Upload-Post/claude-code-video-toolkit-upload-post** — MIT, Copyright (c)
  2026 Upload-Post
  (<https://github.com/Upload-Post/claude-code-video-toolkit-upload-post>):
  the optional publish concept behind
  `skills/playbooks/pb-social-pack/references/publish-social-upload-post.md`.
  Opt-in only, user's own API key via environment variable; no code copied.

---

## shadcn/improve (Phase 5 companion, decided 2026-12-16)

Pending Phase 5 implementation — recorded here so the attribution is not
lost: **shadcn/improve** — MIT, Copyright (c) shadcn
(<https://github.com/shadcn/improve>): the audit-to-plans method planned as
the `/improve` companion skill next to `/debloat` (nanolize wrapper) in
`skills/engineering-method/`. Static SkillSpector pass done 2026-12-16:
CRITICAL(100) from 7 findings, all false positives on the skill's own
anti-injection example strings (`SKILL.md:21-23`), verified manually.

## Phase 5 (misc) method sources — summarized in own words, not vendored

Implemented 2026-12-16; all screened with NVIDIA SkillSpector beforehand.

- **NVlabs/nanolize** — Apache-2.0, Copyright (c) 2026 NVIDIA CORPORATION &
  AFFILIATES (<https://github.com/NVlabs/nanolize>): the shrink method
  behind the `/debloat` wrapper skill
  (`skills/global_config/debloat/`). nanolize itself is not vendored; the
  skill instructs running the upstream CLI (`uv tool install` / `pipx
  install`, entry point `nanolize.cli:main` per upstream `pyproject.toml`).
- **shadcn/improve** — MIT, Copyright (c) shadcn
  (<https://github.com/shadcn/improve>): the audit-to-plans method behind
  the `/improve` companion skill (`skills/global_config/improve/`). This
  supersedes the "pending Phase 5" note recorded in the Phase 4 section
  above. Static scan CRITICAL(100) = verified false positives on the
  skill's own anti-injection example strings.
- **ahoy-captain (local user files)** — no LICENSE file in the source
  (`~/Downloads/ahoy-captain/`); treated as the user's own material. The
  CODING variant only (session recap + guided open decisions + captain
  etiquette) was adapted in own words into `skills/basic/ahoy/`; the
  PERSONAL variant was not used. Hook-in pointers added to `master-session`
  and `pb-master`.
- **help-its-adhd** — rename of the existing AOS skill `i-have-adhd`
  (content carried over; compatibility note inside the skill for old
  invocations). No external source.

---

## Phase 1 (design, caught up 2026-12-16) — patterns distilled, nothing vendored

- **scrolltide/ai-studio-skill** — skill texts MIT; the 9 build folders'
  code is © Scrolltide and not redistributable as templates (per upstream
  LICENSE). Pattern ideas (frame-film, layer parallax, self-drawing path,
  sideways reel, typo moves, sticky/stacked reveals + checkpoint-screenshot
  method) were distilled in own words into
  `skills/global_config/scroll-beat-kit/references/scrolltide-patterns.md`.
  No build code, components, or assets were copied.
- **scrolltide/components-skill** — MIT, Copyright (c) 2026 Scrolltide
  (<https://github.com/scrolltide/components-skill>): physical-interaction
  techniques (springs, pointer/drag physics, canvas/WebGL surfaces)
  distilled in own words into
  `skills/global_config/design-spells/references/components-physics.md`.
- **Leonxlnx/taste-skill** — MIT, Copyright (c) 2026 Leonxlnx
  (<https://github.com/Leonxlnx/taste-skill>): the browser-consistency +
  copy-lint gate concept reimplemented as the AOS finish gate in
  `skills/global_config/design-router/references/finish-gate.md`
  (wired into design-router step 6 and the design-matrix verification
  checklist). The upstream 39 MB skill corpus and its scripts were not
  vendored or copied. All three were SkillSpector-screened (static pass)
  before use; see `scan-results.md` in the integration artifacts.

## Butter-Creatives/wrap-anything

- **Upstream:** <https://github.com/Butter-Creatives/wrap-anything>
- **Pinned commit:** 27480153e841393d169950477009d77a64a96970
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2026 Butter

Vendored as `skills/global_config/wrap-anything/`: `SKILL.md`, `assets/template/index.html`, `assets/template/timeline.js`, `references/ease.js`, `references/2024/*`, `references/2025/*`, and `references/2026/{year-card,ripple-background,stat-counter,ranked-list}.html`.

**Changes made:** frontmatter added (`category`, `source`); brand references removed; the third-party sales link and the scraping instructions removed; SRI added to the CDN script tags. Album artwork, the Stretchy Wrapped templates and the example renders are not included.

Full licence text:

MIT License

Copyright (c) 2026 Butter

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Nyxera0x/cutaway

- **Upstream:** <https://github.com/Nyxera0x/cutaway>
- **Pinned commit:** 5d8f1c6efe0ed65a8fc7647a7a2a3ee9fbb4d20a
- **License:** MIT (`SPDX-License-Identifier: MIT`)
- **Copyright:** Copyright (c) 2026 Nyxera0x; Copyright (c) 2026 whaleyxbt
- **Derived parts:** the runtime, frame capture, sound engine and review rules come from
  [whaleyxbt/claude-motion](https://github.com/whaleyxbt/claude-motion) (MIT).

Vendored as `skills/global_config/teardown-3d/` with one example (wasp). Recorded samples, renders, the
other examples and the music path are not included. npm packages are installed by the user, not vendored.

**Changes made:** AOS frontmatter; neutral names; story text is set as text only; prototype keys in
`?config` ignored; `external` and `files` removed from the build; path checks for `--name` and swap
targets; ffmpeg and fonts resolved on every platform.

MIT License

Copyright (c) 2026 Nyxera0x
Copyright (c) 2026 whaleyxbt

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## openslop/nightshift and pavelhov/social-media-skills (6.3)

Both are MIT; the full license text ships as `LICENSE` in each skill folder.

- **openslop/nightshift** (Copyright (c) 2026 Nightshift contributors, <https://github.com/openslop/nightshift>,
  commit `c9b4e51d`): the 16 job files in `skills/global_config/nightshift/references/jobs/`, edited so that a job ends
  with a local branch and a report. `_common.md` and `SKILL.md` are rewritten. Runner scripts, console and settings
  that turn off permission prompts are not included.
- **pavelhov/social-media-skills** (Copyright (c) 2026 Frank Heijdenrijk,
  <https://github.com/pavelhov/social-media-skills>, commit `1680b37b`): 106 of 107 skills as guides and 19 tool guides
  in `skills/media-eventtech/social-media/references/`. The named scheduler is replaced by "the publishing tool", its
  API pages, the `scheduling-and-queue` skill and the evals are left out. `SKILL.md` is new.

## TomGranot/watch-video (6.3)

MIT, Copyright (c) 2026 Tom Granot and Browser Use, <https://github.com/TomGranot/watch-video>, commit `9492ba33`, a
derivative of `browser-use/video-use`. Ships as `skills/media-eventtech/watch-video/` with its license and notice.
**Changed for AOS:** the Python runtime lives in `~/.cache/aos-watch-video`, a frame run refuses a folder that holds
someone else's output, Pillow 13.0.0 instead of 12.3.0 (security fixes), the frontmatter; the packaging and smoke-test scripts and the agent manifest are left out.

## jaisurya-dev-art/rigby2d (6.3)

MIT OR Apache-2.0, Copyright (c) 2026 jaisurya-dev-art, <https://github.com/jaisurya-dev-art/rigby2d>, commit `b0133732`.
The project's agent skill (`SKILL.md`, four reference pages, `scripts/rigby_file.py`) ships as
`skills/media-eventtech/rig-2d/` with both license texts. **Changed for AOS:** the name, the frontmatter and the start of
the `rigby` command (never through `npx`, where `rigby` is an unrelated package). The Rigby2D name, logos, mascots and
demo art are trademarks and are not included; "for Rigby2D" describes the file format only.

## talsiach/take-one (6.3)

MIT, Copyright (c) 2026 Tal Siach, <https://github.com/talsiach/take-one>, commit `501b38e1`. The license text ships as
`LICENSE` in `skills/media-eventtech/oneshot/`, the texts for the parts below in its `LICENSES/` folder.

- **Changed for AOS:** `SKILL.md`, `references/services.md` and `references/captions.md` are rewritten; product, model and
  sign-up links are removed from the other pages; the review room has no network mode; scripts delete only their own scratch
  files. Not included: gallery, preview images and their sources, logo, examples index, overnight mode, toolbox and
  video-model notes. The upstream README keeps the Take One name and logo out of its license and asks that changed copies
  do not use them; the skill is therefore called `oneshot`, no logo ships here, and it says that it is a changed copy.
- **anidoodle** (Apache-2.0, Copyright 2026 Alex Greenshpun, <https://github.com/alexgreensh/anidoodle>):
  `scripts/music/`, `scripts/music.mjs`, `scripts/audio-check.mjs` as shipped by take-one; `scripts/sfx.mjs`,
  `scripts/gate.mjs`, `scripts/analyze-style.mjs`, `references/music-engine.md`, `references/adapt-a-style.md` and parts of
  `references/styles/ink-wash.md` changed again for AOS. NOTICE file included.
- **ClaudeAnimationBase** (MIT, Copyright (c) 2026 John Heibel, <https://github.com/JohnHeibel/ClaudeAnimationBase>): timing
  rules adapted in `references/timing.md`.
- **Ideas credited by take-one, no code copied:** howseen-ai/claude-motion-design (MIT), rossark0/rossark-motion-skill (MIT),
  Tejashmakwana/motionmaxxing (Apache-2.0).

## Ideas adapted without copied text

- **openslop/nightshift** (MIT, <https://github.com/openslop/nightshift>): one small job per unattended run and
  "nothing worth doing" as a valid result, in the `factory` skill.
- **pavelhov/social-media-skills** (MIT, <https://github.com/pavelhov/social-media-skills>): platform limit, AI
  disclosure and newsletter consent checks in `pb-social-pack`, `pb-content-studio` and `pb-newsletter`.
