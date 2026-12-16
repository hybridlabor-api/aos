---
name: design-router
description: >-
  Route design work to 1 to 3 matching design skills by direction. Use when the user asks about design, UI, look and feel, which design skill, or landing page design.
category: design-ui-ux
---

# `design-router`: which design skill fits this direction?

This router does no design itself. It maps the user's direction to at most three design skills, in order, and hands over. For skills outside design, use `ask-tim` or `find-skill`.

## Direction table

Pick the row that matches what the user wants. Invoke the skills in the listed order.

| The user wants | Invoke (in order) | Why in one line |
|---|---|---|
| New product look from scratch | `creative-direction` → `godmode-ui-ux` | Finds the idea first, then the design system rules |
| Landing page | `pb-landing-page` → `gemini-frontend-design` | Playbook builds and launches; the design skill fits the opening screen |
| Conversion or onboarding flow | `ux-persuasion-engineer` | Choice architecture and friction audit for a flow |
| Scroll story / pinned beats | `scroll-beat-kit` → `bdbdesignpro` | Beat structure first, then scroll effects and motion tokens |
| Motion and micro-interactions | `design-spells` → `bdbdesignpro` | Small delight details with a motion budget first, then motion tokens and engines (the external `motion` skill helps if installed) |
| Design tokens / DTCG / Tailwind | `godmode-ui-ux` → `tailwind-patterns` | DTCG token rules, then Tailwind v4 token architecture |
| Component library / shadcn | `shadcn` → `bdb-ui-library` | Add or customise shadcn components, then check the library for existing parts |
| Check an existing UI for slop and accessibility | `godmode-ui-ux` → `ui-ux-pro-max` | Anti-slop review first, then broad UX and colour review |
| Apple-style clarity rules | `apple-design-rules` | Clarity and hierarchy rules, one skill is enough |
| 3D on the web | `threejs-skills` or `spline-3d-integration` | WebGL code or an embedded Spline scene; pick one |
| Poster / banner / fixed canvas | `editable-design` | Fixed-canvas output with HTML and PNG |
| Redesign one running app | `pb-redesign-app` → `senior-frontend` | Audit and token pass first, then component fixes |
| Quick clickable mock for feedback | `live-preview-canvas` | Local HTML mock with a feedback layer |
| Frontend architecture and performance | `frontend-dev-guidelines` → `senior-frontend` | Standards first, then React and Next.js details |

No row fits: say "no matching design skill" and offer the closest row, or `find-skill`.

## Standard flow

Use this order for any non-trivial design task. Skip a step only when the user already has its output.

1. **Matrix and brief**: `design-matrix` (goals, audience, constraints). Fallback when it is missing: `creative-direction`.
2. **Tokens**: colours, type, spacing, motion as DTCG tokens (`godmode-ui-ux`).
3. **Layout and components**: `senior-frontend`, `shadcn`, `tailwind-patterns` or `bdb-ui-library`, as the table says.
4. **Motion**: `design-spells`, `bdbdesignpro`, `scroll-beat-kit` for pinned stories, only where the brief asks for motion.
5. **Verification by screenshot**: check the result at **390px** and **1440px** width. Both must work with no horizontal page scroll and a 16px side gutter on phone width.
6. **Finish gate**: after the build, run the browser consistency check and copy lint in `references/finish-gate.md`; handoff waits for its PASS (or a recorded waiver) and links the screenshots per width.

## Rules

- Pick at most **3 skills** per task. Say why each one is chosen, in one line.
- Ask **at most one question**, and make it multiple choice, for example:
  - **A.** Landing page
  - **B.** Full app screens
  - **C.** Poster or banner
- Skills stay brand-neutral. Never prescribe a brand, logo, colours or BDB-first routing. Take brand values from the user's brief or from their own design system.
- Never install anything. If a routed skill is not installed, name it and say so; the user decides whether to install it.
- If two rows match equally, ask the one-question multiple choice instead of guessing.
- Do not read more of a skill than the step needs. Load only the chosen skills.

## Example

User: "Make the landing page look more premium, and check it on phone."

- Row: landing page → `pb-landing-page` and `gemini-frontend-design`.
- Add `godmode-ui-ux` for the anti-slop check, which makes three.
- Flow: brief, tokens, layout, then screenshots at 390px and 1440px.
