---
name: to-spec
description: "Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed."
category: engineering-method
source: "adapted from mattpocock/skills (MIT) — https://github.com/mattpocock/skills/tree/main/skills/engineering/to-spec"
disable-model-invocation: true
---

This skill takes the current conversation context and codebase understanding and produces a spec. Do NOT interview the user; just synthesize what you already know.

Default destination: a markdown file `production_artifacts/spec-<slug>.md`. Publish it as a GitHub issue (`gh issue create`) only when the user asks for it and says it is OK, since that is outward-facing. The spec then feeds the Architect step of `/fabric`.

## Process

1. Explore the repo to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary throughout the spec, and respect any ADRs in the area you're touching.

2. Sketch out the seams at which you're going to test the feature. Existing seams should be preferred to new ones. Use the highest seam possible. If new seams are needed, propose them at the highest point you can. The fewer seams across the codebase, the better - the ideal number is one.

Check with the user that these seams match their expectations.

3. Write the spec using the template below. Do not invent content the conversation did not settle: leave the section empty and flag it under Further Notes as open, then save it (or, on request, publish it to the issue tracker with the `ready-for-agent` triage label from the `triage` skill, no further triage).

## Plan review

Before treating the spec as approved, open it in the Plan Canvas for visual review:

1. Give the top-level heading a stable ID, e.g. `## Spec Name {#spec-name}`.
2. Run `aos-plan-canvas open production_artifacts/spec-<slug>.md`.
3. Run `aos-plan-canvas await production_artifacts/spec-<slug>.md` and wait for the human verdict.
4. Proceed only after an `approve` verdict.

*(If running in OpenCode, always print the Canvas URL in chat.)*

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## User Stories

A LONG, numbered list of user stories. Each user story should be in the format of:

1. As an <actor>, I want a <feature>, so that <benefit>

<user-story-example>
1. As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
</user-story-example>

This list of user stories should be extremely extensive and cover all aspects of the feature.

## Implementation Decisions

A list of implementation decisions that were made. This can include:

- The modules that will be built/modified
- The interfaces of those modules that will be modified
- Technical clarifications from the developer
- Architectural decisions
- Schema changes
- API contracts
- Specific interactions

Do NOT include specific file paths or code snippets. They may end up being outdated very quickly.

Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

## Testing Decisions

A list of testing decisions that were made. Include:

- A description of what makes a good test (only test external behavior, not implementation details)
- Which modules will be tested
- Prior art for the tests (i.e. similar types of tests in the codebase)

## Out of Scope (non-goals)

Bulleted list of what this spec explicitly does NOT solve. Quote the user's own words where you have them rather than softening them. Naming non-goals stops scope creep during build and review.

## Success Criteria

Bulleted, each one measurable, with how it will be checked:

- SC-1: <observable outcome> - <how it is measured or verified>

Without a check, a criterion is a wish; reviewers and test writers need something they can fail.

## Risks and Mitigations

- <Risk> - <mitigation, or "accepted" with the reason>

Only risks the conversation actually surfaced; do not pad the list.

## Modules Touched

The modules or areas the change will affect, named specifically. If you cannot name them, explore the repo first. A list that amounts to "everything" means the spec is too big: go back and split it.

## Further Notes

Any further notes about the feature.

</spec-template>
