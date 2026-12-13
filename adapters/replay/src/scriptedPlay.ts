import { APERTURE_NOTE_TURN_ATTR, APERTURE_ORIGINAL_ATTR, APERTURE_SLOT_ATTR, APERTURE_TURN_ATTR } from "@aperture/ui";

import { TYPE_CHAR_MS, type ReplayTarget, type ScriptStep } from "./trace";

/** A script step that cannot be performed on the page as it stands. */
export class ReplayScriptError extends Error {
  override readonly name = "ReplayScriptError";
}

/**
 * Where a turn's own text is drawn: the turn's original rendering, or, for a reply that came back as
 * a finished note, that note's card.
 */
export function passageRoot(doc: Document, turnId: string): Element | null {
  const id = CSS.escape(turnId);
  const own = doc.querySelector(`[${APERTURE_TURN_ATTR}="${id}"] [${APERTURE_ORIGINAL_ATTR}]`);
  if (own) return own;
  // an edited turn and its notes are drawn in the turn slot's shadow root
  for (const slot of doc.querySelectorAll(`[${APERTURE_SLOT_ATTR}]`)) {
    const note = slot.shadowRoot?.querySelector(`[${APERTURE_NOTE_TURN_ATTR}="${id}"]`);
    if (note) return note;
  }
  return null;
}

/** The range of `quote` inside one turn's own rendering, across however many text nodes it spans. */
export function quoteRange(doc: Document, turnId: string, quote: string): Range {
  const original = passageRoot(doc, turnId);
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
  // setBaseAndExtent, unlike addRange, also takes a range inside a shadow root (a note in a turn slot)
  selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
}

const CONTROL: Record<"petal" | "queue", (id: string) => string> = {
  petal: (id) => `[data-aperture-petal="${CSS.escape(id)}"]`,
  queue: () => '[role="region"] > button:last-child',
};

/** The name a viewer reads on a control: its aria-label, else its text. */
const nameOf = (el: Element) => el.getAttribute("aria-label")?.trim() || el.textContent?.trim() || "";

/** The first control in `root` that a selector or, for `control:<name>`, its name picks out. */
function pick(root: ParentNode, kind: string, id: string): HTMLElement | null {
  if (kind === "petal" || kind === "queue") return root.querySelector<HTMLElement>(CONTROL[kind](id));
  for (const el of root.querySelectorAll<HTMLElement>("button, [role], textarea, input, select, [aria-label]")) {
    if (nameOf(el) === id) return el;
  }
  return null;
}

/** Finds a control inside Aperture's shadow roots. */
export function findControl(doc: Document, target: ReplayTarget): HTMLElement {
  const split = target.indexOf(":");
  const kind = target.slice(0, split);
  const id = target.slice(split + 1);
  for (const host of doc.querySelectorAll("[data-aperture-host]")) {
    const control = host.shadowRoot && pick(host.shadowRoot, kind, id);
    if (control) return control;
  }
  throw new ReplayScriptError(`no control "${target}" is showing.`);
}

/** The pointer arriving over a control, as a real mouse reports it. */
function hover(control: HTMLElement) {
  const box = control.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, bubbles: true, cancelable: true, composed: true };
  const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
  control.dispatchEvent(new PointerEvent("pointerover", pointer));
  control.dispatchEvent(new PointerEvent("pointerenter", { ...pointer, bubbles: false }));
  control.dispatchEvent(new MouseEvent("mouseover", at));
  control.dispatchEvent(new PointerEvent("pointermove", pointer));
  control.dispatchEvent(new MouseEvent("mousemove", at));
}

/** One typed character at the end of a text field, through the native setter so React sees the input. */
function typeChar(field: HTMLElement, char: string) {
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) throw new ReplayScriptError("type: the target is not a text field.");
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  field.focus();
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, field.value + char);
  field.setSelectionRange(field.value.length, field.value.length);
  field.scrollTop = field.scrollHeight; // a browser keeps the caret in view as a person types
  field.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: char, inputType: "insertText" }));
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
    case "hover":
      return hover(findControl(doc, step.target));
    case "type":
      return typeChar(findControl(doc, step.target), step.text);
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
  // a typed text becomes one step per character, so the field fills as a person types it
  const timed = script.flatMap((step): ScriptStep[] =>
    step.kind === "type" ? [...step.text].map((char, i) => ({ ...step, atMs: step.atMs + i * (step.charMs ?? TYPE_CHAR_MS), text: char })) : [step],
  );
  for (const step of timed) {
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
