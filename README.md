# Aperture

**Semantic zoom and reactive disagreement for LLM conversations.**

Standard LLM interfaces trap reasoning inside an append-only chat scroll. If an answer is too vague, you type a follow-up; if you disagree with premise #1, you have to re-argue points #2 through #5 by hand.

Aperture treats an AI response as a **living, multi-resolution document backed by a causal claim graph**:
- **Recursive Span Expansion:** Select any phrase, sentence, or paragraph to unfold it into a deeper span, then unfold a phrase inside that span, to any depth. Condense a range back in place at any time.
- **Ripple Disagreement:** Flip a core premise or object in your own words and every dependent downstream claim morphs in place into its new prose, with a quiet margin dot to peek at or revert each shifted sentence.
- **Three prototypes:** `?v=1` Optical Lens, `?v=2` Spaceship, `?v=3` Fluid Strata; switch with `1-3` or the arrow keys, `R` to replay.
- **Harness-Agnostic by Design:** Built around a single `Transport` boundary. The web showcase runs on a zero-cost `Replay` adapter; an MCP server adapter plugs into any subscription harness (Claude Code, OpenCode, Pi, Cursor) without requiring cloud API keys.

## Quick start

```bash
pnpm install
pnpm dev
```

## Deterministic verification (<5s)

```bash
pnpm verify
```

Verifies acyclic causal DAG validation, unbounded recursive span expansion, in-place range condensation, premise dial and objection ripple scope, accept and revert with lossless undo, LLM prompts that forbid parenthetical brackets, bracket-free arbitrary expansions, and zero comments in `src/`, then type-checks and builds the production Vite bundle.
