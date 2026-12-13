# Launch video and future hosts: what the research settled

Distilled from one Deep Research pass (December 2026), checked against this repo. What we adopted is marked
**kept**; what we chose against is marked **cut**, with why. Code is the law: `CONTEXT.md` names the pieces.

## The launch cut

The cut is a quiet builder demo, not a product ad (Roland's call, December 2026).

- **Kept: HyperFrames** (heygen-com/hyperframes, Apache-2.0), pinned in `package.json`. Plain HTML and CSS
  with a paused GSAP timeline (`window.__timelines[id]`), stepped frame by frame, so every render of the same
  composition is the same video. `npm run hf -- render launch` stages and renders `video/launch/`.
- **Cut: Remotion** (its license charges above three seats; we do not need live React in frames) and
  **Motion Canvas / Revideo** (canvas only, so the real DOM app would have to be redrawn).
- **Kept: real footage only.** Every plate is the replay page filmed by `scripts/capture.mjs` at 4K, shown
  flat and whole at 88% of the frame over a dark radial studio backdrop with a soft shadow.
- **Kept: open on frame 1 inside a real chat turn**: no logo fade, no title card. A sentence is selected and
  the Ring opens in the first second and a half.
- **Kept: quiet foley with real silence.** One small click per action the plates show, placed with
  `<audio data-start>`, which the renderer mixes sample-accurately. The clicks are synthesized by
  `scripts/foley.mjs` from seeded noise and damped sines: deterministic, nothing to license, nothing downloaded.
  No music bed, so the cut is gated with `verify-motion.py --quiet` (integrated at or below -20 LUFS, true
  peak at or below -6 dBFS) rather than the -14 LUFS delivery target.
- **Cut (Roland, December 2026):** opening headline or kicker, 3D tilt, glow or ripple effects, spec callouts,
  a three-up skin podium, sub-bass, a closing tagline, any "for T3 Code" line, and any lit key on the closing
  iris. The three Skins are cut one after another inside the live thread, and the end is the six-blade iris
  shutting into the plain word "Aperture".
- **Cut: a montage of hosts we do not ship** (Claude.ai, Open WebUI). Show only what runs.
- Craft notes kept for later cuts: real users flick, so a cursor moves on a fast ease-out (240 to 320 ms), never
  a slow linear glide; keep a demo turn short enough to read on a phone feed.

## Future hosts

Aperture reaches a host only through the eight-member Host adapter (`packages/core/src/adapter.ts`). The
research proposed a different eight members (scroll container, turn element lookup, raw markdown, anchor
extract and rehydrate, append revision, mutation observer, theme tokens); our seam already covers those needs
through the Turn feed, the Turn overlay and Host colours, so **cut**: we keep ours.

Injection routes the research named, for when a second host is picked:

- **Electron or Vite apps** (as T3 Code): mount one Shadow DOM root beside `document.body`; constructed style
  sheets through `adoptedStyleSheets` avoid a flash of unstyled UI and a host's style hash CSP.
- **Browser extensions** (Claude.ai, ChatGPT): a content script at `document_idle` that mounts on
  `document.documentElement`, outside the page's React root, so hydration never removes it.
- **Open WebUI / LibreChat**: a custom loader script or footer bundle, no core component touched.

Failure modes worth keeping in mind when a host is added:

- **Streaming or virtualized lists replace text nodes.** Freeze the Selection as text with its context on
  release, and re-find it when the list remounts.
- **Rings clipped by `overflow` or `contain`.** Never mount inside a message row; mount above the page and
  follow scroll (as `mountAperture` does).
- **Selection across Shadow DOM.** Keep the host's text in the light DOM; only Aperture's UI is in the shadow
  root; read `event.composedPath()[0]` for hit tests.

## Bookmarked: fuzzy quote anchoring

If a host's virtualizer or re-rendering ever loses a Selection that our offsets plus context cannot recover,
the fallback to try first is **robertknight/anchor-quote** (BSD-2-Clause): it re-finds `{exact, prefix,
suffix}` with a bounded error rate and normalized whitespace and quotes, avoiding the worst-case slowdowns of
diff-match-patch on long streaming turns. The older pair it replaces is tilgovi/dom-anchor-text-quote (MIT,
used by Hypothesis). Not adopted: no host has needed it yet. Vet the package before adding it.
