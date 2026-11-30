# Aperture — Context & Architecture

## Primitives (4 Nouns)

1. **`Node`**: A text span in the document tree with a stable `id`, optional `parentId`, and ordered resolution `levels` (`0 = gist`, `1 = standard`, `2 = deep`), plus optional inline `concepts` (expandable terms with lenses: `explain`, `counter`, `code`).
2. **`Claim`**: A `Node` marked as assertable, carrying a `stance` (`agreed | disputed | edited`) and optional `alternatives` (concrete counter-premises the user can flip to in one click).
3. **`Edge`**: `{ id, from, to, kind: 'premise' | 'supports' | 'elaborates' }` — a directed acyclic graph (DAG) over `Claim` IDs, separate from the linear reading order.
4. **`Patch`**: `{ id, targetNodeId, level, before, after, causeClaimId, causeEdgeIds, state: 'proposed' | 'accepted' | 'rejected' }` — every reactive rewrite is an ID-constrained patch, giving inline diffs and lossless undo for free.

## Layers & Boundaries

- **Layer 0 — Pure Core (`src/core/`):** Zero React, DOM, or network dependencies. Owns `ApertureDocument`, DAG cycle/reachability traversal, transitive ripple computation, word-level inline diffing, and immutable patch apply/reject/undo.
- **Layer 1 — Transport Adapter (`src/transport/`):** Single interface `ApertureTransport` (`proposeDisagreementPatches`, `expandConcept`). Swappable implementations:
  - `ReplayTransport`: Deterministic, zero-network recorded traces (powers the public web showcase and `<5s` verification).
  - `McpTransport` (Phase 2): Universal local MCP bridge so subscription users in Claude Code, OpenCode, Pi, or Cursor use their own harness LLM with zero API keys.
- **Layer 2 — Interactive Web UI (`src/ui/`):** Trackpad/mouse semantic zoom, smooth layout transitions, inline concept cards, ripple highlight, and side-by-side Concept A (`Living Document`) and Concept B (`Aperture Spatial` with zoom-out claim skeleton).

## Jobs Users Come To Do

1. Scan an argument at L0 gist, then pinch/scroll smoothly into L1/L2 depth without losing spatial place.
2. Unfold a single concept or switch its lens (explain, counter, code) inline without opening a side chat.
3. Flip or dispute a core premise and inspect exactly which downstream claims depended on it.
4. Review and accept/reject surgical inline diffs across affected downstream sections.
