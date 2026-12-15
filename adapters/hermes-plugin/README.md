# Aperture for Hermes Desktop

A Hermes Desktop plugin: select a passage of any reply in a Hermes chat, pick an action on the Ring, and
the result lands in place, as a card under the passage, or in a drawer on the right. It changes
no Hermes source. It reads the transcript Hermes already renders and talks to Hermes only through
`@hermes/plugin-sdk`.

## Build

```bash
npm ci
npm run build:hermes      # → build/hermes-plugin/plugin.js
```

`plugin.js` is one plain ESM file. Its only imports are `@hermes/plugin-sdk`, `react` and
`react/jsx-runtime`, the three specifiers Hermes's plugin loader resolves. Its default export is
the plugin. `npm run verify` builds it and checks those imports.

## Install

Copy `build/hermes-plugin/plugin.js` to `$HERMES_HOME/desktop-plugins/aperture/plugin.js`
(`$HERMES_HOME` is `~/.hermes` by default). The folder name must be the plugin's id, `aperture`.
Hermes Desktop watches `desktop-plugins/` and loads the file uncompiled within a few seconds. If
it doesn't appear, run ⌘K → **Reload desktop plugins**. Then turn **Aperture** on under
**Capabilities → Plugins**.

This is a plugin for the desktop app only. The Hermes web dashboard has its own, unrelated plugin
system (`window.__HERMES_PLUGIN_SDK__` with a `manifest.json`) and does not load this file. The
plugin was checked against the desktop SDK's sources and docs, the gateway's `session.create` and
`prompt.submit` field checks, and a page that loads `plugin.js` as the desktop loader does. It has
not yet been run inside Hermes Desktop.

## What each action does in Hermes

| Runner · Output | Where it runs | Where the result lands |
|---|---|---|
| `inline` · `replace` / `attach` | `prompt.submit` to the focused chat | In place, or as a card under the passage |
| `blind` (Verify) | A new session of its own (`session.create`, `source: "tool"`), sent only the passage and the instruction, never the thread | The Aperture drawer |
| `fork` · any | A side session sent the thread so far as context | The Aperture drawer |
| any · `drawer` | The same side session | The Aperture drawer |

The drawer is a pane contributed to Hermes's `panes` area with `placement: "right"`. It streams
each reply from the gateway's `message.delta` and `message.complete` events. It keeps the latest
20 jobs, and Aperture's Ring config and undo history, in the plugin's own storage (`ctx.storage`).
Blind and fork jobs never post into the chat you are reading.

## What the plugin reads from the page

- Each message root carries `data-message-id`, plus `data-role="user"` or `data-role="assistant"`.
- A streaming message has `data-message-streaming` set (anything but `"false"`) on the message or
  inside it.
- A message's text is in `[data-slot="aui_assistant-message-content"]` or
  `[data-slot="aui_user-message-text"]`. If neither is there, the plugin reads the whole message.

A MutationObserver notices new and streaming messages, and the plugin also re-reads when
`host.state.busy` turns false. Aperture's overlay for an edited reply goes in a slot appended
inside that message. The host's own copy is hidden with a stylesheet while the overlay shows, and
comes back when the plugin unloads.

## Limits

- Diagrams in an Aperture card show as code: Mermaid is not bundled, to keep `plugin.js` one
  file of about 640 kB.
- A `fork` is a new session that is sent the visible thread as text. It is not a server-side
  branch of the chat.
- The overlay draws with its own copy of React and ReactDOM in its own Shadow DOM, because Hermes
  does not give plugins `react-dom`. The drawer pane uses Hermes's React.
