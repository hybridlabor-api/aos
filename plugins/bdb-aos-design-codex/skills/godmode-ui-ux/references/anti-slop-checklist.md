# Anti-Slop Detect Checklist

Run this over a UI diff or a rendered page before presenting the work. It complements the rules in `anti-slop-rules.md`: the rules say what to avoid, this file says how to find it.

## How to run

1. Scope: list the changed UI files (`.tsx`, `.jsx`, `.vue`, `.svelte`, `.html`, `.css`, token files). For a page, also take one desktop and one 390px-wide screenshot.
2. Go item by item. Each item gets `PASS`, `FAIL`, or `N/A` with one line of evidence (file:line or screenshot region).
3. Brand rules: items marked *brand-suspended* are skipped when the project defines its own colors or fonts (see the precedence rules in `anti-slop-rules.md`). Structural items are always active.
4. Any `FAIL` is fixed or explicitly accepted by the user. Report the count, not the whole list.

Search with ripgrep (`rg`) when available; plain `grep -rn` works for the literal patterns.

## Checklist

### 1. Generic gradient hero (brand-suspended for color)
- **Grep:** `rg -n "bg-gradient-to|linear-gradient|radial-gradient" <changed files>`
- **Screenshot:** hero region has a decorative gradient background, a centered headline and two stacked buttons.
- **PASS:** gradient comes from a project token, or no gradient is used on the hero.
- **FAIL:** decorative gradient with no token source, or gradient plus centered hero at variance > 4.

### 2. Default font stack (brand-suspended for font)
- **Grep:** `rg -n "font-family|fontFamily|font-sans" <changed files>` and check that the named family is loaded (`@font-face`, a font link, or a package import).
- **Screenshot:** body text renders in Arial, Roboto, system-ui or Inter with no deliberate pairing.
- **PASS:** a declared family is loaded and used for body and headings.
- **FAIL:** only a system or fallback stack is declared, or the stack is unset.

### 3. Purple-on-white cliche (brand-suspended for color)
- **Grep:** `rg -in "#(7c3aed|8b5cf6|a855f7|6366f1|9333ea)|purple|indigo|violet" <changed files>`
- **Check:** look for `oklch(` values with hue between 260 and 310 used as accent or background.
- **Screenshot:** white or near-white page where the primary button, links and gradient share a violet or indigo accent.
- **PASS:** accent comes from the project palette, or the palette is neutral with one singular accent.
- **FAIL:** violet or indigo used as the default accent without a brand source.

### 4. Lorem-like or placeholder copy (structural, always active)
- **Grep:** `rg -in "lorem|ipsum|john doe|jane doe|jack su|sarah chan|acme|nexus|techcorp|smartflow" <changed files>`
- **Grep (buzzwords):** `rg -in "elevate|seamless|unleash|next-gen|empower|revolutionize|frictionless|supercharge|game-changer|tailored" <changed files>`
- **Grep (fake stats):** `rg -n "99\.9%|10,000\+|loved by" <changed files>`
- **PASS:** zero hits in rendered text (attributes and code comments do not count).
- **FAIL:** any hit in visible text. Replace with domain-specific copy, or ask the user for real content.

### 5. Uniform card grids (structural, always active)
- **Grep:** `rg -n "grid-cols-3|grid-cols-4|repeat\(3" <changed files>`, then open the matching component.
- **Screenshot:** a row of three or more cards with equal width, equal height, the same icon slot and the same title/body structure.
- **PASS:** bento, asymmetric or zig-zag layout, or the grid holds data that is not repeated cards.
- **FAIL:** three or more identical cards in one row.

### 6. Emoji as icons (structural, always active)
- **Grep:** `rg -n "[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]" <changed files>` (ripgrep syntax; on other grep versions use a literal emoji list).
- **Screenshot:** feature rows or buttons with an emoji in place of an icon.
- **PASS:** zero emoji in UI markup. Icons come from the project icon set (Phosphor, Radix, Lucide or the project's own).
- **FAIL:** any emoji used as a decorative or functional icon. Emoji inside user-authored content is N/A.

### 7. Inconsistent spacing scale (structural, always active)
- **Grep (arbitrary values):** `rg -n "\b(p|m|gap|space|px|py|mx|my|top|left|right|bottom|w|h)-\[" <changed files>`
- **Grep (raw px):** `rg -n "(padding|margin|gap):\s*[0-9]+px" <changed files>`
- **Check:** every value must belong to the token spacing scale (4, 8, 12, 16, 24, 32, 48, 64, 96 in `design-tokens.json`, or the project scale).
- **PASS:** no arbitrary values outside the scale.
- **FAIL:** a value that is off-scale and has no comment explaining the reason.

### 8. Missing focus states (structural, always active)
- **Grep:** `rg -n "outline-none|outline:\s*none|outline:\s*0" <changed files>`. Each hit needs a `focus-visible:` or `:focus-visible` replacement on the same element.
- **Screenshot / keyboard:** press Tab through the changed controls. Every focused control shows a ring or outline.
- **PASS:** every removed outline has a visible `focus-visible` replacement.
- **FAIL:** a focusable control with no visible focus indicator.

### 9. Low contrast (structural, always active)
- **Check:** for each text color and background pair in the changed components, compute the contrast ratio. Use the browser devtools contrast readout on the rendered page, or an axe-core run if the project already has it.
- **Screenshot:** grey secondary text on white, light text on images without an overlay.
- **PASS:** body text is at least 4.5:1, large text (24px, or 18.66px bold) at least 3:1, and non-text UI borders and icons at least 3:1 where they carry meaning.
- **FAIL:** any pair below these thresholds.

### 10. Missing loading, empty and error states (structural, always active)
- **Grep:** `rg -n "isLoading|loading|isError|error|data\.length|\.map\(" <changed data components>` and check each data view has a skeleton, empty and error branch.
- **Screenshot:** force the empty and error branches (empty fixture, failing request) and look at them.
- **PASS:** all three states exist and the empty and error states have a next action.
- **FAIL:** a data view that renders nothing, a spinner only, or a raw error string.

## Report line

`Anti-slop detect: 10 items, <P> pass, <F> fail, <N> n/a. Fails: <item numbers and file:line>.`
