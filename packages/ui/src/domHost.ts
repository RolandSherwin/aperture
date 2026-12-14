import {
  type ApertureHostAdapter,
  type ApertureKeyEvent,
  type ApertureSelection,
  type ApertureStorage,
  type ApertureTurn,
  type ApertureTurnOverlay,
  extractBlockquoteCitation,
  formatBlockquoteCitation,
  apertureCrashMessage,
  reanchorQuote,
} from "@aperture/core";

import { apertureTrail } from "./pageTrail";

/** The live list of turns a DOM chat page shows. */
export interface ApertureTurnFeed {
  readonly subscribe: (listener: (turns: ReadonlyArray<ApertureTurn>) => void) => () => void;
}

/** Marks the element whose shadow root holds the ring, queue tray and edit chrome. */
const boxOf = (rect: DOMRect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });

/** The nearest scrolling ancestor's box: the pane of the host a turn is read in. */
const scrollerOf = (element: Element) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return undefined;
};
const paneOf = (element: Element) => {
  const pane = scrollerOf(element);
  return pane ? boxOf(pane.getBoundingClientRect()) : undefined;
};

export const APERTURE_HOST_ATTR = "data-aperture-host";
export const APERTURE_TURN_ATTR = "data-aperture-turn";
export const APERTURE_ORIGINAL_ATTR = "data-aperture-original";
export const APERTURE_SLOT_ATTR = "data-aperture-slot";
/** On a finished note's card: the id of the reply it shows, so a selection in it edits that reply. */
export const APERTURE_NOTE_TURN_ATTR = "data-aperture-note-turn";

/** Web Storage-backed key store. Only the host layer is allowed to touch it. */
export function createDomStorage(storage: Storage, prefix = ""): ApertureStorage {
  const listeners = new Set<() => void>();
  return {
    get: (key) => {
      try {
        return storage.getItem(prefix + key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        storage.setItem(prefix + key, value);
      } catch (error) {
        console.warn("[aperture] storage write failed", error);
      }
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Builds a selection from a quote the user marked inside a turn, anchored in that turn's markdown. */
export function selectionFromQuote(input: {
  readonly turnId: string;
  readonly markdown: string;
  readonly quote: string;
  readonly context: string;
  readonly anchor?: ApertureSelection["anchor"];
  readonly outside?: boolean;
  /** The quote is the markdown's own text, whitespace and all (a whole note), not text read off the page. */
  readonly verbatim?: boolean;
}): ApertureSelection | null {
  const quote = input.verbatim ? input.quote.trim() : input.quote.replace(/\s+/gu, " ").trim();
  if (!quote) return null;
  const span = reanchorQuote(input.markdown, { text: quote, start: 0, context: input.context });
  return {
    targetId: input.turnId,
    text: quote,
    start: span?.start ?? 0,
    end: span?.end ?? quote.length,
    context: input.context,
    markdown: input.markdown,
    ...(input.anchor ? { anchor: input.anchor } : {}),
    ...(input.outside ? { outside: true } : {}),
  };
}

/**
 * The edited turn must read as the host's own text, so the slot carries the host's font, type size, line
 * height and the gap it leaves between two paragraphs, measured on the host's copy of the turn.
 */
function matchHostText(slot: HTMLElement, original: HTMLElement) {
  const first = original.querySelector<HTMLElement>("p");
  if (!first || slot.style.getPropertyValue("--aperture-host-text-size")) return;
  const style = getComputedStyle(first);
  const px = (value: string) => (value.endsWith("px") ? parseFloat(value) : NaN);
  const next = first.nextElementSibling;
  const [above, below] = [first.getBoundingClientRect(), next?.getBoundingClientRect()];
  // Measured between two paragraphs when the host shows them; a hidden or lone paragraph gives its margins.
  const measured = below && above.height > 0 && below.height > 0 ? below.top - above.bottom : NaN;
  const gap = Number.isFinite(measured) && measured >= 0 ? measured : Math.max(px(style.marginTop), px(style.marginBottom));
  const set = (name: string, value: number) => Number.isFinite(value) && slot.style.setProperty(name, `${value}px`);
  slot.style.setProperty("--aperture-host-font", style.fontFamily);
  set("--aperture-host-text-size", px(style.fontSize));
  set("--aperture-host-leading", px(style.lineHeight));
  set("--aperture-host-block-gap", gap);
  for (const level of [1, 2, 3, 4, 5, 6]) {
    const heading = original.querySelector(`h${level}`);
    if (!heading) continue;
    const look = getComputedStyle(heading);
    set(`--aperture-host-h${level}-size`, px(look.fontSize));
    set(`--aperture-host-h${level}-leading`, px(look.lineHeight));
    slot.style.setProperty(`--aperture-host-h${level}-weight`, look.fontWeight);
  }
}

const unspaced = (text: string) => text.replace(/\s+/gu, "");

/**
 * The host's own rendering of a code block whose text is `text`, in the hidden original copy of the
 * turn that `from` is drawn in. An edited turn shows it in place of a plain block, so an edit never
 * strips the host's syntax colours. Null when the turn has no such block (code an edit wrote).
 */
export function hostCodeBlock(from: Node, text: string): HTMLPreElement | null {
  const root = from.getRootNode();
  const slot = root instanceof ShadowRoot ? root.host : from.parentElement;
  const original = slot?.closest(`[${APERTURE_TURN_ATTR}]`)?.querySelector(`[${APERTURE_ORIGINAL_ATTR}]`);
  const want = unspaced(text);
  for (const pre of original?.querySelectorAll("pre") ?? []) {
    if (unspaced(pre.textContent ?? "") === want && pre.querySelector("[style]")) return pre;
  }
  return null;
}

function overlaySlot(turnId: string, root: ParentNode): ApertureTurnOverlay<HTMLElement> | null {
  const turn = root.querySelector<HTMLElement>(`[${APERTURE_TURN_ATTR}="${CSS.escape(turnId)}"]`);
  const slot = turn?.querySelector<HTMLElement>(`[${APERTURE_SLOT_ATTR}]`);
  const original = turn?.querySelector<HTMLElement>(`[${APERTURE_ORIGINAL_ATTR}]`);
  if (!turn || !slot) return null;
  if (original) matchHostText(slot, original);
  return {
    container: slot,
    setOriginalHidden: (hidden) => {
      if (original) original.hidden = hidden;
    },
    dispose: () => slot.replaceChildren(),
  };
}

const WORD = /[\p{L}\p{N}_]/u;

/**
 * Widens [start, end) of `text` to whole words: a drag that starts or ends inside a word takes the
 * whole word, as a reader means it, so a quote never starts or stops mid-word.
 */
export function snapToWords(text: string, start: number, end: number): { start: number; end: number } {
  let from = start;
  let to = end;
  while (from > 0 && from < text.length && WORD.test(text[from - 1]!) && WORD.test(text[from]!)) from--;
  while (to > 0 && to < text.length && WORD.test(text[to - 1]!) && WORD.test(text[to]!)) to++;
  return { start: from, end: to };
}

/** Marks Aperture's own controls inside an edited turn (its edit bar, status line, note headers): never part of a quote. */
export const APERTURE_CHROME_ATTR = "data-aperture-chrome";

/**
 * The text a selection covers inside `root`, the turn's own text, without any control drawn in or
 * beside it, and widened to whole words at both ends.
 */
function quotedText(range: Range, root: Node): string {
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: Array<{ text: string; start: number; end: number; block: Element | null }> = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node) || node.parentElement?.closest(`[${APERTURE_CHROME_ATTR}], button`)) continue;
    const text = node.textContent ?? "";
    parts.push({
      text,
      start: node === range.startContainer ? range.startOffset : 0,
      end: node === range.endContainer ? range.endOffset : text.length,
      block: node.parentElement?.closest(BLOCK_SELECTOR) ?? null,
    });
  }
  const first = parts[0];
  const last = parts.at(-1);
  if (!first || !last) return "";
  first.start = snapToWords(first.text, first.start, first.end).start;
  last.end = snapToWords(last.text, last.start, last.end).end;
  // Two blocks meet at a line break, as in the Markdown, never run together ("in time.Next").
  return parts.map((part, index) => (index > 0 && part.block !== parts[index - 1]!.block ? "\n" : "") + part.text.slice(part.start, part.end)).join("");
}

const BLOCK_SELECTOR = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, [role=heading]";

const HEADING = /^H([1-6])$/u;
const HEADING_SELECTOR = "h1, h2, h3, h4, h5, h6, [role=heading]";
/** A heading's level, from its tag or its `aria-level` (an edited turn draws headings as `role=heading`); null for any other element. */
const headingLevel = (element: Element) => {
  const tag = HEADING.exec(element.tagName)?.[1];
  if (tag) return Number(tag);
  return element.getAttribute("role") === "heading" ? Number(element.getAttribute("aria-level") ?? 2) : null;
};
/** A list item counts as chosen whole once a selection inside it covers at least this share of its text. */
const LIST_ITEM_SHARE = 0.5;

/**
 * The part of the turn an edit on this selection acts on, when it is more than the selection: a selected
 * heading means its whole section (up to the next heading of its level or above), a bold lead its topic,
 * and most of one list item means the whole item. `quote` is the item's text when it takes the item.
 */
function scopeOf(range: Range, textRoot: Node, quote: string): { range: Range; quote: string } | null {
  const within = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    return element && textRoot.contains(element) ? element : null;
  };
  const start = within(range.startContainer);
  const heading = start?.closest(HEADING_SELECTOR);
  if (heading && textRoot.contains(heading)) {
    const level = headingLevel(heading)!;
    let last: Element = heading;
    for (let next = heading.nextElementSibling; next; next = next.nextElementSibling) {
      const nextLevel = headingLevel(next);
      if (nextLevel !== null && nextLevel <= level) break;
      last = next;
    }
    if (last === heading) return null;
    const section = (range.startContainer.ownerDocument ?? document).createRange();
    section.setStartBefore(heading);
    section.setEndAfter(last);
    return { range: section, quote };
  }
  // A bold lead names its topic, as core reads it: a list item's lead takes the item and its sub-items;
  // a bold line standing alone takes what follows up to the next heading or bold line like it.
  const strong = start?.closest("strong, b");
  const leadBlock = strong?.parentElement?.closest("li, p");
  const flatText = (element: Element) => (element.textContent ?? "").replace(/\s+/gu, " ").trim();
  if (strong && leadBlock && textRoot.contains(leadBlock) && flatText(strong) && flatText(leadBlock).startsWith(flatText(strong))) {
    const topic = (range.startContainer.ownerDocument ?? document).createRange();
    const standsAlone = (block: Element) => {
      const lead = block.querySelector("strong, b");
      return block.tagName === "P" && lead !== null && /^[:.]?$/u.test(flatText(block).slice(flatText(lead).length).trim()) && flatText(block).startsWith(flatText(lead));
    };
    if (leadBlock.tagName === "LI") {
      topic.selectNodeContents(leadBlock);
    } else if (standsAlone(leadBlock)) {
      let last: Element = leadBlock;
      for (let next = leadBlock.nextElementSibling; next && headingLevel(next) === null && !standsAlone(next); next = next.nextElementSibling) last = next;
      topic.setStartBefore(leadBlock);
      topic.setEndAfter(last);
    } else {
      topic.selectNodeContents(leadBlock);
    }
    return { range: topic, quote };
  }
  const item = start?.closest("li");
  const endItem = within(range.endContainer)?.closest("li");
  if (!item || item !== endItem || !textRoot.contains(item)) return null;
  const whole = (item.textContent ?? "").replace(/\s+/gu, " ").trim();
  if (quote.length >= whole.length || quote.length < whole.length * LIST_ITEM_SHARE) return null;
  const all = (range.startContainer.ownerDocument ?? document).createRange();
  all.selectNodeContents(item);
  return { range: all, quote: whole };
}

const SCOPE_HIGHLIGHT = "aperture-scope";
const SCOPE_STYLE_ID = "aperture-scope-style";

/** Paints the scope over the host's own text (an edited turn's shadow root has the rule in Aperture's styles). */
function showScope(doc: Document, range: Range | null) {
  const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const HighlightCtor = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!highlights || !HighlightCtor) return;
  if (!range) return void highlights.delete(SCOPE_HIGHLIGHT);
  if (!doc.getElementById(SCOPE_STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = SCOPE_STYLE_ID;
    style.textContent = `::highlight(${SCOPE_HIGHLIGHT}){background-color:color-mix(in srgb,var(--aperture-host-accent,#6b8afd) 22%,transparent)}`;
    doc.head.append(style);
  }
  highlights.set(SCOPE_HIGHLIGHT, new HighlightCtor(range));
}

const MIN_SELECTION_LENGTH = 3;
const SELECTION_PAUSE_MS = 110;

/** A DOM chat page host: eight members, nothing else, and no host-specific import. */
export function createDomHostAdapter(options: {
  readonly feed: ApertureTurnFeed;
  readonly send: (prompt: string) => void;
  readonly storage: ApertureStorage;
  readonly root?: Document;
  /** False where no ring can open (a read-only view): selections are read, and nothing is painted. */
  readonly highlightScope?: boolean;
}): ApertureHostAdapter<ApertureSelection, HTMLElement> {
  const doc = options.root ?? document;
  const turnsNow = { current: [] as ReadonlyArray<ApertureTurn> };
  return {
    subscribeTurns: (listener) => options.feed.subscribe(listener),
    subscribeSelection: (report) => {
      // Whether the last read reported a passage: a read that loses it is worth recording, a click is not.
      let holding = false;
      const listener: typeof report = (selection) => {
        if (!selection) showScope(doc, null);
        holding = selection !== null;
        report(selection);
      };
      /**
       * `ended` is true when the reader just finished a selection (the pointer came up, or a keyboard
       * selection stood still); otherwise the page is reading the same selection again (a scroll or a
       * change). The trail records why a finished selection was dropped, and why a held one was lost.
       */
      const read = (ended: boolean) => {
        try {
          readNow(ended);
        } catch (error) {
          // A reader that throws (an API an older browser lacks, say) is said, not left to the console.
          let spot: { left: number; top: number } | undefined;
          try {
            const box = doc.getSelection()?.focusNode?.parentElement?.getBoundingClientRect();
            if (box) spot = { left: Math.round(box.left), top: Math.round(box.bottom) };
          } catch {
            spot = undefined;
          }
          const message = apertureCrashMessage(error);
          apertureTrail.record({ kind: "crash", step: "reader", detail: message, why: { kind: "crash", message, reader: true }, ...(spot ? { spot } : {}) });
        }
      };
      const readNow = (ended: boolean) => {
        const selection = doc.getSelection();
        // An edited turn is drawn in its overlay's shadow root, where the document's own selection
        // cannot see; the composed range can, given the overlays' roots.
        const overlays = [...doc.querySelectorAll(`[${APERTURE_SLOT_ATTR}]`)].flatMap((slot) => (slot.shadowRoot ? [slot.shadowRoot] : []));
        const chosen = selection && selection.rangeCount > 0 ? selection : null;
        // A browser without composed ranges still gives the document's own range, as before.
        const composed = chosen?.getComposedRanges ? chosen.getComposedRanges({ shadowRoots: overlays })[0] : chosen?.getRangeAt(0);
        // The document calls a selection inside a shadow root collapsed, so only one in the page itself is held to that.
        const inside = composed ? overlays.some((overlay) => overlay === composed.startContainer.getRootNode()) : false;
        const range = composed && !composed.collapsed && (inside || !selection!.isCollapsed) ? doc.createRange() : null;
        range?.setStart(composed!.startContainer, composed!.startOffset);
        range?.setEnd(composed!.endContainer, composed!.endOffset);
        const host = range && !range.collapsed ? range.commonAncestorContainer : undefined;
        const root = host?.getRootNode();
        const inOverlay = root instanceof ShadowRoot;
        const element = host instanceof Element ? host : host?.parentElement;
        const turnEl = (inOverlay ? root.host : element)?.closest<HTMLElement>(`[${APERTURE_TURN_ATTR}]`);
        const turn = turnEl ? turnsNow.current.find((entry) => entry.id === turnEl.getAttribute(APERTURE_TURN_ATTR)) : undefined;
        // Focus moving into Aperture's own controls (the action editor's prompt field) collapses the page
        // selection; the passage the ring acts on still holds until focus or a selection returns to the page.
        if (!host && doc.activeElement?.closest(`[${APERTURE_HOST_ATTR}]`)) {
          if (holding) apertureTrail.record({ kind: "selection", step: "held", detail: "focus is in Aperture's own controls, so the passage stands" });
          return;
        }
        const spot = () => {
          const lines = range ? [...range.getClientRects()].filter((line) => line.width > 0) : [];
          const box = lines.at(-1) ?? range?.getBoundingClientRect();
          return box ? { left: Math.round(box.left), top: Math.round(box.bottom) } : undefined;
        };
        const lose = (detail: string) => {
          if (holding && !ended) apertureTrail.record({ kind: "selection", step: "lost", detail });
          listener(null);
        };
        const drop = (cause: "short" | "controls" | "notReply", detail: string) => {
          if (!ended) return lose(detail);
          const at = spot();
          apertureTrail.record({ kind: "selection", step: "dropped", detail, why: { kind: "dropped", cause }, ...(at ? { spot: at } : {}) });
          listener(null);
        };
        if (!range || !host) return lose("the page's selection is empty or collapsed");
        if (!turnEl) {
          // Only inside the thread, the pane that holds marked replies (an agent's work rows, say): a
          // selection in a sidebar or the composer is none of Aperture's business.
          // Any scrolling ancestor counts: the nearest may be a code or tool-output block scrolling sideways.
          let inThread = false;
          for (let pane = element ? scrollerOf(element) : undefined; pane && !inThread; pane = scrollerOf(pane)) {
            inThread = pane.querySelector(`[${APERTURE_TURN_ATTR}]`) !== null;
          }
          const at = spot();
          if (ended && inThread) {
            apertureTrail.record({ kind: "selection", step: "outside", detail: "finished in the thread, outside any reply Aperture marks", why: { kind: "notMarked" }, ...(at ? { spot: at } : {}) });
          }
          return lose("the selection is outside any reply Aperture marks");
        }
        if (!turn) {
          const id = turnEl.getAttribute(APERTURE_TURN_ATTR) ?? "";
          const at = spot();
          if (ended && !holding) {
            apertureTrail.record({ kind: "selection", step: "unknownTurn", detail: `turn ${id} is not in this overlay's feed`, why: { kind: "notLoaded" }, ...(at ? { spot: at } : {}) });
          }
          return lose(`its turn ${id} is not in the feed this read`);
        }
        if (turn.role !== "assistant") return drop("notReply", `turn ${turn.id} is a ${turn.role} turn`);
        // A plain click, or a slip of a character or two, is not a passage to act on.
        const length = range.toString().trim().length;
        if (length < MIN_SELECTION_LENGTH) return drop("short", `${length} characters selected, ${MIN_SELECTION_LENGTH} needed`);
        // A finished note or diagram is a passage of its own, edited in place as its reply; one still
        // being written is named, not refused silently.
        const note = element?.closest<HTMLElement>("[data-aperture-note]") ?? null;
        const noteId = note?.getAttribute(APERTURE_NOTE_TURN_ATTR) ?? null;
        const noteTurn = noteId ? turnsNow.current.find((entry) => (entry.meta?.messageId ?? entry.id) === noteId) : undefined;
        const outside = note !== null && !noteTurn;
        // Only the turn's own text is quoted: not the host's toolbar beside it, nor Aperture's controls.
        const textRoot = note ?? (inOverlay ? (root.querySelector("[data-aperture-message]") ?? root) : (turnEl.querySelector(`[${APERTURE_ORIGINAL_ATTR}]`) ?? turnEl));
        const raw = quotedText(range, textRoot);
        const kept = raw.trim().length;
        if (kept < MIN_SELECTION_LENGTH) {
          return drop("controls", `${length} characters selected, ${kept} left after buttons and Aperture's controls are taken out`);
        }
        const block = element?.closest(BLOCK_SELECTOR);
        const context = block?.textContent ?? raw;
        const scope = scopeOf(range, textRoot, raw.replace(/\s+/gu, " ").trim());
        if (options.highlightScope !== false) showScope(doc, scope?.range ?? null);
        const quote = scope?.quote ?? raw.replace(/\s+/gu, " ").trim();
        const rect = range.getBoundingClientRect();
        const last = [...range.getClientRects()].findLast((line) => line.width > 0) ?? rect;
        const at = spot();
        apertureTrail.record({
          kind: "selection",
          step: ended ? "ended" : "reread",
          detail: `turn ${turn.id}, ${quote.length} characters quoted${scope ? " (whole scope)" : ""}${outside ? ", in a note still being written" : noteTurn ? `, in note ${noteId}` : ""}`,
          ...(ended && at ? { spot: at } : {}),
        });
        const target = noteTurn ? { turnId: noteId!, markdown: noteTurn.text } : { turnId: turn.id, markdown: turn.text };
        // Text a note draws but does not hold (a diagram's labels, drawn from its source) edits the whole note.
        const whole = noteTurn && !reanchorQuote(noteTurn.text, { text: quote, start: 0, context });
        listener(
          selectionFromQuote({
            ...target,
            quote: whole ? noteTurn.text : quote,
            context: whole ? noteTurn.text : context,
            ...(whole ? { verbatim: true } : {}),
            ...(outside ? { outside: true } : {}),
            anchor: {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
              focus: { left: last.right, top: last.top, height: last.height },
              column: boxOf(turnEl.getBoundingClientRect()),
              pane: paneOf(turnEl),
            },
          }),
        );
      };
      // Nothing is reported while the pointer is down: a selection being dragged is not one to act on
      // yet, and anything already showing for the last one goes. A selection made without the pointer
      // (the keyboard, a script) is reported once it has stood still for a moment.
      const inAperture = (target: EventTarget | null) => target instanceof Element && target.closest(`[${APERTURE_HOST_ATTR}]`) !== null;
      let dragging = false;
      let settling: ReturnType<typeof setTimeout> | undefined;
      const extentOf = (selection: Selection | null) =>
        selection && !selection.isCollapsed
          ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]
          : null;
      // The selection a pointer finished, as it stood at pointerup. The browser can deliver the drag's
      // last selectionchange after pointerup; that one names this same selection and must not send it
      // back to wait out the keyboard pause.
      let finished: ReturnType<typeof extentOf> = null;
      const sameAsFinished = (selection: Selection | null) => {
        const extent = extentOf(selection);
        return extent !== null && finished !== null && extent.every((part, index) => part === finished?.[index]);
      };
      const settle = (after: number) => {
        clearTimeout(settling);
        settling = setTimeout(() => read(true), after);
      };
      const onPointerDown = (event: Event) => {
        if (!inAperture(event.target)) dragging = true;
        finished = null;
      };
      const onPointerUp = () => {
        if (!dragging) return;
        dragging = false;
        finished = extentOf(doc.getSelection());
        settle(0);
      };
      const onSelectionChange = () => {
        if (dragging) {
          clearTimeout(settling);
          if (!inAperture(doc.activeElement)) listener(null);
          return;
        }
        const selection = doc.getSelection();
        if (sameAsFinished(selection)) return;
        finished = null;
        if (selection?.isCollapsed === false) return settle(SELECTION_PAUSE_MS);
        clearTimeout(settling);
        read(false);
      };
      // The selection moves with the page, so what is anchored to it is placed again as it scrolls.
      let scrolled = 0;
      const onScroll = () => {
        if (dragging || scrolled) return;
        scrolled = requestAnimationFrame(() => {
          scrolled = 0;
          const selection = doc.getSelection();
          if (!dragging && selection && selection.rangeCount > 0) read(false);
        });
      };
      // The selection is resolved against the latest turns, so it follows the feed while it is watched.
      const stopFeed = options.feed.subscribe((turns) => {
        turnsNow.current = turns;
      });
      doc.addEventListener("selectionchange", onSelectionChange);
      doc.addEventListener("pointerdown", onPointerDown, true);
      doc.addEventListener("pointerup", onPointerUp, true);
      doc.addEventListener("pointercancel", onPointerUp, true);
      doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
      return () => {
        clearTimeout(settling);
        cancelAnimationFrame(scrolled);
        doc.removeEventListener("selectionchange", onSelectionChange);
        doc.removeEventListener("pointerdown", onPointerDown, true);
        doc.removeEventListener("pointerup", onPointerUp, true);
        doc.removeEventListener("pointercancel", onPointerUp, true);
        doc.removeEventListener("scroll", onScroll, { capture: true });
        stopFeed();
        showScope(doc, null);
      };
    },
    send: options.send,
    mountTurnOverlay: (turnId) => overlaySlot(turnId, doc),
    subscribeKeys: (handler) => {
      const onKeyDown = (event: KeyboardEvent) => void handler(event as ApertureKeyEvent);
      doc.addEventListener("keydown", onKeyDown, true);
      return () => doc.removeEventListener("keydown", onKeyDown, true);
    },
    storage: options.storage,
    formatCitation: (selection) => formatBlockquoteCitation(selection.text),
    extractCitationText: extractBlockquoteCitation,
  };
}
