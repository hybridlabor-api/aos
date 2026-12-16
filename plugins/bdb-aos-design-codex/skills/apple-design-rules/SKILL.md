---
name: apple-design-rules
description: "Calm, native, precise UI rules for web and app screens. Use when: Apple style, HIG, clean native feel, iOS design rules. Use when a UI should feel calm and precise."
category: design-ui-ux
trigger: ["Apple style", "HIG", "clean native feel", "iOS design rules"]
---

# Apple-style design rules

Original rules inspired by the interface principles Apple publishes for its platforms. Not a copy of any Apple document. For the source, read the Apple Human Interface Guidelines yourself.

## When to use

- A web or app UI should feel calm, native and precise.
- The product is utility-first: settings, dashboards, forms, lists, tools, booking, media players.
- A reviewer asks for "clean", "native feel", "iOS-like" or "less noisy".

## Numbers

Every numeric value below is marked with † : commonly cited, unverified against the current guidelines. Check before you rely on one.

## The 10 rules

**1. Clarity: one primary action per view.**
Content and the single main action come first. Secondary options go behind a disclosure control (progressive disclosure).
- Check (grep): count elements with the primary-button class per screen; more than one is a flag.
- Check (screenshot): name the main action within three seconds of looking.
- Before: a card with four equal blue buttons. After: one filled button, the rest as text links under "More options".

**2. Deference: chrome recedes behind content.**
Bars, toolbars and panels use neutral tones and thin dividers. They never compete with the content they frame.
- Check (screenshot): the content area is the largest region with the strongest contrast; no gradient or heavy shadow sits behind text.
- Before: a saturated header bar over a list. After: a translucent or neutral bar; the list carries the color.

**3. Hierarchy through type weight and size, not boxes.**
Separate levels with size, weight and spacing. Reserve borders and cards for true groupings.
- Check (grep): count `border` and `box-shadow` declarations in the component; a plain text list wrapped in a card per row is a flag.
- Before: each settings row in its own bordered card. After: one grouped list with a section title in semibold and hairline dividers.

**4. A small type scale on the system font.**
Use the platform's default sans-serif stack and a fixed scale of about five to seven steps. Body text around 16px† on the web and 17pt† on iOS.
- Check (grep): list distinct `font-size` values; more than seven is a flag.
- Before: 11, 13, 14, 15, 17, 19, 22, 26 px in one screen. After: 13, 15, 17, 22, 28 px, one step per role.

**5. Generous whitespace on a spacing grid.**
Spacing comes from one scale, commonly an 8-point grid†. Let sections breathe; do not fill every gap.
- Check (grep): list padding and margin values; odd values such as 13px or 7px in a component are a flag.
- Before: 12px here, 10px there, 18px elsewhere. After: 8, 16, 24, 32 used consistently.

**6. Consistent alignment: one leading edge per group.**
Items in a group share one left edge and one margin. Labels align with their controls.
- Check (screenshot): draw a vertical guide on the leading edge of each group; any item off the line is a flag.
- Before: a form whose labels step in and out by a few pixels. After: all labels and fields on one edge.

**7. Restrained color: neutrals plus one accent.**
Use a neutral ramp for surfaces and text. One accent hue marks what is interactive or selected. Semantic colors (error, success) appear only for state. Dark mode gets its own designed palette, not an inverted light one.
- Check (grep): count distinct accent hues in the screen's tokens; more than one non-semantic accent is a flag. Check dark tokens are defined separately from light tokens.
- Before: five brand colors across one screen. After: gray surfaces, one blue accent, red only on errors.

**8. Touch targets and native controls.**
Interactive targets on touch measure at least 44pt† on a side, including the hit area around small icons. Respect safe areas (notch, home indicator, system bars). Where the platform has a native control (switch, segmented control, date picker), use it instead of a custom lookalike.
- Check (grep): search for icon-only buttons with fixed sizes under 44; check that fixed bars use safe-area insets.
- Before: a 20px close icon with no padding. After: the same icon inside a 44px hit area.

**9. Readable contrast and scalable text.**
Body text meets at least a 4.5:1 contrast ratio† (WCAG AA). Layouts keep working when the user raises the system text size; avoid fixed heights on text containers.
- Check (screenshot or tool): run a contrast checker on text and background token pairs; set the browser or system text size to a large value and look for clipped or overlapping labels.
- Before: light gray text (2:1) on white. After: a neutral with at least 4.5:1 on the surface.

**10. Motion explains cause and effect; feedback is immediate.**
Animation shows where something came from or went to. Direct manipulation (drag, swipe) makes the object follow the pointer or finger. Acknowledge every tap within about 100 ms†. Keep most transitions short, roughly 200 to 300 ms†. Honor reduced motion: replace movement with a fade or an instant change.
- Check (grep): every `transition` or `animation` has a `prefers-reduced-motion` alternative; durations above 500 ms† on routine actions are a flag.
- Before: a panel slides in from nowhere over 800 ms. After: the panel grows from the button that opened it in 250 ms, and a fade replaces it under reduced motion.

## When NOT to apply

- Brand-led, expressive or editorial work (campaign pages, portfolios, launch sites, posters): the brand voice may need to break these rules on purpose. Hand over to `design-router` or `godmode-ui-ux`.
- Playful or decorative micro-interactions: `design-spells`.
- Choosing a visual system from scratch (tokens, palettes, component families): `design-matrix`.
- Do not force native iOS controls into a web product that must look like its own brand.

## Hand-offs (plain text, no links)

- `design-matrix`: picks the visual system and token set before these rules are applied.
- `godmode-ui-ux`: lead for brand-led frontend design and anti-slop checks.
- `design-spells`: adds delight after the base layout passes these rules.
- `design-router`: routes a request to the right design skill when the fit is unclear.
