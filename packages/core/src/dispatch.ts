import { type ApertureCapabilityHost, negotiateApertureCapabilities } from "./capabilities.ts";
import { formatApertureBatchPrompt } from "./queue.ts";
import { expandSelectionScope } from "./projection.ts";
import {
  APERTURE_DEFAULT_ROUTE,
  type ApertureQueuedEditInput,
  type ApertureRun,
  type ApertureSelection,
} from "./types.ts";

/** What a run needs from its host: the send path, the optional queue, and the optional capability routes. */
export interface ApertureDispatchTarget<Selection extends ApertureSelection> extends ApertureCapabilityHost {
  readonly send: (prompt: string) => void;
  readonly formatCitation: (selection: Selection) => string;
  readonly queueEdit?: ((edit: ApertureQueuedEditInput) => void) | undefined;
}

type Transport = (prompt: string) => void;

/**
 * Runs a Petal on a Selection. The output picks the prompt: `replace` and `attach` send an In-place
 * edit the Projection folds back into the passage, `drawer` sends the citation and instruction alone.
 * The runner picks the transport, each falling back to what the host negotiated:
 *   inline → the thread (`queueEdit` when staged) · blind → `runBlind ?? send` · fork → `openSideChat ?? send`
 * and a `drawer` output outside a blind run opens `openDrawer ?? openSideChat ?? send`.
 */
export function dispatchApertureRun<Selection extends ApertureSelection>(
  adapter: ApertureDispatchTarget<Selection>,
  selection: Selection,
  run: ApertureRun,
  staged: boolean,
): void {
  const runner = run.runner ?? APERTURE_DEFAULT_ROUTE.runner;
  const output = run.output ?? APERTURE_DEFAULT_ROUTE.output;
  const can = negotiateApertureCapabilities(adapter);
  const send: Transport = (prompt) => adapter.send(prompt);
  // Negotiation only admits a member that is there, so each call below reaches the host's own method.
  const blind: Transport = can.blindVerify ? (prompt) => adapter.runBlind?.(prompt) : send;
  const fork: Transport = can.sideChat ? (prompt) => adapter.openSideChat?.(prompt) : send;
  const drawer: Transport = can.drawer ? (prompt) => adapter.openDrawer?.(prompt) : fork;
  const citation = adapter.formatCitation(selection);

  if (output === "drawer") {
    const transports: Readonly<Record<typeof runner, Transport>> = { inline: drawer, blind, fork: drawer };
    transports[runner](`${citation}${run.instruction}`);
    return;
  }
  const scoped = expandSelectionScope(selection.markdown, selection, run.scope);
  const edit: ApertureQueuedEditInput = {
    targetId: selection.targetId,
    op: run.op,
    label: run.label,
    mode: output,
    scope: scoped.scope,
    citedText: scoped.text,
    start: scoped.start,
    end: scoped.end,
    direction: run.direction,
    instruction: run.instruction,
    formattedCitation: citation,
  };
  if (runner === "inline" && staged && adapter.queueEdit) {
    adapter.queueEdit(edit);
    return;
  }
  const transports: Readonly<Record<typeof runner, Transport>> = { inline: send, blind, fork };
  transports[runner](formatApertureBatchPrompt([edit]));
}
