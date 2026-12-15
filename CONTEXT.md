# Aperture

Aperture is a direct-manipulation instrument for LLM surfaces: point at any passage or element, pick an action on the Ring, and run a typed job (`inline`, `blind`, or `fork`) with results landing cleanly in place, as an attached card, or in a side drawer. It ships as pure TypeScript core and UI packages plus host adapters (T3 Code, Hermes, browser extension, and recorded replay).

## Vision & Non-Negotiables

- **What it IS:** An extensible, host-agnostic direct-manipulation overlay that turns any AI viewport into a live canvas: select prose, code, claims, or UI elements, invoke the right tool or diagram, and keep dependent surrounding text coherent when a premise changes (Coherent Ripple) while keeping main threads unpolluted.
- **Who it's for:** People working inside LLM chats, coding agents, and web docs who want to research, verify, branch, visualize, or reshape ideas directly in context without flattening everything into a bottom chat box.
- **North Star:** Point anywhere in the viewport, run the right job in the right context (separate blind task for verification, fork for branching, inline for edits), and get a clean, undoable result in place.
- **Feel:** The Ring is a small optical instrument, not a cluttered cockpit: three Skins on one dial, a pointer read in polar terms, a highlight that glides, 3 to 4 plain presets in the primary UI (with full `runner` + `output` extensibility via pack JSON), and passages that stay editable after every edit.
- **Non-Negotiables (NEVER):** A fork of a chat app (standalone packages; host adapters use plugin APIs or minimal build-time patches, never committed host source). Card soup, dashboard chrome, exposed plumbing dropdowns in the Ring UI, or a mockup feel. Rewriting history silently (turns remain append-only; Coherent Ripple stays bounded and cleanly undoable). An import from a host inside Core or UI. Untrusted web selections triggering privileged local shell/file tools. Anything private in the repo.

## Layers

- **Core** (`packages/core/`, `@aperture/core`): the `EditJob` lifecycle, host `capabilities()`, `runner`/`output` ring config, codec, projection, queue, and deterministic selection classifier as pure TypeScript. Imports only its own files and uses no DOM, React, host, or storage global (`packages/core/src/boundary.test.ts`).
- **UI** (`packages/ui/`, `@aperture/ui`): React components, ring skins, Shadow DOM mount (`adoptedStyleSheets`), zero-mutation `CSS.highlights` anchoring, and floating cards/drawers. Calls Core, React, and lucide, and nothing else (`tests/boundary.test.ts`).
- **Adapters & Sidecar** (`adapters/`, `packages/sidecar/`): one host adapter per surface (T3 Code, Hermes, MV3 browser extension, replay) plus an optional local read-only blind sidecar. Adapters call Core and UI only through package entry points (`tests/boundary.test.ts`).
- **Tooling** (`scripts/`, `tests/`): builds, browser driving, video gates and cross-layer tests. Tooling can call any layer, and no layer calls it.

## Subsystems

| Subsystem | Owns | Boundary & `<5s` Verification |
|---|---|---|
| **Selection & Anchor** | `<2ms` selection classifier (`code \| claim \| element \| prose`), hidden-DOM sanitizer, `TextQuoteSelector` + `CSS.highlights` | Unit tests on classification, injection stripping, and fuzzy re-anchoring; headless test with zero React reconciliation errors |
| **Ring & Projection** | Adaptive petals, `runner` (`inline \| blind \| fork`) + `output` (`replace \| attach \| drawer`) config, Coherent Ripple, 3 Skins | Unit + replay tests proving forward-safe `ringStorage` migration, cards/drawers, and undoable ripples |
| **Capability Contract** | Typed `EditJob` lifecycle and host `capabilities()` negotiation (`inlineEdit`, `blindVerify`, `sideChat`, `contextRead`) | Contract tests proving overlay-only pages and full chat hosts both satisfy Core cleanly |
| **Host Adapters** | Thin host transports (`t3-custom-frontend`, Hermes Desktop/Webapp plugin, MV3 `web-extension`, `replay`) | Host-specific boundary/smoke checks (`check:t3`, Hermes mount check, strict-CSP Chromium fixture) |
| **Blind Sidecar** | Cache-safe request packer, blind adversarial `Verify` framing, read-only search/fetch isolation | Mock-LLM + adversarial prompt-injection tests verifying stripped framing and tool isolation |

## Language

### The answer and the edit

**Turn**:
One message in a host's conversation, with role `user`, `assistant` or `activity`. `packages/core/src/types.ts:158`
_Avoid_: message, entry

**Selection**:
Text the user has selected inside one assistant turn: the text, its offsets, the surrounding context and an optional viewport anchor. `packages/core/src/types.ts:129`
_Avoid_: highlight, range

**Petal**:
One action on the Ring: a label, an icon, a prompt, a `runner` (`inline`, `blind` or `fork`), an `output` (`replace`, `attach` or `drawer`) and a scope (`selection` or `section`), decoded forward-compatibly from legacy `mode` (`replace | attach | sideChat`). `packages/core/src/types.ts:63`
_Avoid_: button, command

**Action**:
How a Petal is stored in the Ring config: a built-in petal with optional overrides, or a custom one. `packages/core/src/ringStorage.ts:41`
_Avoid_: custom petal, preset

**Runner**:
Where a Petal's job runs: `inline` in the host's own thread, `blind` as a separate task that never sees the thread, or `fork` in a fork of it. Unset runs `inline`. `packages/core/src/types.ts:21`
_Avoid_: mode, engine

**Output**:
Where a job's result lands: `replace` in place of the passage, `attach` as a card under it, or `drawer` in a side drawer. Unset lands as `replace`. A legacy `mode` reads as a Runner and an Output through one table (`replace` → inline, replace; `attach` → inline, attach; `sideChat` → fork, drawer); a Runner or Output only a newer build knows reads as that field's default, and the rest of the Ring config is kept (`packages/core/src/ringStorage.ts:79`). The action form offers the three legacy presets; any pair comes in through a pack. `packages/core/src/types.ts:42`
_Avoid_: mode, target

**EditJob**:
One job a Petal started on a Selection, with its Runner and Output and one phase: `queued`, `running`, `streaming`, `settled`, `failed` or `undone` (which redoes back to where it was). An event its phase does not take leaves it as it is. `packages/core/src/editJob.ts:29`
_Avoid_: task, request

**Selection kind**:
What a Selection is: `code`, a checkable `claim`, a non-text `element`, or `prose`, read deterministically from a bounded prefix of its text and what the host found it inside. `packages/core/src/selectionKind.ts:58`
_Avoid_: type, category

**Sanitized text**:
Selected text with what the reader could not see taken out: segments the host found hidden, invisible and smuggling characters, and HTML comments (so a page cannot forge a Marker), with counts of each for the Trail. `packages/core/src/sanitizeSelection.ts:28`
_Avoid_: cleaned text, escaped text

**Ring**:
The radial menu of Petals that opens beside a Selection. `packages/ui/src/ApertureActionRing.tsx:17`
_Avoid_: menu, toolbar, popover

**Handle**:
The small pill with the aperture glyph, one line of text tall, just past the end of a finished Selection; it opens the Ring. `packages/ui/src/ApertureRoot.tsx:105`
_Avoid_: tooltip, button, bubble

**Trigger**:
What opens the Ring on a finished Selection: `handle` (the default), `auto` (by itself after a pause) or `key` (nothing shows until the ring's key). It is kept in the Ring config. `packages/core/src/types.ts:96`
_Avoid_: mode, hover trigger

**Ring config**:
The stored list of Actions, plus shortcuts, the Trigger and the chosen Skin. `packages/core/src/ringStorage.ts:60`
_Avoid_: settings

**Skin**:
One of three optical instruments for the Ring: `lens` (Machined Lens, the default), `liquid` (Liquid Optics) and `frost` (Hairline Frost). It changes how the Ring looks, never what it does. All three are one ring (`packages/ui/src/skins/OpticalRing.tsx:28`) with a six-blade iris hub, one lit key and a curved outer arc for the key's name, its options and the edit pencil (`packages/ui/src/skins/OpticalArc.tsx:55`); each Skin supplies only its look (`packages/ui/src/skins/OpticalLooks.tsx`). Each is drawn at its true desktop size, 140px (`packages/ui/src/skins/optical.ts:11`), and also dresses the Handle and the settings panel through the Skin id both Aperture roots carry as `data-aperture-look` (`packages/ui/src/skins/optical.css`). A saved id of a retired Skin (`default`, `halo`, `orbit`, `micro`, `capsule`, `bloom`) reads as `lens`. `packages/ui/src/skins/types.ts:15`
_Avoid_: theme

**Polar tracking**:
The Ring reads the pointer as a radius and an angle clockwise from twelve, measured from the dial's centre: the hub, a key (the angle picks it), the arc corridor outside the dial, the footer under it, or out. While a key is fanned, the band past the corridor holds its arc wherever the arc runs, so an overshoot or a flick let go out there still lights and picks the option on its angle, and the footer holds the fan, so Queue can be turned on between picks. `packages/ui/src/skins/OpticalRing.tsx` (`ringZone`)
_Avoid_: hit test, hover zones

**Menu aim**:
A pointer heading outward toward the lit key's arc, within 28 degrees of it, or on a straight line to the footer from anywhere on its arc (even one that heads inward or only grazes the dial), keeps that key lit while it crosses other keys, for up to 280 ms; so does one coming back up from the footer across the dial to the arc. `packages/ui/src/skins/OpticalRing.tsx` (`aimsAtArc`)
_Avoid_: hover delay, debounce

**Glide mark**:
The one mark on the arc that slides to the lit option on a slight overshoot, so sweeping the options reads as one moving highlight. `packages/ui/src/skins/OpticalArc.tsx:102`
_Avoid_: active state, selected style

**Topic**:
What a `section` scope edits when the Selection starts on a title: a heading and its section, a list item's bold lead with its sub-items, a bold line standing alone with what follows it, or a paragraph's bold lead with its paragraph. The edit rewrites the whole topic in one pass. `packages/core/src/markdownSpans.ts:228`
_Avoid_: section only, block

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
The edits staged for one conversation and not yet sent. Sending it produces a single In-place edit or one Batch. Queue mode (edits queue instead of sending) belongs to the conversation too: it holds across Rings, selections and turns, stays on while edits wait, and goes off when the Queue is sent or cleared or the conversation changes (`packages/ui/src/useApertureQueue.ts`). `packages/core/src/queue.ts:13`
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
The core surface contract (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`) plus optional declared capabilities (`capabilities()`, `runBlind`, `openSideChat`, `openDrawer`, `readContext`). Core and UI reach a host only through this seam. `packages/core/src/adapter.ts:38`
_Avoid_: integration, plugin, bridge

**Capabilities**:
What a host can do beyond the core seam (`inlineEdit`, `blindVerify`, `sideChat`, `drawer`, `contextRead`), negotiated from what it declares in `capabilities()` and the members it really has: a member-backed capability holds only when the member is there and not declared off, and `inlineEdit` holds unless declared off. Dispatch routes by them: `runBlind ?? send`, `openSideChat ?? send`, and `openDrawer ?? openSideChat ?? send`. `packages/core/src/capabilities.ts:48`
_Avoid_: features, flags

**Turn overlay**:
A host-owned slot beside one turn, where Aperture renders the edited turn and can hide the host's own copy. `packages/core/src/adapter.ts:26`
_Avoid_: portal

**Turn feed**:
The live list of turns a DOM chat page shows, which the DOM host subscribes to. `packages/ui/src/domHost.ts:14`
_Avoid_: stream, store

**DOM host**:
A Host adapter for any DOM chat page, built from a Turn feed, a send function and a key store. `packages/ui/src/domHost.ts:123`
_Avoid_: generic adapter

**Host colours**:
The five colours a host gives Aperture: `--aperture-host-ink`, `-surface`, `-accent`, `-signal` and `-danger`, plus, where the host has its own, its muted text and hairline (`-ink-muted`, `-edge`) and its type (`-font`, `-mono`). They inherit through the shadow boundary, so a host sets them on any ancestor of the overlay, resolved from its own tokens there and never inside the shadow root, where Aperture's Tailwind theme redefines `--font-*`. Unset, ink and surface are the page's `CanvasText` and `Canvas` under its `color-scheme`, accent is `#3b82f6`, signal `#ff4b1f` and danger `#dc2626`. Every Aperture colour is mixed from them, except the Skins' metal and glass, which keep their own palette for each scheme through `light-dark()`; Lens lights its one key with signal; muted text and edges are mixed from ink, and type falls back to the system stacks. Mermaid diagrams get ink, surface and accent resolved to hex, as Mermaid's `themeVariables`. `packages/ui/src/styles.css:105`
_Avoid_: theme, dark mode, palette

**Drawer entry**:
One job whose result lands in the Hermes drawer, the right-hand pane the Hermes plugin contributes: a `blind`, `fork` or `drawer` job, with its title, the side session it runs in, its phase (`starting`, `streaming`, `settled` or `failed`) and its reply so far. The latest 20 are kept in the plugin's storage, and one that was still running when the window closed reads as failed. `adapters/hermes-plugin/src/drawer.ts:8`
_Avoid_: result card, side panel item

### Diagnosis

**Trail**:
The page's flight recorder: a ring buffer of plain events about each attempt to open the Ring (the overlay starting, what the host can do, each Selection kept, dropped or lost and why, the Trigger's decision, the auto pause starting, restarting or ending, the Ring opening, where it was placed and what the page really shows of it (box, opacity, visibility, what is on top), or closing and why, a crash, a selection reader that threw). It records lengths, ids, reasons and box numbers, never message text; a crash keeps only its error's name and first line. A copied Trail heads with the Build stamp, the latest boot, host and crash, the Trigger, the saved Ring config's shape and counts per kind, then the last 50 events. `packages/core/src/trail.ts:84`
_Avoid_: log, telemetry

**Why line**:
An opt-in line near a finished Selection that got no usable Ring (none opened, it opened but measured unseen: no size, off screen, transparent, invisible or covered; or it was put away within 800 ms), or at once on a crash, saying why in plain words, with a control that copies the Trail. It is off until the reader turns it on in the settings panel (`packages/ui/src/ApertureTrail.tsx:42`). `packages/ui/src/ApertureTrail.tsx:143`
_Avoid_: toast, error banner, debug panel

**Build stamp**:
The commit the T3 bundle was built at, `+changes` when tracked files differed. It shows in the settings panel and heads a copied Trail. `adapters/t3-custom-frontend/vite.config.ts:13`
_Avoid_: version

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

## Relationships

- A Host adapter supplies the Turns, and `useAperture` projects them together with the undone ids from host storage (`packages/ui/src/useAperture.ts:44`, `:52`).
- Running a Petal on a Selection picks its prompt by Output (an In-place edit for `replace` and `attach`, the citation and instruction alone for `drawer`) and its transport by Runner and the host's Capabilities: an `inline` edit is staged in the Queue or sent, `blind` and `fork` go to the host's own routes or fall back to `send` (`packages/core/src/dispatch.ts:63`, `:67`). The UI hands the host's optional routes to dispatch unchanged (`packages/ui/src/useAperture.ts:171`).
- The Queue sends one In-place edit when it holds one edit and no note, and a Batch otherwise (`packages/core/src/queue.ts:51`).
- The Projection reads each user turn for a Marker or a Batch and folds it, with its reply, into the target turn as Effects (`packages/core/src/projection.ts:112`). `ApertureThread` leaves the folded turns out of the thread (`packages/ui/src/ApertureThread.tsx:10`).
- Applied `replace` Effects are spliced into the original Markdown of their turn (`packages/core/src/projection.ts:211`). A passage stays editable after any number of edits, attached notes and diagrams included: the next Selection is placed in what the reader sees now and cites that (`packages/ui/src/useAperture.ts:77`). The DOM host reads a Selection inside an edited turn's shadow root, which the document's own selection sees only as collapsed on its host, through `getComposedRanges`, else the shadow root's own `getSelection()` (`packages/ui/src/composedSelection.ts:39`).
- An open Ring moves with its text as the page scrolls and stays open while the text is out of view; only a click away, Escape or a new Selection puts it away (`packages/ui/src/ApertureRoot.tsx:439`).
- `ApertureRoot` asks the Host adapter for a Turn overlay for each edited turn and hides the host's copy of it, and asks again when a host's virtualized list rebuilds or reuses that turn's elements (`packages/ui/src/ApertureRoot.tsx:55`). Nothing shows while a selection is being dragged. Once it is finished a Handle stands where it ends, and the Ring grows out of the Handle on a click or on the ring's key (`packages/ui/src/ApertureRoot.tsx:121`). The Ring's dial is drawn at its Skin's true desktop size whatever the column, and names an action on the curve outside the dial on hover or focus. The dial goes where it covers the least of the page and stays near the Selection's end: the margin beside the column, the space after the reply, or below or above the Selection, never on the Selection or the lines around it, and never outside the host's pane (`packages/ui/src/ringPlacement.ts:40`; what counts as covered: `packages/ui/src/pageCover.ts:18`). `TurnEffects` renders the edited turn there (`packages/ui/src/TurnEffects.tsx:29`).
- `mountAperture` puts the Ring, the Queue tray and the edit controls in one Shadow DOM host above the page, inside an error boundary that records a crash on the Trail and starts the overlay again on the next press (three crashes in a row and it stops), beside the Why line (`packages/ui/src/mount.tsx:31`). A view that cannot send still reads Selections, paints nothing, and says the Ring is off there (`canSend`).
- Aperture takes its Host colours from the page: `.aperture-root` reads them, or the page's `CanvasText` and `Canvas` when unset, and mixes every other colour from them (`packages/ui/src/styles.css:105`). A Mermaid card reads them resolved at a probe and re-renders when the scheme flips or the page re-themes `<html>` or `<body>` (`packages/ui/src/mermaidBlock.tsx:73`); `mermaidThemeVariables` turns them into Mermaid's theme (`packages/ui/src/mermaidRenderer.ts:36`).
- The Ring config holds the Skin id (`packages/core/src/ringStorage.ts:64`), and `resolveApertureSkin` maps it to a Skin (`packages/ui/src/skins/registry.ts:38`).
- The T3 host is T3 Code's own web app with a small patch: T3 marks each assistant message as a turn with an overlay slot (`adapters/t3-custom-frontend/t3/t3code-v0.1.16.patch`), and a glue file feeds T3's timeline to Aperture (`adapters/t3-custom-frontend/t3/ApertureTimeline.tsx:174`). The glue splits what Aperture sends into its edits (`packages/core/src/codec.ts:279`) and runs each in a T3 side chat of its own: a fork of the thread that asks before acting, sent a plain request with T3's own quote link, with Aperture's request in a context record nobody reads. It folds each side chat's last reply back into the passage it edits (`adapters/t3-custom-frontend/t3/ApertureTimeline.tsx:102`), and hands each settled edit to the main chat's next turn through T3's merge-back, one at a time (`adapters/t3-custom-frontend/t3/ApertureTimeline.tsx:280`). Aperture reaches T3 as one prebuilt bundle (`adapters/t3-custom-frontend/src/entry.ts:19`); `scripts/build-t3.mjs` fetches T3 Code at the pinned tag, applies the patch and runs T3's build.
- The Hermes host is a Hermes Desktop plugin (`adapters/hermes-plugin/src/plugin.ts`) that edits no Hermes source and reaches Hermes only through `@hermes/plugin-sdk`. It reads Turns from the transcript Hermes renders (`[data-message-id]`, `data-role`, `data-message-streaming`) with a MutationObserver, and appends each Turn overlay inside its message, measured to the host's type (`adapters/hermes-plugin/src/transcript.ts`). A user turn is read line for line, whether Hermes draws its line breaks as text, `<br>`, blocks or paragraphs, so an In-place edit's Marker always folds (`adapters/hermes-plugin/src/messageMarkdown.ts:81`). Hermes's theme tokens (`--foreground`, `--muted-foreground`, `--card`, `--border`, `--accent`, `--font-sans`, `--font-mono`) become Aperture's Host colours on the page and on every message, and the drawer uses the same tokens (`adapters/hermes-plugin/src/theme.ts:32`). It remounts the overlay per focused session (`adapters/hermes-plugin/src/hermesAperture.ts:89`). `inline` goes to the focused chat by `prompt.submit`. `blind`, `fork` and `drawer` each get a session of their own (`session.create`, `source: "tool"`), and only `fork` and `drawer` are sent the thread. Their replies stream from gateway events into Drawer entries in a right-hand `panes` contribution (`adapters/hermes-plugin/src/routes.ts:39`). Its `plugin.js` imports only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`; the overlay brings its own React and ReactDOM (`adapters/hermes-plugin/vite.config.ts:19`).
- The replay page builds the DOM host over a replay feed (`adapters/replay/src/main.tsx:31`). That feed answers each `send` from the trace's Exchanges and raises a Replay gap when none matches (`adapters/replay/src/replayFeed.ts:41`, `:64`).
- `scripts/replayBrowser.mjs` serves the built replay page on loopback and opens it on a controlled clock (`scripts/replayBrowser.mjs:40`). The replay smoke test drives it (`tests/replay.smoke.test.ts:4`).

## Jobs

1. Select a passage of an answer in T3 Code, pick an action, and see only that passage rewritten (`npm run build:t3`, then load `build/t3-frontend` as a Custom Frontend, as `adapters/t3-custom-frontend/README.md` describes). `npm run check:t3` proves it against T3 Code's real server and web app.
2. See Aperture work in 10 seconds with no backend: `npm run demo`, then open the printed URL with `?trace=rewrite|batch|diagram`, `?skin=…` or `?play=scripted`.
3. Film a trace: `node scripts/capture.mjs <trace>` records Scripted play to `build/<trace>.mp4`, and `scripts/verify-motion.py --no-audio` checks the clip. Cut filmed clips into the launch video: `node scripts/foley.mjs` makes its clicks, `npm run hf -- render <name>` builds `video/<name>/` with HyperFrames, and `scripts/verify-motion.py --quiet` checks the cut. The launch cut is a quiet builder demo; its rules and the research behind it live in `docs/research-launch-and-hosts.md`.
4. Prove a change before it lands: `npm run verify` runs the typecheck, the builds, and the unit, boundary and replay tests.
5. Bring Aperture to another chat product by writing one Host adapter.
6. Use Aperture in Hermes Desktop: `npm run build:hermes`, then copy `build/hermes-plugin/plugin.js` to `$HERMES_HOME/desktop-plugins/aperture/plugin.js` (`adapters/hermes-plugin/README.md`).
7. Prove a UI change live with a hand's input: `node .agents/skills/verify-aperture/bin/verify-aperture.mjs drive` drags a selection, opens the Ring, flicks past an arc, opens an output card, and edits a passage then reselects and edits again inside the edited turn's shadow root (with and without `getComposedRanges`, checking the host's tokens reach the shadow roots) on the built replay page, then writes screenshots and a contact sheet to a temp dir (`.agents/skills/verify-aperture/SKILL.md`).
