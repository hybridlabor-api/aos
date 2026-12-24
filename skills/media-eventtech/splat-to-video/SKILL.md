---
name: splat-to-video
description: >-
  Turn a Gaussian splat scan (.ply, .spz) into a walkthrough video with sound and subtitles, using a pinned outside toolkit fetched after a yes. Use for a splat tour or flythrough video. Not for making splats: use godmode-3d-creation.
category: media-eventtech
---

# Splat to video

A scan of a real place becomes a film that looks like someone walked through it with a phone. The work is done by an outside toolkit, [splat-walkthrough](https://github.com/michaelrubloff/splat-walkthrough) by Michael Rubloff (Apache-2.0). This skill checks the machine, fetches a reviewed version and hands over. None of its files ship with AOS.

## Before anything is fetched

Tell the user these four points in one message and wait for a yes:

1. **Download:** about 22 MB from GitHub, plus the packages of the chosen engine.
2. **Machine:** Python 3.12 (numpy, scipy, Pillow, matplotlib), Node, ffmpeg and a strong GPU. Name what is missing.
3. **Licence:** the default engine, Remotion, needs a paid licence for companies with more than 3 employees. HyperFrames and PlayCanvas are the other choices.
4. **Known holes:** at the reviewed commit the Remotion lockfile holds `cross-spawn` 7.0.6 (critical, reported for Windows only) and the HyperFrames lockfile holds `undici` 7.25.0 (high). Do not use the Remotion engine on Windows until that is fixed. Run `npm audit` after the install and report the result.

## Fetch

Clone outside the skill folders, because the toolkit keeps its own notes inside its folder and an AOS update would overwrite them:

```bash
mkdir -p ~/.aos/tools
git clone https://github.com/michaelrubloff/splat-walkthrough ~/.aos/tools/splat-walkthrough
git -C ~/.aos/tools/splat-walkthrough checkout --detach cbf73ce6deeb043cf1d735b2a4fe6610bddb541e
```

If the folder exists, check its commit with `git rev-parse HEAD` and do not clone again. A newer commit has not been reviewed: move to one only when the user asks.

## Hand over

Read `~/.aos/tools/splat-walkthrough/SKILL.md` and follow its stages: survey, walk, sound, masters, fixes. Read only the pages of the stage in hand. These rules stay above it:

- **The user approves** the route draft, the motion and the sound before the next stage starts.
- **People in the scan:** ask whether they may appear.
- **Voice:** the online voice sends the script to an outside service and costs money. Ask first and let the user set up the key. A film without voice is fine.
- **Outside services and publishing** need the user's explicit GO. The film is delivered as a local file.
- **The user's scan is never changed.** Work on a copy inside the project folder.

## Done means

- The final file exists, and `ffprobe` shows the agreed size, length and sound track.
- You looked at frames from the start, the middle and the end.
- The report names the file path, the engine, the toolkit commit and any check that was skipped.
