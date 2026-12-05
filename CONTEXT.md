# Aperture — Context & Architecture

## Primitives

1. **`Paragraph`**: `{ id, text, history }`, where `history` lists the paragraph's earlier texts.
2. **`LivingPlan`**: an ordered list of paragraphs with its `prompt`, a `minted` counter for fresh ids, and a `history` of snapshots. Every mutation commits one snapshot, and `undoPlan` restores the previous snapshot by reference.
3. **`ZoomStep`**: `{ targetIds, scope: 'paragraphs' | 'plan' }`. `paragraphs` rewrites each target in place; `plan` distills the whole plan into one sentence.
4. **`Reconciliation`**: `{ plan, changedIds }`, the plan after a reaction and every paragraph it changed, selected or downstream.

## Layers & Boundaries

- **Layer 0 — Pure Core (`src/core/`):** No React, DOM or network. `plan.ts` owns the model, `createPlan`, `commit`, `undoPlan`, `changedParagraphIds` and the typed `PlanError` refusals. `zoom.ts` owns `zoomParagraphs(plan, targetIds, direction, replacementTexts)`, which refuses a zoom in that shrinks or a zoom out that grows and reshapes only adjacent paragraphs, and `wholePlanZoom`, the ladder full plan, one sentence per paragraph, one sentence for the plan. `reconcile.ts` owns `reconcilePlan(plan, selectedIds, userThought, updatedParagraphsById)`. `opQueue.ts` gives every operation a monotonic `opSeq` and its own `AbortController`: a newer op on the same paragraph, or a plan-wide one, aborts the older so a stale reply never lands, `cancel` (Esc) halts all, a hard 25s timeout ends any op, and `requireChange` refuses a mutation that leaves the text unchanged. `wordTokens.ts` and `diff.ts` align words across a change for FLIP. `prompts.ts` owns the LLM contracts: `buildExpandPrompt` (mechanism, trade-off, a specific example, no synonym swaps or brackets), `buildCondensePrompt` (ruthless lossless distillation, down to one sentence for the whole plan), `buildReconcilePrompt` (strict JSON `{ updates, summary }` across the selection and every paragraph that must follow) and `buildGeneratePrompt`.
- **Layer 1 — Transport (`src/transport/`):** `PlanTransport` has `zoom` and `reconcile`. `ReplayTransport` replays `src/data/collabPlan.ts`: a brief, full and deep take of each default paragraph, a one-sentence statement, and two recorded reactions matched by cue words; anything unrecorded raises `TransportGap` with a message that names the way out. `LiveTransport` owns the `/api/aperture/*` wire contract and also generates new plans; `probeLive` switches the page to `Live` when the bridge answers.
- **Local Live Bridge (`server/`):** `bridge.ts` serves `GET health` and `POST generate`, `expand`, `condense` and `reconcile` on `127.0.0.1:5182`, builds every prompt from `prompts.ts`, validates requests and replies (paragraph counts, known ids, bracket-free prose) and refuses a non-loopback `Host` or `Origin`. `providers.ts` holds `claude-cli`, `openai-compat` and `stub`, all behind a content-addressed LRU cache. `claude-cli` runs `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --setting-sources local --disable-slash-commands`, adds `--effort low` for the fast tier, resolves on the first `type: "result"` line instead of waiting for the process to exit, and keeps one Haiku process pre-warmed, replenished after each use.
- **Layer 2 — Web UI (`src/ui/`):** `ApertureStage.tsx` hosts the prompt bar (`PromptLine.tsx`), the plan (`PlanProse.tsx` over `KineticProse.tsx`), the floating `SelectionBar.tsx` and `QuietFooter.tsx`. `domSelection.ts` maps any DOM selection to the paragraphs it touches. `usePlanSession.ts` runs every move through the transport and the `opQueue`, one after another. `useOpInk.ts` shimmers the targeted words while an op runs and, when it lands, flashes the changed paragraphs for one 60ms impact frame and plays the amber left bar on each. `useWordFlip.ts` glides surviving words, blooms entering ones and dissolves exiting ones. `OpPill.tsx` ticks `Reconciling plan · 0.6s · Esc to cancel`.

## Jobs Users Come To Do

1. Select any word, sentence or paragraphs and zoom in for depth or out for the core claim.
2. Zoom the whole plan out to one sentence and back with `[` / `]` or a pinch.
3. Tell it what you think about a selection and watch the whole plan reconcile in place.
4. Undo any step losslessly, or reset to the plan you started from.
