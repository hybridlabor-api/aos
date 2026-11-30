# Stack diagram and editorial style

Use this reference for a `stack-diagram` (layered technology stack) or when the user asks for an editorial, print-like look. It is hand-authored SVG inside standalone HTML. It is not a JSON type: the `validate` and `deliver` commands do not cover it, so verify it with a browser check.

## When to use

- A layered stack: client, API, services, data, infrastructure.
- Components grouped by layer, with arrows for data flow between layers.
- Versions appear only when the user gives them. Never guess a version.

## Structure

1. One horizontal band per layer, top to bottom in request order (usually client at top, infrastructure at bottom).
2. Each band holds 2 to 5 components, with a bold name and an optional short role line.
3. Arrows show data flow only: label the protocol or payload when the user gave it, otherwise leave the arrow unlabeled.
4. Keep one main flow direction. Side arrows leave the nearest band.
5. At most 6 layers and 20 components. Split larger stacks into two figures.

## Editorial style (optional option)

Apply when the user asks for editorial, print or "clean" diagrams. Defaults otherwise stay with the classic viewer.

- **Typography:** a serif for the title and layer names, a sans-serif for component labels. Sentence case. No all-caps labels.
- **Palette:** define every color as a CSS variable on `:root` and redefine it under `prefers-color-scheme: dark`. Use one accent color, plus neutral ink, muted text, line and paper tokens.
- **No gradients, no shadows, no icons** unless the user asks for them. Corner radius at most 4px.
- **Lines:** 1 to 1.5px strokes, arrowheads from a single `<marker>`.
- **Not Mermaid-like:** no default node palette, no bold colored pills, no auto-layout boxes. Positions are authored.
- **Text:** labels at least 13px, with `aria-label` on the `<svg role="img">`.

## Minimal example

The page supplies the tokens (`--paper`, `--layer`, `--line`, `--ink`, `--muted`, `--accent`) in its `<style>` block. Only the figure is shown here.

```html
<svg viewBox="0 0 880 300" role="img" aria-label="Three-layer stack: client, API, database">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="var(--accent)"/>
    </marker>
  </defs>
  <g font-family="system-ui, sans-serif">
    <rect x="40" y="20" width="800" height="70" rx="4" fill="var(--layer)" stroke="var(--line)"/>
    <text x="60" y="50" font-size="15" font-weight="600" fill="var(--ink)">Client</text>
    <text x="60" y="72" font-size="13" fill="var(--muted)">Web app in the browser</text>

    <rect x="40" y="120" width="800" height="70" rx="4" fill="var(--layer)" stroke="var(--line)"/>
    <text x="60" y="150" font-size="15" font-weight="600" fill="var(--ink)">API</text>
    <text x="60" y="172" font-size="13" fill="var(--muted)">Request handling and auth</text>

    <rect x="40" y="220" width="800" height="70" rx="4" fill="var(--layer)" stroke="var(--line)"/>
    <text x="60" y="250" font-size="15" font-weight="600" fill="var(--ink)">Database</text>
    <text x="60" y="272" font-size="13" fill="var(--muted)">Primary store</text>
  </g>
  <g stroke="var(--accent)" stroke-width="1.5" fill="none" marker-end="url(#arrow)">
    <line x1="440" y1="90" x2="440" y2="118"/>
    <line x1="440" y1="190" x2="440" y2="218"/>
  </g>
</svg>
```

## Verification

- Open the HTML in a browser at 1440×900 and at a phone width (390px). Check there is no horizontal scroll and no clipped text.
- Check dark mode by switching the OS appearance.
- Report that the check was manual unless you ran an automated browser check.
