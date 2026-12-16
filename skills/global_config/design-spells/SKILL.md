---
name: design-spells
description: "Use when adding curated micro-interactions, delightful animations, and subtle design details that add magic and personality to web and mobile apps."
category: design-ui-ux
risk: safe
source: community
date_added: "2026-03-07"
---

# Design Spells Skill

[Design Spells](https://www.designspells.com/) is a third-party collection of micro-interactions and design details. Use it for inspiration only. The recipes this skill relies on are in `references/spell-recipes.md` and do not need that site online.

## Context

Use this skill to make a finished UI feel crafted: a clear response to input, a small confirmation, a short entrance. The aim is a premium feel through restraint, not novelty.

## When to Use
Trigger this skill when:

- Polishing a finished feature with feedback states (press, toggle, copy, save, reveal).
- Replacing a plain default (hover, tab indicator, disclosure) with a tuned version.
- Adding a personality detail that has a clear job (see Budget).
- Looking to break away from generic, template-driven interaction.

## Execution Workflow

1. **Name the job**: what state change, success or location does the spell explain or confirm? No job, no spell.
2. **Pick a recipe**: choose from `references/spell-recipes.md` and adapt names and tokens to the project. For pointer-following, drag/inertia, canvas/WebGL surfaces or kinetic text that genuinely need physics, consult `references/components-physics.md` instead.
3. **Implement**: CSS first, transform and opacity only. Add JS only when the state needs it.
4. **Verify**: check the reduced-motion path, performance and the budget below.

## Motion Rules

- Duration 140-300ms (`--spell-fast` 140ms, `--spell-base` 220ms, ceiling 300ms). Ease-out: `cubic-bezier(0.2, 0, 0, 1)`.
- Animate `transform` and `opacity` only. Name the properties; never `transition: all`.
- No bounce, overshoot or elastic easing. No idle loops; a loop runs only while a real wait is in progress.
- Every spell ships a `prefers-reduced-motion: reduce` path: no movement, and the end state stays visible.

## Budget

- At most 3 spells per screen.
- Each spell must answer: "what does this explain or confirm?" If the answer is nothing, drop it.
- Never on primary reading flows (article body, long forms, tables, payment totals).
- Always provide a `prefers-reduced-motion` path.
- Verify by screenshot of the end state, or by a short recording for timing and motion, before calling it done.

## Strict Rules

- **Restraint Over Novelty**: the default is no spell. Standard components keep standard behavior unless a spell has a stated job.
- **No Gimmick Hovers**: no `hover:scale-105`, hover lift, wobble or rotation. Press feedback (scale 0.97) is the only allowed scale.
- **Delight, Don't Distract**: the detail must add to the experience, never block a task. It should feel expensive and deliberate.
- **Quality Execution**: a broken or janky spell is worse than none. Keep it GPU-composited and free of layout shift, and check it in a browser.

## Limitations
- Use this skill only when the task clearly matches the scope described above.
- Do not treat the output as a substitute for environment-specific validation, testing, or expert review.
- Stop and ask for clarification if required inputs, permissions, safety boundaries, or success criteria are missing.

## Hand-offs

- Pinned scroll stories (scroll-linked or pinned sections) belong to scroll-beat-kit. Do not build scroll choreography here.
- For scroll-driven spell selection (which scroll pattern fits a job), see `../scroll-beat-kit/references/scrolltide-patterns.md`.
- Brief, token and layout questions go to design-router before any spell is added.

## Core Process
1. Name the state the spell explains or confirms.
2. Apply a recipe with the motion rules above.
3. Check the budget: at most 3 per screen, none on reading flows.
4. Verify the reduced-motion path and the rendered result.

## Common Rationalizations
| Rationalization | Reality |
|---|---|
| The animation is too subtle to matter. | Then it has no job. A subtle spell still needs a clear reason to exist. |
| A simple color change is enough. | Often it is. Add motion only when it confirms or explains something. |
| Reduced motion can wait. | It is required. Every spell has a fallback that keeps the end state. |

## Red Flags
- A spell with no stated job.
- `transition: all`, bounce or overshoot easing, hover scale, or animating layout properties (width, height, top, left, margin).
- More than 3 spells on one screen, or any spell on a reading flow.
- No reduced-motion path, or a spell that causes jank or layout shift.

## Verification
- [ ] Each spell names the state it explains or confirms.
- [ ] At most 3 spells per screen; none on primary reading flows.
- [ ] Only `transform` and `opacity` animate; properties are named; durations are 140-300ms.
- [ ] `prefers-reduced-motion: reduce` path present: no movement, end state visible.
- [ ] Screenshot of the end state at 390px and 1440px, or a short recording checked for jank and layout shift.
