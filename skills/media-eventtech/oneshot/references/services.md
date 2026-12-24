# Paid services: the person decides

The skill can make a whole film in code for free. Real-looking pictures, moving shots, a voice and a song come from services the user may have. Two things are always theirs: **which services may be used** and **how much may be spent**.

## The one question, at the pitch

List only what this film would use:

> To make this the way I pitched it I would use:
> - **Pictures** (<service>): about N pictures, <price or "in your plan">
> - **Moving shots** (<service>): N clips, about X credits
> - **Voice** (<service>): one narration, about X credits
> - **Music** (<service>): one song, <price or "in your plan">
> Total about X. Which of these are OK to use, and is there a cap?

- The user answers per service. A "no" switches it off for the whole film.
- A cap is a hard stop. Anything over the agreed plan is a new question.
- Quote the real price, read just before asking. Never from memory.
- First check what is already connected: a connector in the session, a logged-in browser tab, a key the user set. Name it, so they see what they already pay for.
- Never ask for a password or a card, and never drive a site whose terms forbid automated use.
- Files sent to a service leave this computer. Say which files (photos of people, unreleased product shots) and get a yes for them.

## For every service, the other way

| The film needs | With a service | Without it |
|---|---|---|
| Real-looking pictures | an image model (`real-shots.md`, Pictures) | the user's own tool from prompts you write, their own photos, or an illustrated look in code |
| Moving shots | a video model on the few shots people look at (`real-shots.md`, Moving shots) | the pictures move in code: about 7 of 10 for a film meant to feel filmed |
| A voice | a speech service, picked by ear (`voice.md`) | the user records the lines, or words on screen with music (`words.md`) |
| Music | a song service (`audio.md`) | composed in code, fitted to the length (`music-engine.md`), or a track the user owns |
| Sound effects | rarely needed | made in code (`scripts/sfx.mjs`) |

Say in one line what each "without" costs the film. Do not present the free way as worse when it is the better look.

## Read the model before the first clip

Limits, sizes and prices change in weeks. Read them live and say in one line what you read: shortest and longest clip, native sizes, what a start picture needs, how many jobs run at once. When a model is new to you, render one clip on the hardest shot first and look at it at the size it plays.

Some plans meter downloads apart from generating. Read both numbers. With no downloads left, tell the user the exact title and length of each take, and they fetch the files. Measure each file (`scripts/songmap.py`) and choose by fit.

## The ledger

Keep `spend.md` in the project from the first paid call, one line per call, written when it is made:

| When | Service | What for | Price read | Balance after |
|---|---|---|---|---|

- After each batch say what was spent and what is left of the cap.
- A call that timed out may have started: read the job history and the balance before sending it again.
- On delivery give the total, also for a free pool.

## Order of spending

Story and pictures first. Show the cut with still pictures. Movement, the costly part, comes last and once per shot. Spend where the viewer looks first and longest: the opening, then the product, then faces.
