import { APERTURE_ORIGINAL_ATTR, APERTURE_TURN_ATTR } from "@aperture/ui";

import type { ReplayTarget, ScriptStep } from "./trace";

/** A script step that cannot be performed on the page as it stands. */
export class ReplayScriptError extends Error {
  override readonly name = "ReplayScriptError";
}

/** The range of `quote` inside one turn's own rendering, across however many text nodes it spans. */
export function quoteRange(doc: Document, turnId: string, quote: string): Range {
  const original = doc.querySelector(`[${APERTURE_TURN_ATTR}="${CSS.escape(turnId)}"] [${APERTURE_ORIGINAL_ATTR}]`);
  if (!original) throw new ReplayScriptError(`select: turn "${turnId}" is not on the page.`);
  const walker = doc.createTreeWalker(original, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  const whole = nodes.map((node) => node.data).join("");
  const from = whole.indexOf(quote);
  if (from === -1) throw new ReplayScriptError(`select: turn "${turnId}" has no text "${quote}".`);
  const to = from + quote.length;
  const range = doc.createRange();
  let offset = 0;
  for (const node of nodes) {
    const end = offset + node.data.length;
    if (from >= offset && from < end) range.setStart(node, from - offset);
    if (to > offset && to <= end) range.setEnd(node, to - offset);
    offset = end;
  }
  return range;
}

/** Selects `quote` inside one turn's own rendering. */
function selectQuote(doc: Document, turnId: string, quote: string) {
  const range = quoteRange(doc, turnId, quote);
  const selection = doc.getSelection();
  if (!selection) throw new ReplayScriptError("select: the document has no selection.");
  selection.removeAllRanges();
  selection.addRange(range);
}

const CONTROL: Record<"petal" | "queue", (id: string) => string> = {
  petal: (id) => `[data-aperture-petal="${CSS.escape(id)}"]`,
  queue: () => '[role="region"] > button:last-child',
};

/** Finds a ring control inside Aperture's shadow roots. */
export function findControl(doc: Document, target: ReplayTarget): HTMLElement {
  const [kind, id = ""] = target.split(":") as ["petal" | "queue", string];
  const selector = CONTROL[kind](id);
  for (const host of doc.querySelectorAll("[data-aperture-host]")) {
    const control = host.shadowRoot?.querySelector<HTMLElement>(selector);
    if (control) return control;
  }
  throw new ReplayScriptError(`click: no ring control "${target}" is showing.`);
}

/** The events a real pointer produces over a control and a press on it. */
function press(control: HTMLElement, shiftKey: boolean) {
  const box = control.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, shiftKey, bubbles: true, cancelable: true, composed: true };
  const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
  control.dispatchEvent(new PointerEvent("pointerover", pointer));
  control.dispatchEvent(new PointerEvent("pointerenter", { ...pointer, bubbles: false }));
  control.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, button: 0, buttons: 1 }));
  control.dispatchEvent(new MouseEvent("mousedown", { ...at, button: 0, buttons: 1 }));
  control.dispatchEvent(new PointerEvent("pointerup", { ...pointer, button: 0 }));
  control.dispatchEvent(new MouseEvent("mouseup", { ...at, button: 0 }));
  control.dispatchEvent(new MouseEvent("click", { ...at, button: 0, detail: 1 }));
}

function perform(doc: Document, step: ScriptStep) {
  switch (step.kind) {
    case "select":
      return selectQuote(doc, step.turnId, step.quote);
    case "click":
      return press(findControl(doc, step.target), step.shift === true);
    case "deselect":
      return doc.getSelection()?.removeAllRanges();
    case "end":
      doc.documentElement.dataset["replay"] = "done";
      return;
  }
}

/**
 * Plays a script on timers alone, so a controlled clock decides every moment of it. The page's
 * root element reports the run: `data-replay-duration-ms` at the start, `data-replay="done"` at the end.
 */
export function playScript(script: ReadonlyArray<ScriptStep>, onError: (error: Error) => void, doc: Document = document) {
  const root = doc.documentElement;
  root.dataset["replay"] = "playing";
  root.dataset["replayDurationMs"] = String(script.at(-1)?.atMs ?? 0);
  let failed = false;
  for (const step of script) {
    setTimeout(() => {
      if (failed) return;
      try {
        perform(doc, step);
      } catch (error) {
        failed = true;
        root.dataset["replay"] = "failed";
        onError(error instanceof Error ? error : new ReplayScriptError(String(error)));
      }
    }, step.atMs);
  }
}
