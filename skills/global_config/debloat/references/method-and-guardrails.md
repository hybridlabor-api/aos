# Debloat — method and guardrails

The shrink method behind the `debloat` skill, in this wrapper's own words.
Engine: NVlabs/nanolize (Apache-2.0 © NVIDIA) — concept and method only;
nanolize itself is not vendored into AOS and no upstream text is reproduced
here.

## The method

### 1. Identify the core behavior first

Before any removal, write down what the software *does* for its users, as
behavior rather than as files:

- Entry points (commands, servers, library exports) and what each accepts
  and returns.
- Observable contracts: error kinds and messages, validation rules,
  ordering guarantees, formats written to disk or the wire, defaults.
- Side effects that happen merely by loading code: registrations, hooks,
  global setup, import-time work. Static search misses these; they are part
  of the core until proven otherwise.
- The smallest usable core plus whatever it genuinely depends on. That core
  is the starting selection; "everything, just smaller" is not a scope.

Every production file should be answerable to one item on this list. A file
that answers to nothing is a candidate — not yet a deletion.

### 2. Map before you cut

For each candidate, establish how it is reached:

- Direct imports and calls (static, visible).
- Indirect reach: registries, string-based dispatch, plugin loading,
  reflection, entry-point metadata, configuration naming a module, tests
  importing it, build scripts referencing it. Any one of these keeps it
  alive until that path is also agreed away.
- Shared files that serve both kept and candidate behavior: shrink the
  candidate's part, carry the rest unchanged, and say so in the report
  instead of forcing a file-level size attribution.

Unmapped or unexplained code stays. "No static caller found" is a hint for
where to look next, never proof of deadness.

### 3. Freeze the evidence

- Run the project's own full test command on the untouched tree; record the
  command and the pass/fail/skip shape. That is the baseline contract.
- Where a core behavior has no test, prefer adding a characterization check
  that passes on the original *before* shrinking it, with the user's
  agreement. A behavior nobody can check is a behavior a shrink cannot
  claim to preserve.
- Freeze the baseline numbers (test result, size figures and how they were
  counted). Repairs and later passes compare against these, never against a
  re-measured candidate.

### 4. Shrink in passes, gate every pass

Work in small, single-theme passes — one capability area, one layer of
indirection, one dead subtree at a time:

1. Apply the pass.
2. Run the same full test command.
3. Review that pass's diff (checklist in SKILL.md).
4. Only then take the next pass.

Within a pass, behavior outranks size: a repair that adds lines back to
restore behavior is correct, and size-only retries stop once behavior is
green. Fresh eyes help: whoever rewrites a stretch should work from the
behavior contract in step 1, not from copying the old implementation's
shape — copied shape is how bloat survives a "rewrite".

### 5. Candidates

Typical shrink targets, in roughly ascending risk:

- **Dead code**: unreferenced modules/functions with no indirect reach
  (step 2 done honestly), unreachable branches, obsolete compatibility
  shims past their agreed lifetime.
- **Duplication**: the same logic written several times; keep the clearest
  copy that matches the frozen behavior, including error wording.
- **Over-structure**: forwarding layers, factories or registries with a
  single implementation, adapters that only rename, configuration formats
  that disguise code as data, generics/abstractions with one caller.
- **Carried weight**: vendored or generated copies, snapshot data, and
  dependencies nothing in the core imports anymore.

Minification is not a candidate category. Compressed-for-its-own-sake code
costs the next reader (human or agent) more tokens than it saves.

## Guardrails — protected areas

Keep these unchanged unless the user explicitly scopes them in. When in
doubt, carry them unchanged and list them in the report.

- **Public APIs**: exported names, signatures, CLI flags and commands,
  wire/disk formats, documented defaults, and user-visible messages.
- **Migrations and schema**: database migrations, serialized data shapes,
  and anything already persisted by users in the wild.
- **Generated code**: codegen output, lockfiles, vendored third-party code,
  and build products. Fix the generator or the input, never hand-edit output
  and call it simplification.
- **Legal notices**: license and copyright headers survive every move.
- **Security-sensitive paths**: authentication, authorization, input
  validation, sandboxing. Shrinking these needs explicit agreement and the
  relevant tests, not just a green suite.
- **Tests themselves**: never weakened, skipped, or re-baselined to pass a
  shrink. A test that legitimately changes moves with an agreed behavior
  change, and the change is called out.
- **Data files**: pure data (tables, fixtures, assets) is carried as-is; it
  is reported separately from code size either way.

## Failure modes

- **Green tests, drifted behavior.** Suites rarely pin error wording,
  ordering, or import-time side effects. Spot-check the core behavior
  directly, and treat "tests pass" as evidence, not proof, of equivalence.
- **False dead code.** Removal breaks only at runtime: a name fetched from a
  registry, a module loaded by configuration, a callback registered on
  import. Step 2 exists because this is the most common way a shrink looks
  safe and is not.
- **Flaky or environment-red baselines.** If the baseline itself is red, a
  green-after claim is meaningless. Report the baseline shape honestly and
  stop the equivalence claim there.
- **Shared-file attribution tricks.** When kept and removed behavior share
  files, per-feature savings are estimates. Report whole-repo before/after
  figures with the counting method; do not present estimates as exact.
- **Scope creep by repair.** Fixing a failure by touching untouched areas
  silently widens the pass. Repairs stay inside the agreed scope or the
  run stops and re-agrees.
- **Size recovered, readability lost.** One-liners, code-as-data, and
  collapsed structure that a reader must decode trade a small token win for
  a permanent comprehension tax. The diff checklist rejects these.
- **Performance silently regressed.** Smaller is not automatically faster.
  Where the project declares performance expectations, measure before and
  after; where it declares none, say the run measured behavior only.
- **The leftover that matters.** A candidate left unremoved because it is
  unverifiable is a correct outcome, not a failure. List it, with the
  missing check named, so a future pass can take it with evidence.

Engine: NVlabs/nanolize (Apache-2.0 © NVIDIA) — wrapper skill written in own words; nanolize itself is not vendored into AOS.
