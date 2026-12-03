# Aperture — Context & Architecture

## Primitives (4 Nouns)

1. **`SpanNode`**: A text span with a stable `id`, a `tag` and `title`, its `text`, and `anchors`: ranges of that text that have been expanded, each pointing at a child `SpanNode`. Expansion nests without a depth limit, so a span inside an expansion can be expanded in turn. Optional `alternatives` are concrete counter-premises the premise dial can steer to, each with the `text` the premise reads as at that stop.
2. **`PremiseDial`**: `{ spanId, value, premise }` with `value` in `[0, 1]`. The value selects a stop among the span's alternatives (`0` = as written, the last stop = the final alternative), and `premise` is the text the premise sentence morphs to: the alternative's text, or the transport's rewrite for a custom objection. Scrubbing the dial, or typing a custom objection, proposes a ripple.
3. **`CausalEdge`**: `{ id, from, to, kind: 'premise' | 'supports' | 'elaborates' }`, a directed acyclic graph (DAG) over `SpanNode` ids. Acyclicity is validated when a document is created.
4. **`InlineRipplePatch`**: `{ id, targetSpanId, causeSpanId, causeEdgeIds, reason, start, end, before, after, state: 'proposed' | 'accepted' | 'rejected' }`. A patch rewrites one range of a target span's base text. The core checks that the target is a transitive downstream dependent of the cause and that `before` still matches the text, and it assigns the id and state.

An `ApertureDocument` holds the spans, edges, dials and patches, plus a `history` of snapshots. Every mutation commits a snapshot first, and undo restores the snapshot by reference.

## Layers & Boundaries

- **Layer 0 — Pure Core (`src/core/`):** Zero React, DOM, or network dependencies. `dag.ts` owns acyclicity and transitive ripple. `span.ts` owns recursive expansion, in-place condensation and rendering. `ripple.ts` owns dial steering, patch apply, accept, reject and revert. `history.ts` owns snapshots and undo. `diff.ts` owns the word-level LCS edit script. `wordTokens.ts` splits text into words and trailing punctuation and aligns them across a change so survivors keep a stable `wordKey` and the rest are tagged `entering` or `exiting`. `prompts.ts` owns the LLM prompt contracts (`buildExpandPrompt`, `buildCondensePrompt`, `buildSteerPrompt`), which demand seamless published prose and forbid parenthetical brackets or meta-commentary.
- **Layer 1 — Transport Adapter (`src/transport/`):** Single interface `ApertureTransport` (`expandRange`, `proposeRipple`, `rewritePremise`). Swappable implementations:
  - `ReplayTransport`: Deterministic, zero-network recorded traces. Every expansion keeps the selected phrase and flows on from it as bracket-free prose woven into the sentence: curated continuations cover key phrases at every level, and a deterministic fallback clause answers any other selection, so no selection is refused. Powers the public web showcase and `<5s` verification.
  - `McpTransport` (Phase 2): Universal local MCP bridge so subscription users in Claude Code, OpenCode, Pi, or Cursor use their own harness LLM with zero API keys.
- **Layer 2 — Interactive Web UI (`src/ui/`):** One zero-chrome Living Paragraph over the core, hosted by `ApertureStage.tsx`. `paragraphModel.ts` maps a selection to ranges in the span tree, `domSelection.ts` maps DOM selections and pinch points to span offsets, `useApertureSession.ts` runs every core mutation through the transport and groups each user action into one undo step. `KineticProse.tsx` renders every word as its own span and hosts the inert ghost layer; `useWordFlip.ts` runs word-level FLIP on each change: survivors glide, entering words bloom, exiting words dissolve as ghosts, all through direct `style` writes with no per-frame React state. A steered or rippled sentence morphs straight into its new prose with no inline strike-through; `ShiftMark.tsx` puts a quiet margin dot beside it whose hover peek shows the reason and the old text with Revert and Keep.

## Jobs Users Come To Do

1. Select any phrase, sentence, or paragraph to unfold it into a deeper span, then unfold a phrase inside that span, to any depth.
2. Condense a range back in place, whether it is one sentence, several, or the entire paragraph.
3. Scrub a premise's dial, or object inline in your own words, and inspect exactly which downstream spans depend on it.
4. Watch the affected downstream spans morph into their new prose, peek at or revert any shifted sentence from its margin dot, and undo any step losslessly.

## Prototypes (`src/prototypes/`)

`PrototypeShell.tsx` mounts one variant from `catalog.ts` behind the floating `.proto-picker` (`?v=1..3`, keys `1-3`, `←/→`, `R` to replay). Each variant is the same `ApertureStage` with its own decor: `OpticalLens` (rack focus and pointer aura), `SpaceshipConsole` (live SVG causal threads and a detent dial with a Web Audio tick), and `FluidStrata` (recessed dark-glass strata and a collapse to the one-sentence thesis).
