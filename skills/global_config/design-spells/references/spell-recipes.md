# Spell Recipes

Twelve micro-interactions. Each follows the motion rules in SKILL.md: 140-300ms, ease-out, transform and opacity only, named properties, no bounce. Apply the budget too: at most 3 per screen, never on a reading flow.

Shared tokens (define once on `:root`):

```css
:root {
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --spell-fast: 140ms;
  --spell-base: 220ms;
}
```

Performance note for all recipes: only `transform` and `opacity` are composited. `background-color` and `border-color` changes are cheap paint and acceptable for state colors. Never animate `width`, `height`, `top`, `left` or `margin`.

---

## 1. Press feedback

- **When it earns its place:** a primary button or card must confirm the tap was received.
- **Timing:** 140ms, ease-out.

```css
.spell-press { transition: transform var(--spell-fast) var(--ease-out); }
.spell-press:active { transform: scale(0.97); }
@media (prefers-reduced-motion: reduce) {
  .spell-press { transition: none; }
  .spell-press:active { transform: none; opacity: 0.9; }
}
```

- **Reduced motion:** no scale; a small opacity dip keeps the feedback.
- **Performance:** transform only.

## 2. Link underline reveal

- **When:** an inline or nav link needs a hover and focus state that is clearly not a color-only change.
- **Timing:** 220ms, ease-out.

```css
.spell-link { position: relative; text-decoration: none; }
.spell-link::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: -2px;
  height: 2px; background: currentColor;
  transform: scaleX(0); transform-origin: right;
  transition: transform var(--spell-base) var(--ease-out);
}
.spell-link:hover::after, .spell-link:focus-visible::after {
  transform: scaleX(1); transform-origin: left;
}
@media (prefers-reduced-motion: reduce) { .spell-link::after { transition: none; } }
```

- **Reduced motion:** the underline appears at once.
- **Performance:** transform only; the pseudo-element is composited.

## 3. Switch thumb slide

- **When:** a binary setting needs a clear on/off movement.
- **Timing:** 220ms, ease-out. Hit area stays 44px even though the visual track is 44x24.

```css
.spell-switch { position: relative; width: 44px; height: 24px; border-radius: 999px; background: var(--track-off); }
.spell-switch::before {
  content: ""; position: absolute; top: 2px; left: 2px;
  width: 20px; height: 20px; border-radius: 50%; background: #fff;
  transition: transform var(--spell-base) var(--ease-out);
}
.spell-switch[aria-checked="true"] { background: var(--track-on); }
.spell-switch[aria-checked="true"]::before { transform: translateX(20px); }
@media (prefers-reduced-motion: reduce) { .spell-switch::before { transition: none; } }
```

- **Reduced motion:** the thumb jumps to its new position.
- **Performance:** thumb moves by transform.

## 4. Sliding tab indicator

- **When:** a tab set needs to show which tab is active and move between them.
- **Timing:** 220ms, ease-out. The ink is a fixed 100px bar scaled to the tab width, so no width is animated.

```css
.tablist { position: relative; }
.tab-ink {
  position: absolute; left: 0; bottom: 0; width: 100px; height: 2px;
  background: currentColor; transform-origin: 0 0;
  transition: transform var(--spell-base) var(--ease-out);
}
@media (prefers-reduced-motion: reduce) { .tab-ink { transition: none; } }
```

```js
const list = document.querySelector('.tablist');
const ink = list.querySelector('.tab-ink');
const place = (tab) => {
  ink.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth / 100})`;
};
list.addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (!tab) return;
  list.querySelectorAll('[role="tab"]').forEach((t) => t.setAttribute('aria-selected', t === tab));
  place(tab);
});
place(list.querySelector('[aria-selected="true"]'));
```

- **Reduced motion:** the ink jumps.
- **Performance:** one transform write per change; no layout reads inside the animation.

## 5. Disclosure chevron

- **When:** a native `details` or accordion needs a visible open state.
- **Timing:** 140ms, ease-out.

```css
.spell-chevron { transition: transform var(--spell-fast) var(--ease-out); }
details[open] > summary .spell-chevron { transform: rotate(180deg); }
@media (prefers-reduced-motion: reduce) { .spell-chevron { transition: none; } }
```

- **Reduced motion:** the chevron flips at once.
- **Performance:** rotate is compositor-only.

## 6. Content reveal on mount

- **When:** a first screen or result list appears after load. Stagger at most 3 items.
- **Timing:** 220ms per item, 40ms stagger, ease-out. Plays once.

```css
.spell-reveal {
  opacity: 0; transform: translateY(8px);
  animation: spell-in var(--spell-base) var(--ease-out) forwards;
  animation-delay: calc(var(--i, 0) * 40ms);
}
@keyframes spell-in { to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .spell-reveal { opacity: 1; transform: none; animation: none; }
}
```

Use as `<li class="spell-reveal" style="--i:0">`, with `--i` set to 0, 1, 2 for the first three items only.

- **Reduced motion:** items are visible immediately.
- **Performance:** transform and opacity; runs once.

## 7. Sheet or popover entrance

- **When:** a sheet, menu or popover opens over content and the user needs to see where it came from.
- **Timing:** 220ms, ease-out. A 12px rise and 0.98 start scale; no bounce.

```css
.spell-sheet {
  opacity: 0; transform: translateY(12px) scale(0.98);
  transition: opacity var(--spell-base) var(--ease-out), transform var(--spell-base) var(--ease-out);
}
.spell-sheet[data-open="true"] { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) {
  .spell-sheet { transform: none; transition: opacity var(--spell-fast) linear; }
}
```

- **Reduced motion:** a short opacity fade only.
- **Performance:** keep the element rendered and toggle `data-open`. Do not toggle `display`, or the transition never runs.

## 8. Copy confirmation swap

- **When:** a copy button must confirm success without a toast.
- **Timing:** 140ms, ease-out, reset after 1.5s.

```css
.spell-swap { display: grid; }
.spell-swap > * { grid-area: 1 / 1; transition: opacity var(--spell-fast) var(--ease-out), transform var(--spell-fast) var(--ease-out); }
.spell-swap .done { opacity: 0; transform: translateY(4px); }
.spell-swap[data-done="true"] .idle { opacity: 0; transform: translateY(-4px); }
.spell-swap[data-done="true"] .done { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) { .spell-swap > * { transition: none; transform: none !important; } }
```

```js
document.querySelectorAll('.spell-swap').forEach((btn) => {
  btn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(btn.dataset.copy);  // swap only after the write succeeds
    btn.dataset.done = 'true';
    setTimeout(() => (btn.dataset.done = 'false'), 1500);
  });
});
```

- **Reduced motion:** the label changes without movement.
- **Performance:** opacity and transform; the grid overlaps both labels so the button does not resize.

## 9. Number tick

- **When:** a live count (likes, cart items) changes and the user should notice the new value.
- **Timing:** 140ms out, 140ms back in, ease-out.

```css
.spell-tick { display: inline-block; transition: opacity var(--spell-fast) var(--ease-out), transform var(--spell-fast) var(--ease-out); }
.spell-tick.is-changing { opacity: 0.4; transform: translateY(-4px); }
@media (prefers-reduced-motion: reduce) { .spell-tick { transition: none; } }
```

```js
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
function tick(el, next) {
  if (reduced.matches) return (el.textContent = next);
  el.classList.add('is-changing');
  setTimeout(() => {
    el.textContent = next;
    el.classList.remove('is-changing');
  }, 140);
}
```

- **Reduced motion:** the value changes at once.
- **Performance:** transform and opacity on one inline element.

## 10. Success mark

- **When:** a save or submit completes and a check mark confirms it.
- **Timing:** 220ms, ease-out, from 0.8 scale. No overshoot.

```css
.spell-check {
  opacity: 0; transform: scale(0.8);
  transition: opacity var(--spell-base) var(--ease-out), transform var(--spell-base) var(--ease-out);
}
.spell-check.is-on { opacity: 1; transform: scale(1); }
@media (prefers-reduced-motion: reduce) {
  .spell-check { transform: none; transition: opacity var(--spell-fast) linear; }
}
```

- **Reduced motion:** a short fade only.
- **Performance:** transform and opacity; add the class once per completion.

## 11. Pointer magnet

- **When:** a single primary call to action on a large desktop screen. Use on at most one element per screen.
- **Timing:** 220ms return, ease-out. Maximum offset is 6px.

```css
[data-magnet] { transition: transform var(--spell-base) var(--ease-out); }
```

```js
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const motionOk = matchMedia('(prefers-reduced-motion: no-preference)');
if (fine.matches && motionOk.matches) {
  document.querySelectorAll('[data-magnet]').forEach((el) => {
    let box;
    el.addEventListener('pointerenter', () => (box = el.getBoundingClientRect()));
    el.addEventListener('pointermove', (e) => {
      const x = ((e.clientX - box.left) / box.width - 0.5) * 12;
      const y = ((e.clientY - box.top) / box.height - 0.5) * 12;
      el.style.transform = `translate(${x}px, ${y}px)`;
    });
    el.addEventListener('pointerleave', () => (el.style.transform = ''));
  });
}
```

- **Reduced motion and touch:** the handlers are never attached.
- **Performance:** the rect is read once on enter, not on every move, so no layout read runs per frame.

## 12. Busy indicator

- **When:** a real wait is in progress (a request, an upload). Stops when the wait ends. Never used as decoration.
- **Timing:** 900ms cycle, ease-in-out, infinite only while loading.

```css
.spell-busy { display: inline-flex; gap: 4px; }
.spell-busy i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: spell-busy 900ms ease-in-out infinite; }
.spell-busy i:nth-child(2) { animation-delay: 150ms; }
.spell-busy i:nth-child(3) { animation-delay: 300ms; }
@keyframes spell-busy {
  0%, 100% { opacity: 0.25; transform: translateY(0); }
  50% { opacity: 1; transform: translateY(-3px); }
}
@media (prefers-reduced-motion: reduce) {
  .spell-busy i { animation: none; opacity: 0.6; }
}
```

Pair with a visible text status ("Loading") in an `aria-live="polite"` region so the state does not depend on motion.

- **Reduced motion:** three static dots and the text status.
- **Performance:** transform and opacity; remove the element when the wait ends so the loop stops.
