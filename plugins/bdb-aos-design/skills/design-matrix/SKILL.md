---
name: design-matrix
description: "Design matrix: a brand-neutral UI brief (tokens, contrast, states, motion, voice, checks) made before building UI. Use when a design matrix or design system brief is needed before building UI."
category: design-ui-ux
---

# design-matrix

One sheet that fixes every visual and voice decision before any UI is built. The standard template is `assets/design-matrix-template.html`: one standalone file, works offline, light and dark through CSS variables, placeholder values only.

## When to use

- Before building any screen, component set, landing page or app shell.
- When a project has no written design system, or the existing one is undocumented.
- When a later step (build, review, copy) needs one source of truth for tokens and voice.
- Not for a one-off style tweak inside an approved matrix: edit the matrix first, then the code.

## Matrix sections (in order)

0. **Header**: product name, scope, status (`draft` or `approved`), date, version, open items.
1. **Mark**: primary lockup on light and dark ground, clear-space rule, minimum size, six misuse tiles.
2. **Principles and decisions**: three principles, each with a do and a don't. These are the decision rows.
3. **Colour tokens**: semantic tokens (canvas, panel, ink, muted, primary, accent, focus, status) with light and dark values and use.
4. **Contrast audit**: computed ratio per text and UI pair, light and dark, pass or fail.
5. **Typography**: display, UI and mono roles; a sample per role at the scale in use.
6. **Space, radius, elevation**: spacing scale, radius hierarchy, three elevation levels, responsive minimums.
7. **Component states**: buttons, inputs, switches, cards in default, hover, focus, active, disabled, loading, error.
8. **Motion**: duration and easing tokens, the one signature motion, its triggers, reduced-motion behaviour.
9. **Voice and copy**: per context (onboarding, progress, error, call to action) a DO and a DON'T example.
10. **Implementation map**: where tokens are defined, what is generated, which components read them.
11. **Checklists**: WCAG 2.2 AA and craft acceptance criteria.

## Process

1. **Interview in at most 3 questions**, asked together, multiple choice where possible:
   - Q1: Which surfaces (web, desktop, mobile, landing page) and what the product does in one sentence.
   - Q2: Mood in 2-3 words, plus one reference to follow and one to avoid.
   - Q3: Existing assets: brand colours, fonts, logo files, or none (then propose values).
   Unknowns stay as `open` in the header. Do not ask more.
2. **Fill the matrix** top to bottom from the template. Propose a value for every placeholder the user did not supply and mark it `proposed`.
3. **Compute contrast** for every pair in section 4 with the WCAG 2.x relative-luminance formula. A failing pair is fixed or its use is removed before approval.
4. **Hand over for approval.** Status stays `draft` until the user approves; then set `approved` and the date.

## How later steps use it

- **Build** reads tokens, states and motion from the matrix. No colour, size, radius or duration may appear in code that the matrix does not define.
- **Review** checks the built UI against sections 3, 4, 6, 7, 9 and 11.
- **Copy** follows section 9. New copy needs a matching row or a reviewed exception.
- **Changes** start in the matrix. A token change updates the matrix, then the token source, then the components.

## Rule

Nothing is built until the matrix exists and its status is `approved`. A `draft` may be reviewed and discussed, not built from. An approved matrix with an unresolved `<placeholder>` or an `open` contrast row is not approved.

## Verification checklist

- [ ] All sections 0-11 are present in order; a section that does not apply says `n/a` with the reason.
- [ ] No `<placeholder>` text remains in an approved matrix.
- [ ] Every text and UI pair in section 4 has a computed ratio in light and dark and meets its required ratio.
- [ ] Every colour in section 3 has a light and a dark value; no raw hex appears in components.
- [ ] Each principle in section 2 has a do and a don't, and build decisions cite a principle.
- [ ] Section 6 shows all seven states on light and dark ground, with a visible focus ring and 44px targets.
- [ ] Section 7 lists every motion with its trigger, and reduced motion stops or shortens each one.
- [ ] Section 9 gives a DO and a DON'T for each context in section 8.
- [ ] The template opens offline: no external fonts, scripts or images.
- [ ] Light and dark both render from the same CSS variables; no colour is set outside `:root` or the theme classes.
- [ ] Built UI passed the `design-router` finish gate (see that skill's finish-gate reference): browser screenshots at desktop and mobile widths plus a copy lint, recorded with PASS/FAIL and evidence links.
