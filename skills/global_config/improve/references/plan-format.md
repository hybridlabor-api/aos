# Plan format

Every plan produced by `/improve` follows the shape below. The reader is
an executor who has seen neither the audit nor this conversation, and may
be a smaller, cheaper model. Three properties make the difference
between a plan that lands and one that stalls:

1. **Self-contained.** Paths, current code, conventions, and commands are
   inline. Nothing depends on memory of an earlier discussion.
2. **Verifiable.** Each step ends with a command and the expected result,
   so the executor never has to guess whether it worked.
3. **Bounded.** Explicit in-scope and out-of-scope lists, plus stop
   conditions that say "stop and report" instead of inviting improvisation
   when reality disagrees with the plan.

Plans are plain markdown. Name files `plans/NNN-<slug>.md`, numbered in
recommended execution order, and keep an index at `plans/README.md`.

## Anatomy of one plan file

### Header block

Open with the title stating the end state — what will be true when this
plan is done — followed by an executor preamble:

- An instruction to follow the plan step by step, run every verification
  command before moving on, and stop rather than improvise when a stop
  condition fires.
- A drift check to run first: diff the in-scope paths between the commit
  the plan was stamped with and the current HEAD. If a file changed,
  compare the plan's current-state excerpts against the live code before
  proceeding; a mismatch is a stop condition.
- Who maintains the index: executors normally update their plan's status
  row in `plans/README.md`, unless a reviewer dispatched them and keeps
  the index personally.

### Status block

Machine-scannable facts about the plan:

- **Priority** (P1/P2/P3), **effort** (S/M/L), **risk** (LOW/MED/HIGH)
- **Depends on** — earlier plan numbers, or none
- **Category** — bug, security, perf, tests, tech-debt, migration, dx,
  docs, or direction
- **Planned at** — short commit SHA and date
- **Issue** — GitHub issue URL, only when the plan was also published as
  an issue; omit the line otherwise

### Why this matters

Two to five sentences: the problem, its concrete cost today, and what
gets better when the plan lands. Intent stated here is what lets an
executor make a correct judgment call when a minor detail is off, and
what lets a reviewer approve from this section plus the done criteria
alone.

### Current state

The facts the executor needs, inlined — never "see the audit":

- Each relevant file with a one-line role and the line region that
  matters, as `file:line` anchors.
- Short excerpts of the code as it exists now, read by the advisor
  personally, so the executor can confirm it is looking at the right
  thing and spot drift.
- The repo conventions the change must match, with a named exemplar file
  to imitate.
- Any documented vocabulary, design tokens, or recorded decisions the
  work must honor, quoted rather than referenced — the executor has not
  read the intent docs.

### Commands you will need

A small table of the repo's real commands, verified during recon:
install, typecheck, test (with the filter shape), lint — each with its
expected result on success. Never guessed commands.

### Scope

**In scope** — the only files the executor may modify, each with its role
in the change (including files to create).

**Out of scope** — files and behaviors that look related but must not be
touched, each with a one-line reason (deprecated path, public contract,
separate concern). This list is what review checks the diff against.

### Git workflow

Filled from observed repo conventions: branch naming, commit-per-step or
per-logical-unit, message style with an example lifted from recent
history, and whether pushing or opening a pull request is expected
(default: no, unless the operator said so).

### Steps

Ordered, imperative, individually verifiable. Name exact files and
symbols. Where the target code shape is load-bearing, show it; otherwise
describe behavior precisely enough to reproduce. Order steps so the
tree stays working between them where possible (add the new path, switch
callers, then remove the old path). Close every step with:

```
**Verify**: `<command>` → <expected output>
```

### Test plan

- New tests to write: which file, which cases (happy path, the specific
  defect or behavior this plan addresses, named edge cases).
- The existing test file to model the structure on, by path.
- The exact command that runs them and the expected pass count change.

### Done criteria

A checklist of machine-checkable conditions, all of which must hold:
verification commands exit clean, old patterns are gone (typically a
search that must return nothing), no files outside scope changed, index
status updated.

### STOP conditions

Plan-specific tripwires, not boilerplate: current code not matching the
excerpts, a verification failing twice, the fix needing an out-of-scope
file, a key assumption turning out false. Stopping is success behavior;
improvising past one of these is failure.

### Maintenance notes

What future work will interact with this change, what a reviewer should
scrutinize, and anything deliberately deferred (and why).

## Index file: `plans/README.md`

Written once the advisor finishes a batch of plans, then maintained by
executors as statuses change:

- Recommended execution order — a table of plan number, title, priority,
  effort, dependencies, and status (TODO, IN PROGRESS, DONE, BLOCKED or
  REJECTED with a one-line reason).
- Dependency notes explaining why a plan must precede another.
- A "considered and rejected" section: findings deliberately not planned,
  each with its one-line reason, so later audits do not resurrect them.

## Quality bar before finishing a plan

- Could an executor with only this file and the repo complete it? Inline
  anything that currently lives only in the advisor's head.
- Is every verification a command with an expected result, rather than a
  judgment call like "make sure it works"?
- Does every step name exact files and symbols?
- Are stop conditions specific to this plan's real risks?
- Would a reviewer reading only "Why this matters" and "Done criteria"
  know what they are approving?
- No secret values anywhere — locations and credential types only.
- The planned-at SHA is filled in, and the drift check names the same
  paths as the scope section.

---

## Example (invented, for shape only)

> The repo, files, and code below are made up to show the format at
> small scale. Do not execute against a real tree.

```markdown
# Plan 007: Dedupe the app-config defaults used by the CLI and the server

> **Executor instructions**: Follow step by step, verify after each step,
> and stop on any STOP condition instead of improvising. Update the
> status row for this plan in `plans/README.md` when done.
>
> **Drift check (run first)**:
> `git diff --stat abc1234..HEAD -- src/config/defaults.ts src/cli/main.ts src/server/boot.ts`
> If a file changed, compare the excerpts below with the live code; a
> mismatch is a STOP condition.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: tech-debt
- **Planned at**: commit `abc1234`, 2026-01-15

## Why this matters

`src/cli/main.ts` and `src/server/boot.ts` each carry a near-identical
copy of the default settings block. The copies already disagree on the
log-level default (`"info"` vs `"warn"`), so the two entry points behave
differently out of the box and every new setting must be edited twice.

## Current state

- `src/config/defaults.ts` — exports `AppConfig` and `configWithDefaults`;
  the natural home for the shared defaults. No test file yet.
- `src/cli/main.ts:41` — inline defaults, seeded with `logLevel: "info"`.
- `src/server/boot.ts:58` — inline defaults, seeded with
  `logLevel: "warn"` (the drift to resolve).

Conventions: TypeScript ESM; errors via the `Result` type in
`src/lib/result.ts` — match its use in `src/server/boot.ts:70-90`.

## Commands you will need

| Purpose    | Command             | Expected on success |
|------------|---------------------|---------------------|
| Typecheck  | `pnpm typecheck`    | exit 0              |
| Tests      | `pnpm test`         | all pass            |
| Lint       | `pnpm lint`         | exit 0              |

## Scope

**In scope**:
- `src/config/defaults.ts` (add the shared `defaultAppConfig`)
- `src/config/defaults.test.ts` (create; model on `src/lib/result.test.ts`)
- `src/cli/main.ts`, `src/server/boot.ts` (consume the helper)

**Out of scope**:
- Environment-variable loading in `src/config/env.ts` — separate concern,
  unchanged.
- The CLI `--help` text in `src/cli/main.ts` — wording stays identical.

## Git workflow

- Branch: `advisor/007-dedupe-config-defaults`
- One commit per step; conventional messages (e.g.
  `refactor(config): share default app config`).
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Add `defaultAppConfig` to `src/config/defaults.ts`

Export a function returning the full defaults object, taking the
caller's `logLevel` as an argument so each entry point keeps its current
choice explicitly. Add tests covering: defaults fill every field,
supplied `logLevel` wins, unknown keys are rejected.

**Verify**: `pnpm test src/config/defaults.test.ts` → 3 new tests pass.

### Step 2: Switch both entry points to the helper

Replace the inline blocks at `src/cli/main.ts:41` and
`src/server/boot.ts:58` with calls passing `"info"` and `"warn"`
respectively. Remove imports that are now unused.

**Verify**: `pnpm typecheck && pnpm test && pnpm lint` → all exit 0;
`grep -rn "logLevel:" src/cli src/server` → only the two helper calls.

## Test plan

- Three new unit tests in `src/config/defaults.test.ts`, modelled on
  `src/lib/result.test.ts`.
- Existing suites in `src/cli` and `src/server` must stay green,
  unchanged.

## Done criteria

- [ ] `pnpm typecheck`, `pnpm test`, `pnpm lint` all exit 0
- [ ] `src/config/defaults.test.ts` exists with the 3 new tests passing
- [ ] Neither entry point contains an inline defaults block
- [ ] `git status` shows no modified files outside the in-scope list
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report if the code at the cited locations does not match the
excerpts above, if either entry point's defaults turn out to differ in
more than `logLevel`, or if removing a block requires touching
`src/config/env.ts`.

## Maintenance notes

New settings belong in `defaultAppConfig` only; reviewers should reject
new inline defaults blocks. Picking one log-level default for both entry
points is deferred to a separate product decision.
```
