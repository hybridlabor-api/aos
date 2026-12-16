---
name: seed
description: >-
  Entry router for token-driven UI work with StyleSeed as token provider. Use for style seed, token seed, StyleSeed, or tokens.
category: design-ui-ux
user-invocable: true
---

# seed: token-driven UI work with StyleSeed

This skill is an entry router, not a design skill itself. It decides whether
a piece of token-driven UI work belongs to the StyleSeed token world or to
the DTCG-native token world, and then routes it to the one matching skill.
Use it when the request mentions StyleSeed, a style seed, or a token seed,
or when a tokens question has to land on one of the two token systems below.

## Hard rule: project tokens win

When a project already declares its own tokens, those tokens win over any
StyleSeed default. Brand tokens assert themselves; they are never silently
overridden by a vendored default. Map the StyleSeed role onto the project's
token, surface the mismatch in the output, and change the project's token
only when the user asks for that change.

## The two token worlds

**(a) StyleSeed (vendored, opt-in).** StyleSeed ships inside AOS as an
optional module under `vendor/styleseed`, not as part of the default
install. It is token-first: the `ui-tokens` skill defines the contract —
a master JSON token source under `tokens/`, CSS variables wired through
`css/theme.css` (typography support lives in the font and base CSS files),
semantic token names, and explicit dark-mode values for every color token.
JSON and CSS must stay in sync, and a token change means checking the
components that consume it, not just editing one file.

**(b) DTCG-native (default AOS world).** `godmode-ui-ux` requires all design
values to come from a DTCG-format `design-tokens.json`: oklch colors, an
8pt spacing grid, a Major Third typographic scale, spring motion presets,
and a nested radius scale. `design-matrix` fixes the same decisions as a
brand-neutral brief with semantic color roles (canvas, panel, ink, muted,
primary, accent, focus, status), light and dark values, type roles,
spacing/radius/elevation, and motion duration and easing tokens. Existing
CSS custom properties or Tailwind theme values are exported into that
format by the mapping in `godmode-ui-ux`'s dtcg-export reference.

## Mapping StyleSeed onto DTCG

- **Color roles:** keep the semantic role, not the shade — map each
  `ui-tokens` color role onto the same role in the DTCG `color` group,
  and carry its explicit dark-mode value across instead of dropping it.
- **Spacing scale:** map the `ui-tokens` spacing tokens onto the DTCG
  space/spacing dimension group (`space` in `dtcg-export.md`; the existing
  `design-tokens.json` spells it `spacing`) — follow the project's spelling.
- **Type ramp:** split typography the way DTCG does: font stacks into the
  `font` (`fontFamily`) group, size steps into `font-size`, keeping the
  project's scale ratio rather than inventing a new ramp.
- **Radius:** map `ui-tokens` radius tokens onto the DTCG `radius`
  dimension group; values outside the project's system scale stay out.
- **Motion and shadow:** the vendored `ui-tokens` skill lists color,
  shadow, radius, spacing, and typography tokens — no motion token group.
  Map shadow onto the DTCG `shadow` group, and define motion on the DTCG
  side (duration/cubic-bezier or the spring presets) without attributing
  it to StyleSeed.

For the row-by-row table behind these rules, see
`references/token-mapping.md`.

## Router table

| Task | Go to | One-line summary |
|---|---|---|
| Design tokens | `ui-tokens` | List, add, or update StyleSeed tokens, keeping JSON sources, CSS variables, and dark-mode values in sync. |
| New component | `ui-component` | Generate a new UI component following StyleSeed Toss conventions for structure, tokens, accessibility, and ergonomics. |
| New page / screen | `ui-page` | Scaffold a mobile-first page/screen from StyleSeed Toss layout patterns, section rhythm, and existing shell components. |
| Reusable section pattern | `ui-pattern` | Build reusable composed patterns (card sections, grids, lists, forms, chart wrappers) from StyleSeed Toss primitives. |
| Design-system compliance review | `ui-review` | Review UI code for StyleSeed design-system compliance, accessibility, mobile ergonomics, spacing discipline, and quality. |
| Heuristic audit | `ux-audit` | Audit screens against Nielsen's heuristics and mobile UX best practices in the StyleSeed Toss context. |
| Loading / empty / error / success states | `ux-feedback` | Add the loading, empty, error, and success feedback states StyleSeed components need to communicate properly. |
| Flows / progressive disclosure | `ux-flow` | Design user flows, progressive disclosure, and hub-and-spoke navigation with StyleSeed UX structure patterns. |

Hand over to the routed skill and stop there; this router does no token
work itself.

## Gating: StyleSeed must be installed first

StyleSeed is optional. If none of the vendored skills (`ui-tokens`,
`ui-component`, `ui-page`, `ui-pattern`, `ui-review`, `ux-audit`,
`ux-feedback`, `ux-flow`) is discoverable in the current session, the
module is not installed. Say so plainly instead of improvising tokens, and
point to the install: run `aos` and pick the optional StyleSeed module, or
install it non-interactively with `aos -y --modules=styleseed`. That copies
the vendored skills from `vendor/styleseed/skills/` into the harness skill
folders. Do not hand-copy them or invent a substitute token system.

---

StyleSeed skills vendored from bitjaru/styleseed (see THIRD_PARTY_NOTICES.md styleseed section) — router written in own words.
