# The checklist

The job description covers every object. The checklist covers one picture. Write it before the first line of code: what does this picture stand on, in numbered lines a reader could check against it?

## Rules for writing one

- **10 to 12 lines.** Fewer misses features; more turns into a spec nobody grades.
- **Order:** silhouette and view first, then the signature feature, then materials, then the accent colour, then density.
- **Every vague word gets a number.** "Thin" became "0.15 to 0.25 of the leg's thickness" after thin bristles came back as quills.
- **Write "never" next to the default you are fighting.** "Clear glass, never a solid white shell." Without it the glass turns into one more white shell.
- **Proportions in numbers, measured off the picture.** Height, head and jaw as shares of the body length.
- **The last line is always density:** the dark share against the reference.

## Template

```
1. Silhouette and view: [the shape, what it stands or floats on, the hero angle]. Proportions measured off the picture: [height / length, head / length, limb or jaw / length].
2. The signature feature: [the one thing a viewer remembers: open jaws, a glass head, a raised tail]. [Size in numbers.]
3. [The second feature.] NEVER [the default that kills it].
4. Plates: separate curved plates in 3 sizes with gaps over the mechanism. Never one smooth shell.
5. Eyes: [size, lens, ring].
6. [Glass or open section]: what shows through it, in counts.
7. Limbs or fins: [how many, their pose, their membranes or bristles, with thickness in numbers].
8. Small parts: rivets, hoses, pistons in every gap.
9. Green only as accents: [exactly where]. No dots sprinkled over shells.
10. At 900 px wide it reads as dense as the approved still.
11. Dark share at least 0.8 of the reference's ([the reference's number]).
```

## Where the example went

The shipped example object (the wasp in `sims/wasp-shared`) has no checklist in this skill. Write your own from the template above, one checklist per object. Lines with measured numbers and explicit "NEVER" defaults are the ones that held up in past rounds (see [LESSONS.md](LESSONS.md)).
