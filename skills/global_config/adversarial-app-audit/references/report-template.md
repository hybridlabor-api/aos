# Final report template (owner handoff)

Every run ends with this report — a decision-maker's handoff, the way a review
email reads: lead with the verdict, back every claim with a number and a
`file:line`, no wall of text. Two artifacts:

1. **`REPORT.md`** — the full technical report (this template).
2. **Handoff summary** — a short, skimmable version for the person who owns the
   app but did not run the audit (the "email to the maintainer"). Reuse the
   headline, the stat tiles, and the ranked list; drop the reproduction detail.

Keep both honest: what ran, what did not, and the gaps. A scoped pass is
partial coverage — say so, never imply "the rest is fine".

---

## REPORT.md structure

```
# <App> — Adversarial Audit (<date>)

## Verdict
<2–3 sentences: is it safe to run under load? what is the single worst path?
what is the one thing to fix first?>

## Coverage honesty
- Reviewed: <units/files/surfaces that got a full read>
- Perspectives: context pass <model> · blind pass <model> (agreements/conflicts)
- Not run: <pass> (<reason>), <pass> (<reason>)
- Code that the checkout does not hold: <shallow clone / LFS pointers / sparse>

## Numbers at a glance
| Metric | Value |
|---|---|
| Worst measured impact | e.g. "998 conns in 59s → process dead" |
| Hot-path fan-out | e.g. "recv ≈ sent × 21" |
| Largest source file | e.g. "main.ts 14,604 lines" |
| any / console.log (server) | e.g. "288 / 214" |
| Confirmed findings | N (crit C / high H / med M / low L) |
| Needs validation | K (owner must check) |

## Findings (ranked, weakest attacker first)
### 1. <Title> — <critical|high|medium|low> · <confirmed|needs_validation>
- Attack: who sends what → code path → damage (2–4 concrete sentences)
- Where: server/index.ts:4010, server/haus.ts:685
- Proof: <numbers from the run, e.g. "20 guests, 1 sender, 100 ms → 54 lage, recv≈54×21">
- Fix: the invariant to enforce, at the last trusted decision point (one line)
- Found by: <context pass | blind pass | both>

## Code structure & maintainability
- Monoliths: <file:lines>, module seams that already exist, split target (300–600 lines)
- Type/log hygiene: any count, console.log count, ts-ignore/eslint-disable count
- Structural bottlenecks (not cosmetic): <single thread, sync DB, O(N) fan-out, SPOF …>
- Verdict: tuning vs. restructuring — which the numbers demand

## Server settings & deployment (needs_validation unless owner-confirmed)
- Resource limits (cgroup memory/FD/CPU), restart policy, supervisor scope
- Edge: CDN/WAF in front, origin lockdown, CSP, rate limits, bot protection
- Each item: the exact missing fact and the safe owner/local check that resolves it

## Primitives
Real weaknesses that need a second defect to harm — what each gives, what it still needs.

## Killed hypotheses
One line per candidate you disproved (secure-by-design parts named explicitly,
so the next auditor does not re-walk them).

## Facts for the owners
Questions only deployment or out-of-repo code can answer — each with the exact
missing fact. No severity on these.
```

## Turn findings into tracker issues

One issue per fixable cause (not per symptom), each with: symptom, evidence
numbers, code refs, and **acceptance criteria** a fixer can verify.
