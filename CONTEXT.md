# Aperture

Aperture is a toolkit for editing an AI answer in place: you select a passage, pick an action, and only that passage is rewritten. It ships as two packages that any chat host can mount through one adapter, plus two hosts: T3 Code and a recorded replay.

## Vision & Non-Negotiables

- **What it IS:** A standalone toolkit that edits one passage of an AI answer in place and leaves the rest of the answer as it was.
- **Who it's for:** People reading AI answers in a chat product who want to change one part without regenerating the whole reply. T3 Code is the first host.
- **North Star:** Select a passage, pick an action, and only that passage changes.
- **Non-Negotiables (NEVER):** A fork of a chat app (it is a standalone product). Card soup, dashboard chrome, exposed level buttons or a mockup feel. Rewriting history: turns are append-only, and an edit is a new prompt and reply that fold into the turn they edit. An import from a host: a host implements the eight-member Host adapter and nothing else. Anything private in the repo.

## Layers

- **Core** (`packages/core/`, `@aperture/core`): the turn model, codec, projection, queue and ring config as pure TypeScript. It imports only its own files and uses no DOM, React, host or storage global (`packages/core/src/boundary.test.ts`).
- **UI** (`packages/ui/`, `@aperture/ui`): React components, ring skins, the Shadow DOM mount and the shared DOM host. It calls Core, React and lucide, and nothing else (`tests/boundary.test.ts`).
- **Adapters** (`adapters/`): one host each. They call Core and UI only through the package entry points, never a file inside a package (`tests/boundary.test.ts`).
- **Tooling** (`scripts/`, `tests/`): builds, browser driving, video gates and the cross-layer tests. Tooling can call any layer, and no layer calls it.

## Language

### The answer and the edit

**Turn**:
One message in a host's conversation, with role `user`, `assistant` or `activity`. `packages/core/src/types.ts:105`
_Avoid_: message, entry

**Selection**:
Text the user has selected inside one assistant turn: the text, its offsets, the surrounding context and an optional viewport anchor. `packages/core/src/types.ts:87`
_Avoid_: highlight, range

**Petal**:
One action on the Ring: a label, an icon, a prompt, a mode (`replace`, `attach` or `sideChat`) and a scope (`selection` or `section`). `packages/core/src/types.ts:32`
_Avoid_: button, command

**Action**:
How a Petal is stored in the Ring config: a built-in petal with optional overrides, or a custom one. `packages/core/src/ringStorage.ts:34`
_Avoid_: custom petal, preset

**Ring**:
The radial menu of Petals that opens beside a Selection. `packages/ui/src/ApertureActionRing.tsx:16`
_Avoid_: menu, toolbar, popover

**Ring config**:
The stored list of Actions, plus shortcuts and the chosen Skin. `packages/core/src/ringStorage.ts:52`
_Avoid_: settings

**Skin**:
One of five looks for the Ring (`default`, `halo`, `lens`, `orbit`, `micro`). It changes how the Ring looks, never what it does. `packages/ui/src/skins/types.ts:12`
_Avoid_: theme

**In-place edit**:
A user turn whose first line is an Aperture marker naming the target turn, the cited span, the mode and the op, followed by the quoted passage and the instruction. `packages/core/src/codec.ts:58`
_Avoid_: patch, inline edit

**Marker**:
The `<!-- aperture:v2 … -->` comment that makes a user turn an In-place edit. `packages/core/src/codec.ts:36`
_Avoid_: tag, header

**Batch**:
One user turn that carries several In-place edits, each with its own item marker, and whose reply answers each edit in its own `aperture:out` block. `packages/core/src/codec.ts:164`
_Avoid_: bulk edit

**Queue**:
The edits staged for one conversation and not yet sent. Sending it produces a single In-place edit or one Batch. `packages/core/src/queue.ts:13`
_Avoid_: cart, pending list

**Citation**:
The quoted passage in front of an instruction. A host can format it and read it back, and the default is a Markdown blockquote. `packages/core/src/blockquoteCitation.ts:4`
_Avoid_: quote block

**Projection**:
The conversation as Aperture shows it: the In-place edit turns and their replies hidden, and each one attached as an Effect on the turn it targets. `packages/core/src/projection.ts:48`
_Avoid_: view model, derived thread

**Effect**:
One In-place edit folded into its target turn: the cited span, the reply text so far, and whether it is streaming or undone. `packages/core/src/projection.ts:25`
_Avoid_: change, diff

### The host seam

**Host adapter**:
The eight members a host implements (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`). It is the only way Aperture reaches a host. `packages/core/src/adapter.ts:36`
_Avoid_: integration, plugin, bridge

**Turn overlay**:
A host-owned slot beside one turn, where Aperture renders the edited turn and can hide the host's own copy. `packages/core/src/adapter.ts:25`
_Avoid_: portal

**Turn feed**:
The live list of turns a DOM chat page shows, which the DOM host subscribes to. `packages/ui/src/domHost.ts:14`
_Avoid_: stream, store

**DOM host**:
A Host adapter for any DOM chat page, built from a Turn feed, a send function and a key store. `packages/ui/src/domHost.ts:85`
_Avoid_: generic adapter

**Host colours**:
The five colours a host gives Aperture: `--aperture-host-ink`, `-surface`, `-accent`, `-signal` and `-danger`. Unset, ink and surface are the page's `CanvasText` and `Canvas` under its `color-scheme`, accent is `#3b82f6`, signal `#ff4b1f` and danger `#dc2626`. Every Aperture colour, the Skins included, is mixed from them. Mermaid diagrams get ink, surface and accent resolved to hex, as Mermaid's `themeVariables`. `packages/ui/src/styles.css:86`
_Avoid_: theme, dark mode, palette

### Replay

**Replay trace**:
A recorded conversation: its opening turns, the Exchanges recorded against it, and a timed script. `adapters/replay/src/trace.ts:37`
_Avoid_: fixture, recording, demo data

**Exchange**:
One prompt the Ring sent while recording, with the reply chunks that came back and the time each chunk arrived. `adapters/replay/src/trace.ts:19`
_Avoid_: pair, mock response

**Scripted play**:
A run of the trace's script (select, click a Petal or the queue's send button, deselect, end) on timers. The page root reports the run in `data-replay`. `adapters/replay/src/scriptedPlay.ts:83`
_Avoid_: autoplay, tour

**Replay gap**:
A prompt the trace has no Exchange for. The error carries the whole prompt so it can be recorded. `adapters/replay/src/replayFeed.ts:14`
_Avoid_: miss, unrecorded error

**Hook**:
A trace filmed through the hook stage (`node scripts/capture.mjs <trace> --hook`). A drawn pointer drags across each quote and presses the control each click presses, a camera frames each Beat, and the clip ends once the change has landed (the last reply chunk has arrived) and the picture has then held still for one second. `scripts/capture.mjs:43`
_Avoid_: teaser, promo, demo video

**Beat sheet**:
The file beside a hooked trace (`adapters/replay/traces/<trace>.beats.json`) listing its Beats, each with an anchor in the trace's script, the line the viewer must understand then, and the subjects the camera frames (`passage`, `pointer`, `ring`, `press`, `queue`, `result`). The stage refuses a Beat whose subjects span more than one camera window, so no frame drops a subject its line is about. `scripts/beatSheet.mjs:59`
_Avoid_: storyboard, shot list, script (the trace's script is the timed steps)

**Beat**:
One entry of a Beat sheet. It runs from its anchor until the next Beat starts. `scripts/beatSheet.mjs:95`
_Avoid_: scene, shot

## Relationships

- A Host adapter supplies the Turns, and `useAperture` projects them together with the undone ids from host storage (`packages/ui/src/useAperture.ts:44`, `:52`).
- Running a Petal on a Selection either stages the edit in the Queue or sends it as an In-place edit (`packages/core/src/dispatch.ts:42`, `:43`).
- The Queue sends one In-place edit when it holds one edit and no note, and a Batch otherwise (`packages/core/src/queue.ts:51`).
- The Projection reads each user turn for a Marker or a Batch and folds it, with its reply, into the target turn as Effects (`packages/core/src/projection.ts:112`). `ApertureThread` leaves the folded turns out of the thread (`packages/ui/src/ApertureThread.tsx:10`).
- Applied `replace` Effects are spliced into the original Markdown of their turn (`packages/core/src/projection.ts:211`).
- `ApertureRoot` asks the Host adapter for a Turn overlay for each edited turn and hides the host's copy of it (`packages/ui/src/ApertureRoot.tsx:17`). `TurnEffects` renders the edited turn there (`packages/ui/src/TurnEffects.tsx:29`).
- `mountAperture` puts the Ring, the Queue tray and the edit controls in one Shadow DOM host above the page (`packages/ui/src/mount.tsx:22`).
- Aperture takes its Host colours from the page: `.aperture-root` reads them, or the page's `CanvasText` and `Canvas` when unset, and mixes every other colour from them (`packages/ui/src/styles.css:86`). A Mermaid card reads them resolved at a probe and re-renders when the scheme flips or the page re-themes `<html>` or `<body>` (`packages/ui/src/mermaidBlock.tsx:73`); `mermaidThemeVariables` turns them into Mermaid's theme (`packages/ui/src/mermaidRenderer.ts:36`).
- The Ring config holds the Skin id (`packages/core/src/ringStorage.ts:56`), and `resolveApertureSkin` maps it to a Skin (`packages/ui/src/skins/registry.ts:47`).
- The T3 host is the DOM host with its keys in `localStorage` under a T3 prefix (`adapters/t3-custom-frontend/src/t3Host.ts:8`). It sends turns over T3's WebSocket RPC (`adapters/t3-custom-frontend/src/t3Rpc.ts:88`).
- The replay page builds the DOM host over a replay feed (`adapters/replay/src/main.tsx:31`). That feed answers each `send` from the trace's Exchanges and raises a Replay gap when none matches (`adapters/replay/src/replayFeed.ts:41`, `:64`).
- `scripts/replayBrowser.mjs` serves the built replay page on loopback and opens it on a controlled clock (`scripts/replayBrowser.mjs:40`). The replay smoke test drives it (`tests/replay.smoke.test.ts:4`).
- The hook stage (`scripts/hookStage.mjs`) resolves each Beat's anchor against the trace's script and frames that Beat's subjects (`scripts/capture.mjs:206`). The per-beat contact sheet shows each Beat's last frame with its line under it, which is what a person judges a Hook by (`scripts/capture.mjs:234`, `scripts/contactSheet.mjs:74`).

## Jobs

1. Select a passage of an answer in T3 Code, pick an action, and see only that passage rewritten (`npm run build:t3`, then load its output as a Custom Frontend, as `adapters/t3-custom-frontend/README.md` describes).
2. See Aperture work in 10 seconds with no backend: `npm run demo`, then open the printed URL with `?trace=rewrite|batch|diagram`, `?skin=…` or `?play=scripted`.
3. Film a trace: `node scripts/capture.mjs <trace>` records Scripted play to `build/<trace>.mp4`, and `scripts/verify-motion.py --no-audio` checks the clip; `--hook --scheme dark` films the trace as a Hook to `build/<trace>-hook.mp4` and writes its per-beat contact sheet beside it.
4. Prove a change before it lands: `npm run verify` (or `.octo/test`) runs the typecheck, the builds, and the unit, boundary and replay tests.
5. Bring Aperture to another chat product by writing one Host adapter.
