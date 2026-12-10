# Aperture action ring: Claude Code mod spike

Select transcript text, type `/aperture`, then pick Tighten, Plainer or Expand.
The ring is a band above the prompt. The rewrite is one `$.model.fork` whose
prompt is appended to the session's own transcript, so the cached prefix is
unchanged. The reply draws as a word diff under its transcript row, and
"Use as prompt" appends the rewrite to the prompt box.

Load: `claude --plugin-dir adapters/claude-code-mod`
Check: `claude plugin validate adapters/claude-code-mod`
Test: `claude plugin test adapters/claude-code-mod` (2 mock tests)

## API check

Checked against `anthropics/claude-code` `mods/types/claude-code.d.ts` (fetched 2026-12-11, 25,890 lines) and the Mods docs at code.claude.com/docs/en/plugins/mods. Every name the hooks use is declared there. `claude plugin validate` passes on CLI 2.1.327.

## Findings

Mock = `$.ui.mount` on that surface. Nothing here was run live.

- Terminal (mock): the band and the card mount. Client is drawn here, but the ring uses the band because it is the one site all three apps draw.
- Desktop (mock and docs): the band and card mount. Docs say Desktop draws a Button's `children`; the ring passes only `label`, so check the button text live.
- VS Code (mock and docs): docs say VS Code ignores `hotkey` and `plain`, so the ring is click-only. Client is not drawn there, which rules it out.
- Unverified everywhere: whether the selection survives moving focus to the prompt to type `/aperture`. `$.ui.selection()` returns nothing when it is gone, and the command says so.

## Open issues

- #101312 (open): a mod cannot add an action to the selection menu. Workable, not a dealbreaker: the cost is two steps (select, then `/aperture`) instead of one click at the selection.
- #101090 (closed as a duplicate of #100645, which is closed NOT_PLANNED): mod-drawn text cannot be selected on Desktop. The core path avoids copying by accepting through `prompt.fill`, but the rewrite card cannot be quoted. Workable for the spike; a real gap for quoting.

## Known gaps (not fixed here)

- The diff is a card under the reply, not inline over the passage. "In place" here means the same transcript row.
- "Use as prompt" reports every refusal as "the prompt box is not open". `prompt.fill` returns `refusal` (`no_composer`, `dialog`, `unanswered`), and `unanswered` may still have landed the text.
- A fork reads the whole session transcript from cache. After `/model` or a cache lapse, the first fork is billed afresh.
