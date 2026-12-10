# Aperture for T3 Code (Custom Frontend)

Aperture's living prose inside a T3 Code desktop window, installed through **View → Use Custom
Frontend…** (T3 Code v0.1.16-nightly or newer). It is a standalone build folder: no T3 fork, no T3
source, no T3 package. It talks to the backend your desktop app already runs.

## Install

1. Build the folder (from the repository root):

   ```sh
   npm install
   npm run build:t3
   ```

   The result is `adapters/t3-custom-frontend/dist/` with `index.html` at its root and assets under
   `/assets/`, which is what T3 Code serves.

2. In T3 Code open **View → Use Custom Frontend…** (on Windows and Linux, tap **Alt** to show the
   menu).
3. Paste the full path to `adapters/t3-custom-frontend/dist`, or choose **Browse…** and pick that
   folder.
4. Choose **Trust and Use**. A custom frontend runs with your desktop permissions, so only trust a
   checkout you have read.
5. T3 Code reloads the window on the new frontend and watches the folder; rebuild with
   `npm run build:t3` and the window reloads by itself.

To go back: **View → Restore Bundled Frontend**.

## What it does

- Lists your threads (`GET /api/orchestration/shell`) and follows one (`GET
  /api/orchestration/threads/:id`), taking the backend address and bearer token from the desktop
  bridge (`getLocalEnvironmentBootstraps`, `getLocalEnvironmentBearerToken`). Nothing is
  hard-coded and `VITE_HTTP_URL` / `VITE_WS_URL` stay unset, as T3 requires.
- Uses hash routing (`#/thread/<id>`), so a reload returns to the same thread.
- Mounts `@aperture/ui` over the thread. Select text in an assistant message, mark a passage with
  the ring, and the edit request is encoded by `@aperture/core`; the answer folds into the original
  message in place with word-level diff, version stepper and undo.

## The one limit

T3 Code accepts new turns over its WebSocket RPC channel, not over HTTP, so this frontend reads
live but cannot start a turn itself. When the ring sends an edit, the request is **copied to your
clipboard**; paste it into that thread's T3 composer and send. The reply is read back on the next
poll and applied in place. A fork that speaks the RPC channel can pass its own `send` to
`createT3Adapter` and remove that step; nothing else changes.

## Layout

| File | Role |
| --- | --- |
| `src/t3Host.ts` | `createT3Adapter`: the eight-member `ApertureHostAdapter` for this page |
| `src/t3Wire.ts` | Decodes T3's thread snapshots; blockquote citation format |
| `src/bridge.ts` | Desktop bridge and authenticated reads |
| `src/feed.ts` | Polled turn feed |
| `src/App.tsx` | Thread list and thread view |

`@aperture/core` and `@aperture/ui` are imported only by package name; `tests/boundary.test.ts`
fails the build if either one imports from this adapter or from T3.
