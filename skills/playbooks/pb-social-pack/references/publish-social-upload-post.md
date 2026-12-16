# Optional publish via Upload-Post

An opt-in final step for `pb-social-pack`: after the social pack is rendered,
checked, and handed off in `publish.md`, finished assets may — at the user's
explicit request — be published through the user's own Upload-Post account to
TikTok, Instagram, YouTube, LinkedIn, Facebook, X, Threads, Pinterest, or
Bluesky.

This is never part of the core flow. The core pack ends at the hand-off. If
the user never opted in, there is nothing to set up, probe, or fail.

> **Hard rules**
> - Opt-in only, never core. Publishing is skipped unless the user explicitly
>   asks for it for a specific batch.
> - One explicit human GO per publish batch, separate from the hand-off GO.
>   The GO covers only the exact assets, texts, platforms, and settings shown.
> - Keys are never printed, logged, pasted into chat, written into skill or
>   repo files, or committed. If a key value appears anywhere it should not,
>   stop and tell the user to rotate it in the provider dashboard.
> - This reference contains no code that reads, stores, or sends a key. It
>   describes the concept only; execution uses the user's own separately
>   configured tooling and account.

## Prerequisites

- The user's own Upload-Post account. Accounts for the chosen platforms are
  connected once by the user in the Upload-Post dashboard, grouped under a
  profile (for example, one profile per brand or client). The agent never
  creates accounts, connects social accounts, or creates keys.
- An API key the user created themselves in that dashboard, supplied only
  through an environment variable in the user's own shell or session:

```text
UPLOAD_POST_API_KEY=...
```

That line shows the variable name only — it carries no value, and no real
value ever belongs in this file, in the repo, in chat, or in a run log. A
profile-name variable may likewise exist in the user's environment; again,
name only, never a value in any file here. If the key is missing, stop the
optional step, point the user at their dashboard setup, and log the step as
skipped. Missing credentials never fail the core pack.
- Plan limits are the user's to check in the dashboard (some platforms and
  quotas differ by plan). The agent reports a plan refusal as-is; it does not
  work around it.

## Per-platform format notes

Paraphrased from the Upload-Post documentation:

- **TikTok** — vertical 9:16 clip; caption written as a hook with a few
  hashtags, not as a formal title. Privacy can be restricted, or the clip can
  be sent to drafts and published later from the app. AI-generated content
  can be self-disclosed.
- **Instagram** — Reels want vertical 9:16; Stories are the alternative form.
  Caption style as for TikTok. AI-generated content can be self-disclosed.
- **YouTube (including Shorts)** — Shorts want vertical 9:16; longer videos
  suit landscape. The title doubles as the caption elsewhere, so keep it at
  100 characters or fewer when YouTube is in the batch. A longer description,
  tags, a category, and a custom thumbnail are supported. Keep the safe
  default of private (or unlisted while reviewing) unless the user explicitly
  chooses public for this batch.
- **LinkedIn** — landscape explainers suit the feed; a longer description is
  supported, as is a custom thumbnail and posting as a company page where
  the account setup allows it.
- **Facebook** — landscape suits the feed; a longer description is supported,
  and a specific Page can be chosen where the account setup allows it.
- **X** — short caption-style text with the clip; AI-generated content can be
  self-disclosed.
- **Threads** — caption-style text with the clip, as for X.
- **Pinterest** — a longer description is supported, and a destination board
  is required; confirm the board choice with the user before publishing.
- **Bluesky** — caption-style text with the clip.

Scheduling, where the user's tooling supports it, is an explicit per-batch
choice with an IANA timezone — never a silent default.

## Pre-publish checklist

Run through this with the user before anything is sent:

- [ ] Every clip is the ffprobe-checked file from the pack — dimensions match
      the format asked for per platform (for example 9:16 for TikTok, Reels,
      and Shorts).
- [ ] Every claim in every post text is tagged to a fact in `facts.md`; no
      claim without a source. The captions and descriptions are shown to the
      user for editing before posting — publishing is public and hard to undo.
- [ ] Platform list is exactly what the user asked for, and a dry-run /
      preview check (where the user's tooling supports one) confirms the key
      is accepted and every intended platform is connected to the chosen
      profile. Platforms reported as not connected are dropped or connected
      by the user in the dashboard — never silently skipped.
- [ ] Privacy, scheduling, draft/unlisted, AI-disclosure, and any
      platform-specific destination (such as a Pinterest board or a company
      Page) are explicitly chosen, with safe defaults where nothing was
      chosen.
- [ ] The batch — assets, texts, platforms, settings — is shown in full, and
      the user types one explicit GO for this batch. The hand-off GO from the
      core flow does not cover publishing.
- [ ] The key is present only in the user's environment. Nothing in the
      batch, the log, or the report prints it.

## Failure handling

- **Report per platform, always.** Record one result line per platform —
  live URL or post identifier where returned, otherwise the stated reason —
  in the run log. A batch result is the sum of its per-platform results.
- **Partial publish stays partial.** If some platforms succeeded and others
  failed or were skipped, say exactly that. The succeeded posts are live;
  never re-send the whole batch blindly, which would duplicate the ones
  that worked.
- **Unconfirmed is not failed — and not sent again.** After a timeout, a
  dropped connection, or an unconfirmed acceptance, do not run the publish
  again: a new run is a new post. Use the provider's status lookup by the
  returned request or job identifier where available, wait, and report the
  state as unconfirmed until it resolves.
- **Skipped means not connected.** A skipped platform had no account under
  the chosen profile. The fix is in the dashboard, by the user, or the
  platform is dropped from the batch by agreement.
- **Auth, validation, plan, and quota refusals stop the batch.** A wrong or
  missing key, a bad title or platform setting, a missing required field, a
  plan that does not allow the platform, or a reached quota is reported
  verbatim (minus any key material) and fixed by the user — then a fresh GO
  is needed before any new attempt.
- **Drafts are not live.** A clip delivered to drafts or inboxes (for
  example TikTok drafts) is reported as such; it goes live only when the
  user publishes it in that app.
- **Expired connections** are reconnected by the user in the dashboard. Only
  the affected platform is ever re-attempted, and only after a fresh,
  explicit user GO for that platform.

## Attribution

Concept source: Upload-Post/claude-code-video-toolkit-upload-post (MIT © Upload-Post) — reimplemented in own words; no code copied.
