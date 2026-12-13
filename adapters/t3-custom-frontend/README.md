# Aperture for T3 Code

Aperture inside T3 Code's own web app, loaded in the desktop app through **View → Use Custom Frontend…**. T3 Code keeps its sidebar, composer, settings and theme. On assistant replies, selecting text opens Aperture's ring in place of T3 Code's selection toolbar.

T3 Code's custom frontends are built from T3 Code's source at the tag matching the installed app, so that is what this does. Nothing of T3 Code is kept in this repository: a script fetches it, applies a small patch and builds it.

## Install

1. Check **About T3 Code**. This adapter is pinned to v0.1.16 (`t3/pin.json`).
2. From the repository root:

   ```sh
   npm install
   npm run build:t3
   ```

   The first run clones T3 Code into `build/t3code` and installs its dependencies (about 2.5 GB, a few minutes); later runs reuse it. The result is `build/t3-frontend`, with `index.html` at its root.

3. In T3 Code open **View → Use Custom Frontend…** (on Windows and Linux, tap **Alt** to show the menu), paste the full path to `build/t3-frontend` or choose **Browse…**, then **Trust and Use**. A custom frontend runs with your desktop permissions, so only trust a build you made from source you have read.

To go back: **View → Restore Bundled Frontend**.

## What changes in T3 Code

- `t3/t3code-v0.1.16.patch` touches two files of T3 Code's web app, 13 lines added and 16 removed. `TimelineAssistantRows.tsx` marks each assistant message as an Aperture turn with an empty slot beside its text. `MessagesTimeline.tsx` mounts Aperture where T3 Code's selection toolbar was and leaves edit requests and their replies out of the timeline, because Aperture shows them inside the turn they edit.
- `t3/ApertureTimeline.tsx` is copied into T3 Code's web app. It hands T3 Code's timeline to Aperture and sends an edit request through the timeline's own send path, as an ordinary user message.
- `src/entry.ts` is built into one self-contained bundle (`npm run build:t3-bundle`) that the glue file imports. It carries its own React, styles and Mermaid, so T3 Code's build needs nothing new.

T3 Code's cite, side-chat and read-from-here actions on selected reply text are not available while this frontend is on, because the ring takes the selection.

## Prove it

```sh
npm run check:t3
```

It starts T3 Code's own server from `build/t3code` on a throwaway data folder, registers `check/agent.mjs` (a scripted agent with no model, network or login) as the provider, opens T3 Code's web app in headless Chromium and drives it the way a person does with a busy agent: select, ring, an edit asked mid-turn that runs in its own side chat and lands in place, two edits at once, each merged back into the main chat, an edit whose agent errors (the passage stays as it was and says so in one line), a Research note under its passage, a heading and a list item lighting their scope, an undone note that is never merged, the settings panel's layout, ring skin, trigger, a long thread scrolled back, reload. Screenshots land in `build/t3-check`.

The page runs under the content policy the desktop app applies to a custom frontend, and selections are real mouse drags, one of them across a reply Aperture has already edited. Replies arrive a paragraph at a time, T3 Code's default, and the check fails if an edit does not grow in place or shows as its own message at any moment.

It does not cover the desktop app's window (the build is served by T3 Code's server, not at `t3code://app`) or a real model's replies.

## Moving to a new T3 Code version

Change `tag` and `commit` in `t3/pin.json`, run `npm run build:t3`, and if the patch no longer applies, redo its hunks against the new files and save it under the new tag's name. Then `npm run check:t3`.

## Licence

T3 Code is MIT licensed; its notice is in `t3/LICENSE.t3code` and is copied into every build. The patch quotes a few lines of T3 Code as context under that licence.
