# Aperture

**A living plan you zoom and argue with, in place.**

Chat traps a plan in an append-only scroll: to go deeper you ask a follow-up, and to change one decision you re-argue every paragraph that depended on it. Aperture keeps one multi-paragraph plan on the page and gives you two moves:

- **Zoom in / Zoom out:** Select any word, sentence or paragraphs and press `Zoom in` to unpack the mechanism, trade-off and a concrete example, or `Zoom out` to distill it losslessly. `[` and `]` (or a trackpad pinch) zoom the whole plan.
- **Tell it what you think:** Type or dictate a reaction to the selection and press `Enter`. The selected paragraphs adopt it, and every other paragraph that would now contradict it is rewritten too.

`Undo`, `Reset`, `Live` / `Demo` and `Light` / `Dark` sit in the footer; `Esc` cancels a running operation.

## Monorepo layout

| Path | What it is |
| --- | --- |
| `packages/core` | `@aperture/core`: pure TypeScript and the typed eight-member `ApertureHostAdapter` contract. No React, DOM, host or storage imports. |
| `packages/ui` | `@aperture/ui`: React components, five ring skins, a Shadow DOM mount, bundled CSS and `useAperture(adapter)`. |
| `adapters/t3-custom-frontend` | A T3 Code Custom Frontend built on the two packages. See its README. |

A host implements the eight members (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`); Aperture never imports from the host.

```bash
npm install
npm run verify      # unit, boundary and projection tests, typecheck, production builds
npm run build:t3    # adapters/t3-custom-frontend/dist
```
