---
name: debloat
description: >-
  Shrink a repository to its core behavior with test-proven equivalence, using NVlabs/nanolize as the engine for token and cost reduction. Use for a bloated repo, dead-code removal, or an agreed size-reduction pass on a fresh branch.
category: engineering-method
user-invocable: true
---

# Debloat — shrink a repo to its core, provably

Shrink a repository's code to the behavior it actually needs: fewer tokens to
read, edit and run, at lower agent cost — with every removed line justified by
tests that passed before the change and pass again after it.

Engine: NVlabs/nanolize (Apache-2.0 © NVIDIA) — wrapper skill written in own words; nanolize itself is not vendored into AOS.

The method, its protected areas and its failure modes are in
[references/method-and-guardrails.md](references/method-and-guardrails.md).
Read it before the first pass.

## When to use

- A repo has visibly bloated under agent-written code: dead paths, layers that
  only forward, duplicated logic, features nobody calls.
- The user asks for a size / token / cost reduction with behavior preserved.
- A bounded cleanup pass where "core behavior" can be named in advance.

Skip it for a one-file fix, an urgent bugfix, or a repo without a runnable
test suite (see Stop conditions). This skill is for shrinking, not for
redesign, minification, or feature removal the user has not agreed to.

## Get the engine — never vendor it

nanolize is an external Python package (Python 3.11+, Git, plus a logged-in
coding agent). Do not copy it into AOS or into the target repo, and do not add
it as a dependency of the target. Install it once, outside the target, with
either verified route:

```bash
# Preferred (verified in the upstream README):
uv tool install --python 3.12 git+https://github.com/NVlabs/nanolize.git
nanolize --version

# Alternative with pipx:
pipx install git+https://github.com/NVlabs/nanolize.git
```

The upstream package exposes a `nanolize` console entry point
(`nanolize = "nanolize.cli:main"` in its `pyproject.toml`). Check
`nanolize --version` first: if it is missing, stop and show the user the
install command above — do not install tools, download plugins, or start
upstream runs as a surprise side effect. Upstream's own primary flow is its
agent plugin / MCP server (`nanolize serve`); when that plugin is already
installed and the user wants a full upstream run, follow upstream's flow and
apply every rule below on top of it. Never invent flags or subcommands that
the installed version does not advertise (`nanolize --help` is the check).

Installs must never land in the target tree: no `nanolize-runs/`, state dirs,
or downloaded tools committed or left inside the repo.

## Hard workflow rules

1. **Fresh branch only.** Work on a new `debloat/<scope>` branch (or an
   isolated worktree of it). Never on `main`, never in another session's
   working tree, never on a dirty checkout. If the tree is dirty or belongs
   to someone else's session, stop and say so.
2. **Agree the scope before touching code.** Name the core behavior to keep,
   the files/directories in scope, and a numeric limit (e.g. max files
   changed, target LOC/token reduction, or "one pass only"). Scope grows
   only with a new agreement — never mid-pass.
3. **Baseline first.** On the untouched code, run the project's own test
   command. Record the exact command and its result (passed / failed /
   skipped, per suite where it reports). This run is the equivalence
   baseline; nothing is captured after edits and passed off as "before".
4. **Incremental passes, tests after each.** One shrink pass (one capability,
   one directory, or one removal theme), then the same test command again.
   A pass that is not test-green is reverted or repaired on the branch —
   never carried forward as "probably fine".
5. **No deletion as "simplification" without passing tests.** Removing a
   file, export, feature flag path or dependency needs the full test command
   green after the removal. Untested removals are left out and reported as
   candidates, not done.
6. **Tests are evidence, not editing material.** Never weaken, delete, skip
   or re-baseline a test to make a shrink pass. If a test must change because
   agreed core behavior changed, that is a scope change: stop and re-agree.
7. **Own branch, no landing without GO.** The result stays on its `debloat/`
   branch. Never merge, push, open a PR, or publish the rewritten tree
   without the human's explicit GO for that landing.
8. **Protected areas stay out of scope** unless the user explicitly puts them
   in: public APIs and exported names, database migrations and schema,
   generated code and lockfiles, license notices, auth/security checks, and
   carried data files. See the reference for the full list; when unsure,
   keep unchanged and list it in the report.

## Workflow

1. **Name the core.** List, in plain words, the user-visible behavior that
   must survive: entry points, inputs/outputs, error behavior, ordering,
   side effects (including anything that happens at import or registration
   time). Smallest usable core first; everything else is a candidate.
2. **Baseline.** Clean fresh branch, test command run, result recorded
   (rule 3). A red baseline caused by the environment is reported, not
   debloated around.
3. **Inventory candidates.** Walk the in-scope tree for dead code,
   single-use indirection, duplicated logic and over-structure (reference:
   "Candidates"). Every candidate gets a reason tied to the core list —
   "looks unused" alone is not a reason; dynamic lookup, registries, string
   dispatch and plugin loading hide real callers.
4. **One pass.** Apply the smallest agreed shrink slice, using nanolize for
   the rewrite work where available, or the same contract-first method by
   hand where it is not. Behavior first: if a repair makes code grow again,
   accept the growth over a behavior change.
5. **Verify (rule 4).** Same test command, plus an output spot-check of the
   core behavior from step 1. Compare against the baseline result, not
   against memory.
6. **Diff review.** Work the checklist below over `git diff` before calling
   the pass done.
7. **Report.** Use the report format below. Stop at the branch; landing
   needs the human's GO (rule 7).

## Diff review checklist

- [ ] Every changed file is in the agreed scope; nothing outside it moved.
- [ ] No test was weakened, deleted, skipped or re-baselined.
- [ ] Public API surface (exports, CLI flags, file formats, messages users
      may match on) is unchanged, or every change was agreed in step 2.
- [ ] Errors, validation, diagnostic wording and ordering behave as before.
- [ ] No deletion rests on static reading alone (dynamic callers checked).
- [ ] Protected areas untouched: migrations, generated code, lockfiles,
      license/copyright notices intact.
- [ ] No local absolute paths, secrets, run state or tool downloads in the diff.
- [ ] The diff is readable: fewer moving parts, not minified or
      data-disguised code. A smaller diff a human cannot follow fails review.
- [ ] Deletions are each matched to a green full test run.

## Stop conditions

Stop and report instead of continuing when any of these holds:

- Tests are red after a pass and cannot be made green without changing
  agreed core behavior, scope, or a test's expectations.
- Behavior drift: output, error, ordering or side-effect differences the
  test suite does not explain away.
- There is no runnable baseline (no tests, or the suite cannot run here):
  report candidates only, or stop and ask before any removal.
- The pass would exceed the agreed scope limit (files, LOC, or features).
- The checkout is dirty, on `main`, or another session's tree.
- A candidate needs a protected area (rule 8) that was not agreed in scope.
- nanolize is unavailable or errors out: fall back to the manual method in
  the reference, or stop — never improvise an unverified engine invocation.
- Repairs stop shrinking: once behavior passes, do not keep trading
  correctness for size. Report the achieved size honestly.

## Report format

End every run with this, in the reply or the pass artifact:

```text
Debloat report — <repo> / branch debloat/<scope>
Scope agreed:      <core behavior kept; paths in scope; numeric limit>
Baseline (before): <exact test command> -> <passed/failed/skipped, suites>
After:             <same exact command> -> <passed/failed/skipped, suites>
Size before/after: <counting method + paths> <N> -> <M> lines (Δ <±p>%)
Files changed:     <n>  Files deleted: <n, each with its green test run>
Carried / kept:    <protected or unverifiable code kept unchanged, and why>
Candidates left:   <found but not removed, with the reason each was left>
Stopped because:   <none, or the stop condition that fired>
Next step:         branch left unmerged; needs explicit human GO to land
```

Counts must be reproducible: name the tool/command and the paths counted, and
keep "lines" and "tokens" as separate figures when both are reported — never
present a file-level attribution for shared files as exact savings.
