# Aperture

**Semantic zoom and reactive disagreement for LLM conversations.**

Standard LLM interfaces trap reasoning inside an append-only chat scroll. If an answer is too vague, you type a follow-up; if you disagree with premise #1, you have to re-argue points #2 through #5 by hand.

Aperture treats an AI response as a **living, multi-resolution document backed by a causal claim graph**:
- **Recursive Span Expansion:** Select any phrase, sentence, or paragraph (or pinch the trackpad over a word) to unfold it into a deeper span, then unfold a phrase inside that span, to any depth. Pinch the other way or Condense to fold a range back in place.
- **Ripple Disagreement:** Scrub a premise's dial or type an objection inline, and every dependent downstream sentence in the same paragraph lights up with word-level diffs you keep or revert in place.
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

Verifies acyclic causal DAG validation, unbounded recursive span expansion, in-place range condensation, premise dial and objection ripple scope, accept and revert with lossless undo, and zero comments in `src/`, then type-checks and builds the production Vite bundle.
