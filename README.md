# Aperture

**A living plan you zoom and argue with, in place.**

Chat traps a plan in an append-only scroll: to go deeper you ask a follow-up, and to change one decision you re-argue every paragraph that depended on it. Aperture keeps one multi-paragraph plan on the page and gives you two moves:

- **Zoom in / Zoom out:** Select any word, sentence or paragraphs and press `Zoom in` to unpack the mechanism, trade-off and a concrete example, or `Zoom out` to distill it losslessly. `[` and `]` (or a trackpad pinch) zoom the whole plan, out to a single sentence and back.
- **Tell it what you think:** Type or dictate a reaction to the selection and press `Enter`. The selected paragraphs adopt it, and every other paragraph that would now contradict it is rewritten too. Each adjusted paragraph glides into its new words and carries a brief amber bar.

`Undo`, `Reset`, `Live` / `Demo` and `Light` / `Dark` sit in the footer; `Esc` cancels a running operation.

## Monorepo layout

| Path | What it is |
| --- | --- |
| `packages/core` | `@aperture/core`: pure TypeScript (codec, projection, word diff, markdown spans, queue, dispatch, redirect predictor, ring geometry, shortcuts, default petals, ring storage) and the typed eight-member `ApertureHostAdapter` contract. No React, DOM, host or storage imports. |
| `packages/ui` | `@aperture/ui`: React components, five ring skins, a Shadow DOM mount, bundled CSS and the single `useAperture(adapter)` controller. |
| `adapters/t3-custom-frontend` | A T3 Code Custom Frontend built on the two packages. See its README for the install steps. |

Host contract (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`,
`storage`, `formatCitation`, `extractCitationText`): a host implements these eight members and
Aperture never imports from the host. Selections carry the quote, its offset and its surrounding
context, so an edit finds its passage again after earlier edits move every offset.

```bash
npm install
npm run verify      # unit + boundary + projection tests, typecheck and production builds (about 2s)
npm run build:t3    # adapters/t3-custom-frontend/dist
```

## Quick start

```bash
pnpm install
pnpm dev
```

The page opens in `Demo`, which replays a recorded four-paragraph plan with recorded zoom takes and two recorded reactions.

## Live mode with a real LLM

```bash
pnpm dev:live
```

Starts the local bridge on `127.0.0.1:5182` next to Vite, which proxies `/api/aperture/*` to it. The page detects the bridge and switches to `Live`; type a request into `Ask or paste a plan…` for a fresh plan, then zoom and reconcile it.

The bridge picks its provider from the environment: `APERTURE_PROVIDER` (`claude-cli`, `openai-compat` or `stub`) when set, else `openai-compat` when `APERTURE_API_URL` and `APERTURE_API_KEY` are set (with `APERTURE_MODEL`), else `claude-cli` when `claude` is on `PATH`. `claude-cli` runs `claude -p` on your existing subscription: Haiku for zoom and reconcile from a pre-warmed standby process, Sonnet for new plans. Every reply is cached by content, so a repeated call returns at once.

## Deterministic verification (<5s)

```bash
pnpm verify
```

Checks the plan model, paragraph and whole-plan zoom, select-and-reconcile, lossless undo, the prompt contracts, word-level FLIP keys, operation linearizability and timeouts, the non-vacuous guard, every bridge endpoint over loopback against the stub provider, the reply cache, the warm `claude -p` standby against a fake CLI, and zero comments in `src/` and `server/`, then type-checks and builds the production bundle.
