# Aperture for T3 Code (Custom Frontend)

Aperture's living prose inside a T3 Code desktop window (v0.1.16-nightly or newer), installed through **View → Use Custom Frontend…**. A standalone build folder: no T3 fork, source or package.

## Install

1. From the repository root:

   ```sh
   npm install
   npm run build:t3
   ```

   The result is `adapters/t3-custom-frontend/dist/`, with `index.html` at its root.

2. In T3 Code open **View → Use Custom Frontend…** (on Windows and Linux, tap **Alt** to show the menu).
3. Paste the full path to `dist`, or choose **Browse…**, then **Trust and Use**. A custom frontend runs with your desktop permissions, so only trust a checkout you have read.
4. Rebuild with `npm run build:t3` and the window reloads by itself.

To go back: **View → Restore Bundled Frontend**.

## What it does

- Lists threads and follows one over the backend your desktop app runs, taking its address and bearer token from the desktop bridge. `VITE_HTTP_URL` / `VITE_WS_URL` stay unset, as T3 requires.
- Mounts `@aperture/ui` over the thread; edits are encoded by `@aperture/core` and fold into the message in place.

## How edits are sent

When the ring sends an edit, the frontend asks the backend for a WebSocket ticket (`POST /api/auth/websocket-ticket/rpc`, bearer token from the desktop bridge), opens `ws://…/ws?orchestrationProtocol=2&wsTicket=…` and submits a `message.dispatch` command over the `orchestration.dispatchCommand` RPC. The reply folds into the edited turn in place. A refusal or timeout shows in the page; nothing is copied or pasted. Diagrams are drawn with Mermaid, loaded on the first diagram.

## Layout

`src/t3Host.ts` (the adapter), `src/t3Wire.ts` (thread decoding), `src/bridge.ts` (desktop bridge), `src/feed.ts` (polled feed), `src/t3Rpc.ts` (WebSocket send), `src/mermaid.ts` (diagram renderer), `src/App.tsx` (UI). `tests/boundary.test.ts` fails if the packages import from this adapter or from T3.
