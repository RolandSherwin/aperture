<p align="center">
  <img src="docs/logo.png" width="88" height="88" alt="Aperture logo" />
</p>

<h1 align="center">Aperture</h1>

<p align="center">
  <strong>Edit an AI answer in place: select a passage, pick an action, and only that passage is rewritten.</strong>
</p>

Aperture is a standalone toolkit, not a fork of any chat app. Select text in an assistant reply and a small handle appears just past the selection's end; click it, or press Alt+A, and a ring of actions (zoom in, condense, diagram, your own) opens on empty space near the text, never on the words you selected. The ring's own controls can make it open by itself, or only on the key. The request is sent as a normal message, and the reply replaces the passage inside the original turn.

## See it in 10 seconds

1. Run `npm install && npm run demo`. It plays a recorded conversation, so no backend or API key is needed.
2. Open the printed URL. Add `?trace=rewrite|batch|diagram` to pick a conversation, `?skin=lens|liquid|frost` to pick a ring, or `?play=scripted` to watch it run by itself.
3. Select text in the answer, click the handle at the end of the selection, then pick an action on the ring.

## Use it in T3 Code

`adapters/t3-custom-frontend` puts Aperture inside T3 Code's own web app, loaded as a **Custom Frontend**. Everything in T3 Code stays as it is (threads, composer, settings, theme); on assistant replies, selecting text opens Aperture's ring in place of T3 Code's selection toolbar, and the edit is sent through T3 Code's normal send path and lands in place.

It is built the way T3 Code documents custom frontends: from T3 Code's source at the tag matching your installed app (v0.1.16).

1. `npm install`
2. `npm run build:t3` fetches T3 Code v0.1.16, applies a 13-line patch, adds Aperture and runs T3 Code's own build into `build/t3-frontend`. The first run downloads about 2.8 GB and takes a few minutes.
3. In T3 Code choose **View → Use Custom Frontend…**, pick `build/t3-frontend`, then **Trust and Use**.

No T3 Code source is kept in this repository. Details are in [the adapter README](adapters/t3-custom-frontend/README.md).

## Use it anywhere else

| Path | What it is |
| --- | --- |
| `packages/core` | `@aperture/core`: pure TypeScript codec, projection, queue, ring storage and the typed eight-member `ApertureHostAdapter` contract. No React, DOM, host or storage imports. |
| `packages/ui` | `@aperture/ui`: React components, three optical ring skins (Machined Lens, Liquid Optics, Hairline Frost), a Shadow DOM mount, bundled CSS and `useAperture(adapter)`. |
| `adapters/t3-custom-frontend` | The T3 Code adapter: Aperture as one bundle, a small patch for T3 Code's web app, and a check that runs it in T3 Code. |
| `adapters/replay` | The real Aperture UI over a recorded conversation (`adapters/replay/traces/*.json`); `npm run demo` serves it. |

A host implements the eight members (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`); Aperture never imports from the host.

## Verify

```bash
npm run verify      # typecheck, builds of ui, the T3 bundle and the replay page, then unit, boundary and headless replay smoke tests
```

```bash
npm run check:t3    # after `npm run build:t3`: Aperture inside T3 Code's real server and web app
```

`check:t3` is the only proof that Aperture works in T3 Code. It starts T3 Code's own server on a throwaway data folder with a scripted agent as the provider, opens T3 Code's web app in headless Chromium, and selects text, edits in place, draws a diagram, switches the ring, sends a normal message, scrolls a long thread and reloads, all with a real mouse and under the content policy the desktop app applies to a custom frontend. Replies arrive a paragraph at a time, as T3 Code delivers them, and the check fails if an edit does not grow in place or shows as its own message at any moment. It does not cover the desktop app's own window or a real model.

Both browser checks drive a headless Chromium: put `chromium` or `google-chrome` on `PATH`, or set `CHROME=/path/to/chromium`.

`node scripts/capture.mjs <trace>` films a trace in scripted play to `build/<trace>.mp4`.
`uv run scripts/verify-motion.py --no-audio build/<trace>.mp4` checks the clip's format, length and motion.
`npm run hf -- render <name>` builds a launch-video composition from `video/<name>/` with HyperFrames to `build/video/<name>.mp4` (each composition's header names the footage it films first).
