---
description: "Design entry point: routes a design request to the matching design skill and follows its flow."
---

Invoke the skill `design-router` with the user's request as its input: $ARGUMENTS

Follow the flow that the router returns, step by step, in order.
Use the skills it names (design-matrix, creative-direction, godmode-ui-ux, apple-design-rules, scroll-beat-kit, design-spells) only where the router sends you.
Run the router's verification step before you report the design as done.
If $ARGUMENTS is empty, ask the user one question: what is being designed (screen, page, motion or brand)?
