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

## JARVIS prototypes

Open `http://127.0.0.1:5180/prototypes` (or `/?prototypes=1`) to compare three agent-reply surfaces for one deployment answer: `1 Briefing Deck`, `2 Spatial Drill-Down` and `3 Command Stream`. Switch with the bottom picker, the `1`–`3` keys or the arrows, and press `R` to replay; `?v=1..3` keeps the choice. The default `/` still renders the Aperture stage.

## Live mode with a real LLM

```bash
pnpm dev:live
```

Starts the local bridge on `127.0.0.1:5182` next to Vite, which proxies `/api/aperture/*` to it. The page detects the bridge and switches the footer to `Live`; click the muted prompt line, ask any question and press Enter for a fresh living paragraph, then hold `Ctrl` to expand, condense, redirect or fork it live. Without the bridge the page stays in `Demo`.

The bridge picks its provider from the environment: `APERTURE_PROVIDER` (`claude-cli`, `openai-compat` or `stub`) when set, else `openai-compat` when `APERTURE_API_URL` and `APERTURE_API_KEY` are set (with `APERTURE_MODEL`, for Ollama, OpenAI or OpenRouter), else `claude-cli` when `claude` is on `PATH`, which runs `claude -p` on your existing subscription with Haiku for expand, condense and redirect and Sonnet with web search for fork & research.

## Deterministic verification (<5s)

```bash
pnpm verify
```

Verifies acyclic causal DAG validation, unbounded recursive span expansion, in-place range condensation, premise dial and objection ripple scope, accept and revert with lossless undo, whole-paragraph collapse to a single statement and back, the universal dial on every sentence, radial dial sector and intensity geometry, parallel Fork & Research side branches that fold, revert and undo cleanly, every live bridge endpoint over loopback against the stub provider, and zero comments in `src/` and `server/`, then type-checks and builds the production Vite bundle.
