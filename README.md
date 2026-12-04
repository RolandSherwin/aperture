# Aperture

**Semantic zoom and reactive disagreement for LLM conversations.**

Standard LLM interfaces trap reasoning inside an append-only chat scroll. If an answer is too vague, you type a follow-up; if you disagree with premise #1, you have to re-argue points #2 through #5 by hand.

Aperture treats an AI response as a **living, multi-resolution document backed by a causal claim graph**:
- **Recursive Span Expansion:** Select any phrase, sentence, or paragraph to unfold it into a deeper span, then unfold a phrase inside that span, to any depth. Condense a range back in place at any time.
- **Ripple Disagreement:** Strike or flip a core premise and watch every dependent downstream claim light up and stream surgical inline red/green diffs you can accept or reject per block.
- **Hold-Ctrl Radial Dial:** Hold `Ctrl` over any word, selection or sentence (or press `Alt+Space`, or long-press on touch) and flick: North expands, South condenses, East redirects, West forks a side branch that researches the sentence in isolation and folds its verified finding back in place.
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

Verifies acyclic causal DAG validation, unbounded recursive span expansion, in-place range condensation, premise dial and objection ripple scope, accept and revert with lossless undo, whole-paragraph collapse to a single statement and back, the universal dial on every sentence, radial dial sector and intensity geometry, parallel Fork & Research side branches that fold, revert and undo cleanly, and zero comments in `src/`, then type-checks and builds the production Vite bundle.
