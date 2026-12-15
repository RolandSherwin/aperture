---
name: verify-aperture
description: Use when an Aperture UI change must be proven live; it drives the built replay page in headless Chromium with real mouse selection, Ring, polar flick and reselect-after-edit input, and writes screenshot and contact-sheet evidence to a temp dir.
entry: node .agents/skills/verify-aperture/bin/verify-aperture.mjs
---

# verify-aperture

Live UAT for Aperture. It serves the built replay page (`adapters/replay/dist`) on loopback,
opens it in headless Chromium on a paused page clock, and drives it only with real Playwright
pointer and keyboard input (`page.mouse.move/down/up`, `page.keyboard`). It never uses
`locator.click()`, `element.click()`, `dispatchEvent` or a scripted selection, so a pass means a
hand could do the same thing.

Build the page first: `npm run build:replay`.

## Commands

Run each one as `node .agents/skills/verify-aperture/bin/verify-aperture.mjs <command>`. Use `--help` to print usage.

| Command | What it does |
| --- | --- |
| `doctor` | Checks that Chromium resolves and `--version` runs (it prints the version), that `playwright-core` resolves, and that `adapters/replay/dist/index.html` exists. |
| `launch [--trace rewrite] [--skin lens]` | Opens the replay page (manual play), confirms the Aperture host (`[data-aperture-host]`) and turns (`[data-aperture-turn]`) are there, prints the URL, then closes. |
| `drive [--out DIR] [--json]` | The main proof, described below. |
| `screenshot [--trace rewrite] [--out DIR]` | Writes one screenshot of the page into the evidence dir and prints its path. |
| `cleanup` | Removes every `verify-aperture-*` dir under the OS temp dir (only those) and prints how many it removed. |

### `drive`

Each step is real pointer input on a fresh page that has a paused clock:

1. **selection** (`rewrite` trace): a mouse drag across the first paragraph of turn 2 selects more than 20 characters, and the Handle appears. Saves `01-selection.png`.
2. **ring open**: press and release on the Handle's centre opens the Ring. Saves `02-ring.png`.
3. **polar flick** (`variants` trace): drag-select the "If the job throws" paragraph and open the Ring. Moving into the Diagram key's well (radius 45) fans its options. Then press on Diagram's well, fling past the arc to radius 150 on Table's angle, and release. The recorded reply must render a `table`. Saves `03-flick.png`.
4. **output card** (`note` trace): the petal and passage come from the trace's script, which uses the first petal click with an `attach` exchange. Drag-select that passage, open the Ring, then press and release on the petal. Its reply must show as a finished output card (`[data-aperture-note]`) with a drawn diagram. Saves `04-card.png`.
5. **reselect after edit** (`reselect` trace): the page is given host tokens (`--aperture-host-ink`, `-ink-muted`, `-edge`, `-accent`, `-font`, `-mono` on `<html>`). Drag-select the "Start with a read-through cache" paragraph, open the Ring and press Condense; the recorded reply must land in the turn's overlay. Then drag-select the "Invalidate on writes" paragraph inside that overlay's shadow root: the Handle must appear (saves `05-reselect.png`), and Condense there must land the second reply with the first still in place (saves `06-second-edit.png`). Each token must then be what the Ring's shadow root computes, and the edited turn's text must be in the host's ink.
6. **reselect after edit, shadow root's own selection**: step 5 again on a fresh page with `Selection.prototype.getComposedRanges` removed first, as in a Chromium (an older Electron) without it, so the shadow root's own `getSelection()` must carry the reselection. No screenshots.

Steps 5 and 6 set the tokens and remove `getComposedRanges` with `page.evaluate`, which prepares the page; every selection and press is still the real pointer.

After each page, the step checks that `failures` is empty (no page errors, no console errors, no requests off loopback) and that `data-replay-gap` is unset. If a step can't be done with the real pointer, it fails and names the reason. It never falls back to a shortcut.

The step screenshots are then tiled two to a row with captions into `contact-sheet.png`. This happens in the same Chromium, with no extra dependency.

## Evidence

By default the evidence lands in a fresh `verify-aperture-XXXXXX` dir under the OS temp dir (`os.tmpdir()`). `--out DIR` picks another dir, but one inside the repo is refused, so a run never dirties the working tree. `cleanup` removes the temp dirs.

## `--json` output

`drive --json` prints a single line:

```json
{"v":1,"kind":"live","ok":true,"evidence":"<dir>","screenshots":["<dir>/01-selection.png","..."],"contactSheet":"<dir>/contact-sheet.png","steps":[{"name":"selection","ok":true,"detail":"..."}]}
```

`kind` is always `live`, because a real browser drove the built page. `ok` is true only when every step passed and all six screenshots were written.

## Environment

- `CHROMIUM_BIN`: the Chromium binary to drive, checked first (for example `CHROMIUM_BIN=/usr/bin/chromium`).
- `CHROME`: checked next.
- If neither is set, the first of `chromium`, `chromium-browser` or `google-chrome` on `PATH` is used.

## Exit codes

- `0`: every check or step passed.
- `1`: a check or step failed, or the browser could not launch.
- `2`: a usage error: an unknown command, a bad option, or `--out` inside the repo. The message names the fix.
