---
name: aos-validate
description: "Validate an idea before building: problem, audience, competitors, riskiest assumptions, cheapest test, go or no-go. Use when: validate idea, is this worth building, pitch check, competitors."
category: business-ops
trigger: ["validate idea", "is this worth building", "pitch check", "competitors"]
---

# /aos-validate

Validate an idea before any build work. Output: one-screen verdict with a go / no-go and a next step. Market and demand only; design questions go to `grill-me`.

## Modes

| Mode | What it does | Output |
|------|--------------|--------|
| `idea` | Problem and audience check, riskiest assumptions, cheapest test | Verdict block |
| `pitch` | Same as `idea`, plus checks the pitch text: claim, proof, ask | Verdict block + pitch gaps |
| `full` | `idea` + `pitch` + `competitors`, then optional hand-off to plan-canvas | Verdict block + competitor table + plan hand-off offer |
| `competitors` | Lists existing solutions, their gap, and why users would switch | Competitor table |

Default when no mode is given: `idea`.

## Steps per mode

**idea**
1. Ask at most 3 questions (see Rules): the problem in one sentence, who has it, what they do today.
2. Problem check: is the pain frequent, costly, and already felt by the audience? Mark each as `known` (user-given) or `unverified`.
3. Audience check: name one reachable segment; reject "everyone".
4. List 3 riskiest assumptions (demand, willingness to pay, reachability, feasibility).
5. Propose the cheapest test per top risk (landing page with signup, 5 interviews, manual service, pre-order). Name cost and time.
6. Verdict: go, go-with-test, or no-go. Write the next step.

**pitch**
1. Read the pitch text the user gives (or ask for it).
2. Check: one clear claim, the audience named, evidence for the claim, a concrete ask.
3. Mark each missing element as a gap.
4. Run `idea` steps 2 to 6 on the pitch's claim.

**competitors**
1. Ask for the category or 2 example products if none given.
2. Search the web if the harness offers web search; otherwise list only what the user supplies and mark the rest `unverified`.
3. For each competitor: what it does, price if known, who it serves, the gap it leaves.
4. Name the switching reason for the audience, or state that none was found.

**full**
1. Run `idea`, then `pitch` if a pitch exists, then `competitors`.
2. Merge the risks into one list, max 3 in the verdict.
3. Offer hand-off to plan-canvas for the chosen next step (see Hand-off).

## Output format

```
VERDICT: GO | GO-WITH-TEST | NO-GO
Idea: <one line>
Problem: known | unverified — <one line>
Audience: <one segment>

Top 3 risks
1. <risk> — <unverified or evidence>
2. <risk>
3. <risk>

Cheapest test: <what, cost, time, pass criterion>
Decision needed: <one short multiple-choice question>
```

## Rules

- Mark every fact you did not read in a source as `unverified`.
- Never invent market size, prices, growth rates, or user counts. Ask for them or mark them unverified.
- Ask at most 3 questions before starting. Ask only what blocks the verdict.
- Decisions go to the user as short multiple choice, never a prose list of questions.
- Stay on market and demand. Do not grill architecture or UI; hand those to `grill-me` or `bdbrainstorm`.
- No paid services. Web search only if the harness already has it.
- A NO-GO needs a reason tied to a named risk, not a general feeling.

## Hand-off

- **plan-canvas**: a `GO` or `GO-WITH-TEST` in `full` mode opens the chosen test as a plan on the canvas.
- **grill-me**: when the verdict is go but the design is unclear.
- **bdbrainstorm**: when the user wants ideation before validation.
- **pb-offer**: only after a validated idea turns into a client offer.
