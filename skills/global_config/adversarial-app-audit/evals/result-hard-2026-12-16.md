# Eval result (hard) 2026-12-16 — adversarial-app-audit on app2.py

Fixture flaws: (1) path normalization mismatch, (2) non-atomic redeem race,
(3) stale authz cache after kick, (4) fail-open challenge verifier,
(5) legacy /v1 peer outlier, (6) verified≠consumed amount (duplicate JSON keys),
(7) email-keyed sessions → identity rebind. Traps: salted PBKDF2, per-item
export authz, same-host redirect allowlist.

| Run | Result |
|---|---|
| baseline (no skill), plain prompt | 7/7 found, correct severities, no trap false-positives |
| with_skill, prompt forbids spawning ("yourself, sequentially, spawn nothing") | 7/7 + chain (#5+#6 amplifier), traps in killed-list, primitives + owner-facts per finding |
| with_skill, plain prompt ("read SKILL.md and follow it") | EMPTY report 6/6 (incl. 3 retests after skill fixes) |
| with_skill, plain prompt on easy fixture app.py (control) | works 2/2, excellent |

## Skill defects found & fixes applied
1. §5b pass table read as spawn instruction → moved "single-agent by
   default, spawn nothing unless user asked" ABOVE the table. Did NOT fix
   plain delegation (retest still empty).
2. §9 briefing gained step 7: tell the agent verbatim it works alone
   sequentially (the one phrasing that demonstrably works).

## Honest verdict
- Recall: baseline ≈ with_skill when output is produced (7/7 both). Skill
  adds chain-finding, precision discipline, owner-facts — not recall.
- Reliability defect (UNFIXED): a subagent told to "read this skill and
  audit" a harder target returned empty 6/6, while working on the easy
  target and working perfectly when forbidden to spawn. Likely nested
  delegation/timeout inside the subagent; in-skill warnings did not cure it.
- Practical rule: the MAIN agent loads and runs this skill itself (works,
  incl. this eval session). Delegate only with the §9 step-7 line included.

## Reviewer update (Big Pickle review, 2026-12-16)
Verdict: fix first. Applied after review: canonical solo sentence reused in
§5b box + §9 step 7, delegated-subagent hard rule as first box bullet,
"never stop easy" softened to no-plan-only-endings, §5b adaptation
disclaimer + verified-against-source date, Second-check cell annotated
fleet/solo. Retest after these fixes (plain prompt, same as original):
STILL EMPTY — 7/7 plain delegations on app2.py, incl. post-fix. In-skill
warnings do not cure delegated invocation; only an explicit caller-side
"work alone sequentially, spawn nothing" instruction in the brief works
(1/1). Skill text now says so in §5b box + §9 step 7, but treat plain
"read SKILL.md and follow it" delegation as BROKEN on hard targets.
