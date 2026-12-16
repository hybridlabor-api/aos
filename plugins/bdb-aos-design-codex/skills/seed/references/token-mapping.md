# StyleSeed → DTCG token mapping

Rows are grounded in the vendored `ui-tokens` skill, which names five
token groups it can add: **color, shadow, radius, spacing, typography**.
The DTCG equivalents come from `godmode-ui-ux` (`design-tokens.json` and
`references/dtcg-export.md`) and the token sections of `design-matrix`.
No token names are invented here: where a project already uses a name,
that name wins and the mapping only pairs the groups up.

| StyleSeed / `ui-tokens` concept | DTCG equivalent | Notes |
|---|---|---|
| Color token — master JSON under `tokens/`, CSS variable in `css/theme.css`, semantic name, explicit dark-mode value | `color` group, `$type: color` (`dtcg-export.md`: `--color-*` / `theme.colors`) | Map by semantic role, not by shade. `godmode-ui-ux` values are `oklch(...)`; `design-matrix` section 3 fixes the roles canvas, panel, ink, muted, primary, accent, focus, status with light and dark values. Carry the dark-mode value across; do not collapse light/dark or drop dark. `ui-review` flags hardcoded hex where semantic tokens exist. |
| Shadow token | `shadow` group, `$type: shadow` (`dtcg-export.md`: `--shadow-*` / `theme.boxShadow`) | `godmode-ui-ux` `design-tokens.json` carries multi-layer `shadow.sm/md/lg` examples; `design-matrix` pairs shadow with its three elevation levels. `ui-review` flags improvised shadow values outside the tokenized set. |
| Radius token | `radius` group, `$type: dimension` (`dtcg-export.md`: `--radius-*` / `theme.borderRadius`) | `godmode-ui-ux` uses a nested scale (6, 12, 16, 24, 40, plus `full` in `design-tokens.json`). `ui-review` flags arbitrary radius choices outside the system scale. |
| Spacing token | `space` group, `$type: dimension` (`dtcg-export.md`: `--space-*` / `theme.spacing`) | Spelling differs between AOS sources: `dtcg-export.md` writes `space`, the existing `design-tokens.json` writes `spacing`. Follow the project's existing group spelling; never rename silently. `godmode-ui-ux` spacing is an 8pt grid (4, 8, 12, 16, 24, 32, 48, 64, 96). |
| Typography token — font/base CSS typography support alongside the JSON + `css/theme.css` split | Two DTCG groups: `font`, `$type: fontFamily`, and `font-size`, `$type: dimension` (`dtcg-export.md`: `--font-*` / `theme.fontFamily`, `--text-*` / `theme.fontSize`) | Map family stacks and size steps as separate groups. `godmode-ui-ux` carries `typography.font-display/font-body/font-mono` plus a Major Third scale ratio (1.25); `design-matrix` section 5 uses display/UI/mono roles. Keep the project's ratio and roles. |

## Cross-cutting `ui-tokens` rules

- **Semantic names first.** `ui-tokens` says to prefer semantic names over
  descriptive ones, add semantic intent instead of one-off brand shades,
  and extend existing scales before inventing new tokens. On the DTCG
  side that means a role name in the group path, with aliases written as
  `{path.to.token}` instead of copied raw values (`dtcg-export.md` step 4).
- **JSON ↔ CSS sync.** `ui-tokens` keeps the JSON source and the CSS
  variables in sync and verifies dark-mode values explicitly. The DTCG
  export keeps source units untouched and places `tokens.json` next to
  the source file (`dtcg-export.md` steps 5–6). A mapping that updates
  only one side is incomplete on either system.
- **Downstream check.** `ui-tokens` requires auditing components that
  consume a changed token. The mapping does not retire that check: after
  mapping, grep for stale usages before calling the token migrated.

## Not found in `ui-tokens`

Motion is not a token group in the vendored `ui-tokens` skill — it lists
color, shadow, radius, spacing, and typography only. The DTCG side does
have motion (`dtcg-export.md`: `motion` group with `duration` /
`cubicBezier`; `godmode-ui-ux`: spring presets plus duration tokens;
`design-matrix` section 8: duration and easing tokens). If a project
needs motion tokens, define them on the DTCG side; do not attribute a
motion token group to StyleSeed.
