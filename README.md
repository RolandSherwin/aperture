# Aperture

**Semantic zoom and reactive disagreement for LLM conversations.**

Standard LLM interfaces trap reasoning inside an append-only chat scroll. If an answer is too vague, you type a follow-up; if you disagree with premise #1, you have to re-argue points #2 through #5 by hand.

Aperture treats an AI response as a **living, multi-resolution document backed by a causal claim graph**:
- **Semantic Zoom (trackpad pinch or scroll):** Move smoothly between L0 (gist), L1 (standard), and L2 (deep rationale & code) in place at 60fps with zero network spinner.
- **Inline Concept Expand & Lens Scrub:** Click or zoom into any highlighted concept to unfold depth, counter-arguments, or concrete code directly inside the sentence.
- **Ripple Disagreement:** Strike or flip a core premise and watch every dependent downstream claim light up and stream surgical inline red/green diffs you can accept or reject per block.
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

Verifies core DAG traversal, transitive ripple propagation, ID-constrained patch application, lossless undo, zero-transport-call zoom switching, and the production Vite bundle.
