# Aperture

**Edit an AI answer in place: select a passage, pick an action, and only that passage is rewritten.**

Aperture is a standalone toolkit, not a fork of any chat app. Select text in an assistant reply and a ring of actions (zoom in, condense, diagram, your own) appears. The request is sent as a normal message, and the reply replaces the passage inside the original turn.

## See it in 10 seconds

1. Run `npm install && npm run demo`. It plays a recorded conversation, so no backend or API key is needed.
2. Open the printed URL. Add `?trace=rewrite|batch|diagram` to pick a conversation, `?skin=default|halo|lens|orbit|micro` to pick a ring, or `?play=scripted` to watch it run by itself.
3. Select text in the answer, then pick an action on the ring.

## Use it in T3 Code

`adapters/t3-custom-frontend` is Aperture as a T3 Code **Custom Frontend**. It lists your threads, shows a thread, and sends edit requests to T3 over its WebSocket RPC, so the edit lands in place without leaving the page. Diagrams render inline with Mermaid.

It needs T3 Code v0.1.16-nightly or newer. Run `npm install && npm run build:t3`, then in T3 Code choose **View → Use Custom Frontend…** and pick `adapters/t3-custom-frontend/dist`, then **Trust and Use**. Details are in [the adapter README](adapters/t3-custom-frontend/README.md).

## Use it anywhere else

| Path | What it is |
| --- | --- |
| `packages/core` | `@aperture/core`: pure TypeScript codec, projection, queue, ring storage and the typed eight-member `ApertureHostAdapter` contract. No React, DOM, host or storage imports. |
| `packages/ui` | `@aperture/ui`: React components, five ring skins, a Shadow DOM mount, bundled CSS and `useAperture(adapter)`. |
| `adapters/t3-custom-frontend` | The T3 Code adapter built on the two packages. |
| `adapters/replay` | The real Aperture UI over a recorded conversation (`adapters/replay/traces/*.json`); `npm run demo` serves it. |

A host implements the eight members (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`); Aperture never imports from the host.

## Verify

```bash
npm run verify      # typecheck, builds of ui and both adapters, then unit, boundary and headless replay smoke tests
```

The replay smoke tests drive a headless Chromium: put `chromium` or `google-chrome` on `PATH`, or set `CHROME=/path/to/chromium`.

`node scripts/capture.mjs <trace>` films a trace in scripted play to `build/<trace>.mp4`.
`uv run scripts/verify-motion.py --no-audio build/<trace>.mp4` checks the clip's format, length and motion.
`npm run hf -- render <name>` builds a launch-video composition from `video/<name>/` with HyperFrames to `build/video/<name>.mp4` (each composition's header names the footage it films first).
