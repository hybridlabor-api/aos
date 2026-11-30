---
name: gemini-frontend-design
description: "Design polished websites and web apps fitted to the brief, covering opening screen, color, type, imagery, motion and a screenshot check. Use for building or redesigning web UI."
category: design-ui-ux
risk: safe
license: Apache-2.0
source: "https://github.com/google-gemini/demolab/tree/main/skills/gemini-frontend-design"
date_added: "2026-11-30"
---

# Gemini Frontend Design

Give a web page one clear visual direction, a first screen that fits its purpose, and a finish that holds from top to bottom. Typography, proportion, color, imagery and motion carry the design. Decorative UI chrome does not.

## 1. Pick a direction from the brief

- If the user names a look (minimal, brutalist, editorial, playful), follow it fully.
- If the look is open, derive palette and layout from the subject's real materials, setting and audience.
- Avoid default reflexes: warm beige with rust, or dark slate with neon glow. Use them only when the brief asks for them.
- In an existing codebase, keep its framework and design tokens. In a new project, define theme tokens (CSS variables or the framework's theme layer) for background, surface, primary text, muted text (WCAG AA, 4.5:1) and one accent.

## 2. Typography limits

- At most 2 font families. Use one versatile sans, or one deliberate pairing.
- At most 3 font sizes for body content. Differentiate subheadings and labels by weight and color, not by extra sizes. The main heading and the brand wordmark are exempt.
- Use `tabular-nums` for numbers instead of a third monospace font, unless the product is a code or terminal tool.
- Body prose stays at one size, at most 65ch wide. Use sentence case for labels. No text below 13px above the fold.

## 3. Opening screen fits the format

- Content-first pages (news, docs, dashboards, tools, resumes, search results) open straight into the content or workspace. Do not put a marketing banner above it.
- Brand, product and event pages may use a bold hero: a large headline with at most two short supporting lines and one primary action. Do not split the hero into a half-width text column with a stat strip beneath.
- Headings start the section. No eyebrow labels, decorative badges, fake "live" markers or numbered prefixes unless the steps are a real sequence.

## 4. Imagery and motion

- Use an image-generation tool only if the harness actually has one. Generate one unique visual per item, match the aspect ratio of its container, and store it with a project-relative path.
- Without such a tool, use inline SVG, CSS or canvas graphics, or assets the user supplies. Never guess external image URLs or hard-code machine-local paths.
- Keep transitions short (about 140 to 240ms), ease-out, and limited to `transform`, `opacity` and `clip-path`. Name the properties explicitly; avoid `transition: all`.
- Skip idle loops. Honor `prefers-reduced-motion: reduce`.

## 5. Copy and controls

- Give each section at most one primary button. Use segmented controls, tabs, radios or selects for mode and filter choices, not rows of bordered buttons.
- Avoid cards nested in cards. Separate content with whitespace, thin dividers or a surface tint.
- Write direct, customer-facing copy that says what the product does. Skip filler words and manifesto lines. Keep user-supplied text verbatim.

## 6. Verify before delivery

1. Walk the checklist: opening format fits the page type, at most 2 font families, at most 3 body sizes, no decorative clutter, explicit transition properties, reduced-motion support.
2. If a browser or screenshot tool is available, serve the project locally so fonts and assets load. Capture the desktop opening view, a scrolled desktop section and a 390x844 mobile view. Inspect the images directly.
3. Check for single-line desktop navigation, no overlapping text, no clipped headings and no horizontal scroll on either viewport.
4. Fix what the screenshots show in one focused pass. If no screenshot tool exists, say that the visual check was not run.
