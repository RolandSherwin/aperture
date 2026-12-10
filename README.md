# Aperture

**Edit an AI answer in place: select a passage, pick an action, and only that passage is rewritten.**

Aperture is a standalone toolkit, not a fork of any chat app. Select text in an assistant reply and a ring of actions (explain, simplify, diagram, your own) appears. The request is sent as a normal message, and the reply replaces the passage inside the original turn.

## Use it in T3 Code

`adapters/t3-custom-frontend` is Aperture as a T3 Code **Custom Frontend**. It lists your threads, shows a thread, and sends edit requests to T3 over its WebSocket RPC, so the edit lands in place without leaving the page. Diagrams render inline with Mermaid.

```bash
npm install
npm run build:t3    # adapters/t3-custom-frontend/dist
```

Then in T3 Code: **View → Use Custom Frontend…** and choose that `dist` folder. Details are in [the adapter README](adapters/t3-custom-frontend/README.md).

## Use it anywhere else

| Path | What it is |
| --- | --- |
| `packages/core` | `@aperture/core`: pure TypeScript codec, projection, queue, ring storage and the typed eight-member `ApertureHostAdapter` contract. No React, DOM, host or storage imports. |
| `packages/ui` | `@aperture/ui`: React components, five ring skins, a Shadow DOM mount, bundled CSS and `useAperture(adapter)`. |
| `adapters/t3-custom-frontend` | The T3 Code adapter built on the two packages. |

A host implements the eight members (`subscribeTurns`, `subscribeSelection`, `send`, `mountTurnOverlay`, `subscribeKeys`, `storage`, `formatCitation`, `extractCitationText`); Aperture never imports from the host.

## Verify

```bash
npm run verify      # typecheck, builds of ui and the T3 adapter, then unit and boundary tests
```
