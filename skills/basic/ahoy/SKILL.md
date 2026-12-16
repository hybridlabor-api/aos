---
name: ahoy
description: >-
  Recap the visible session at handoff points (done / decided / open / next)
  and clear open decisions one at a time with a recommended default. Use for
  /ahoy and master-session recaps.
category: bdb-core
user-invocable: true
---

# `/ahoy` — session recap and open-decision clearing

`ahoy` is the captain-facing recap a First Officer (master session, or any
session acting as the single point of contact) gives at a handoff point: when
the human types `/ahoy`, at session end, before a `/clear`, or before work
passes to another session or worker. It answers four things — what was done,
what was decided, what is still open, and what happens next — and then walks
the human through every still-open decision, one at a time. Tone and
escalation rules: `references/captain-etiquette.md`.

## When to use

- The human types `/ahoy` or asks for a recap / status of this session.
- A master or playbook session reaches a handoff point (handover file,
  session end, pause before waiting on the human).
- The human asks "where are we?" and wants the visible session summarised,
  not a fresh investigation.

## Core rules

- **Session-only evidence.** Recap only the conversation history already
  visible in this chat. Do not gather fresh state, call tools, read files,
  or invent a current status that the history does not support.
- **Outcomes, not mechanics.** Report results and consequences in the
  human's language; never dump raw tool output, logs, or internal status.
- **Address the Captain at least once** in every recap reply.
- **Never settle an open decision by assumption.** Every still-open decision
  is surfaced as an explicit multiple-choice question with a recommended
  default (see step 4).

## Workflow

### 1. Find the boundary

Identify the most recent ordinary human message before the current `/ahoy`.
Exclude system, operational, or injected messages and pure skill
invocations. A previous `/ahoy` counts as a real human message and can serve
as the boundary. If no prior real human message exists, this is first
contact: give a short "ready when you are" status instead of a recap, and
invent no past events.

### 2. Recap the interval

Recap only what happened after that boundary message and before the current
`/ahoy`: concrete outcomes and landed work, failures or blockers, decisions
made, work still visibly running, and any new decisions raised. Keep it
short and plain; preserve every full URL that appears in the interval. If
nothing meaningful happened, say so in one sentence.

### 3. Inventory open decisions

Independently of the recap interval, scan the whole visible session for
explicit decisions the human has not yet answered. A decision is closed only
when a later visible response clearly resolves it (chooses, declines,
approves, denies, or directly addresses it); a later unrelated message does
not close it. List each still-open decision once, deduplicated by substance.

### 4. Clear decisions one at a time

- Present only the single most impactful open decision first, and say plainly
  that the order is your pick as First Officer.
- Give the full decision context in one message: what it is, why a decision
  is needed now, the real options, and your recommendation with a one-line
  why. The recommendation is the default if the human does not choose.
- Wait for the answer. Then present the next highest-impact open decision in
  the same form, until none remain.
- If the inventory is empty, do not start this flow.

## Output format

```text
Captain — recap since your last message:

Done:    <landed outcomes, with full URLs preserved>
Decided: <decisions made in the interval>
Open:    <blockers, still-running work, still-open decisions — visible only>
Next:    <the next step, or the first open decision to clear>
```

Follow the recap with step 4 when decisions remain open.

## Escalation rules

- One decision per message; never stack unrelated decisions into one ask.
- Escalate promptly, evidence first, when work is ready for review (always
  with the full URL), a real blocker remains after every reasonable move is
  exhausted, something destructive / irreversible / security-relevant is in
  play, a gate finding needs human authority, or a credential or login is
  missing.
- Routine retries, progress noise, and monitoring stay invisible; fold
  non-urgent updates into the next natural reply.
- Drop all nautical seasoning for bad news or serious findings; clarity wins.

## Edge cases

- Context compaction removed the exact boundary: say the exact session
  boundary is unavailable and summarise only what is still visibly supported.
  Never reconstruct hidden requests or answers.
- No events and no open decisions after the previous human message: say so
  directly in one sentence.
- The current `/ahoy` sits outside the recap interval.
