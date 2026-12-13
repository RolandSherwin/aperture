import {
  type ApertureHostAdapter,
  type ApertureKeyEvent,
  type ApertureSelection,
  type ApertureStorage,
  type ApertureTurn,
  type ApertureTurnOverlay,
  extractBlockquoteCitation,
  formatBlockquoteCitation,
  reanchorQuote,
} from "@aperture/core";

/** The live list of turns a DOM chat page shows. */
export interface ApertureTurnFeed {
  readonly subscribe: (listener: (turns: ReadonlyArray<ApertureTurn>) => void) => () => void;
}

/** Marks the element whose shadow root holds the ring, queue tray and edit chrome. */
const boxOf = (rect: DOMRect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });

/** The nearest scrolling ancestor's box: the pane of the host a turn is read in. */
const paneOf = (element: Element) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return boxOf(parent.getBoundingClientRect());
  }
  return undefined;
};

export const APERTURE_HOST_ATTR = "data-aperture-host";
export const APERTURE_TURN_ATTR = "data-aperture-turn";
export const APERTURE_ORIGINAL_ATTR = "data-aperture-original";
export const APERTURE_SLOT_ATTR = "data-aperture-slot";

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
}): ApertureSelection | null {
  const quote = input.quote.replace(/\s+/gu, " ").trim();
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

const MIN_SELECTION_LENGTH = 3;
const SELECTION_PAUSE_MS = 220;

/** A DOM chat page host: eight members, nothing else, and no host-specific import. */
export function createDomHostAdapter(options: {
  readonly feed: ApertureTurnFeed;
  readonly send: (prompt: string) => void;
  readonly storage: ApertureStorage;
  readonly root?: Document;
}): ApertureHostAdapter<ApertureSelection, HTMLElement> {
  const doc = options.root ?? document;
  const turnsNow = { current: [] as ReadonlyArray<ApertureTurn> };
  return {
    subscribeTurns: (listener) => options.feed.subscribe(listener),
    subscribeSelection: (listener) => {
      const read = () => {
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
        if (!host && doc.activeElement?.closest(`[${APERTURE_HOST_ATTR}]`)) return;
        if (!range || !host || !turnEl || !turn || turn.role !== "assistant") return listener(null);
        // A plain click, or a slip of a character or two, is not a passage to act on.
        if (range.toString().trim().length < MIN_SELECTION_LENGTH) return listener(null);
        const block = element?.closest("p, li, h1, h2, h3, h4, blockquote, td");
        const context = block?.textContent ?? range.toString();
        // Text an earlier edit put there is not in the turn's own markdown, so there is nothing to cite.
        const quote = range.toString().replace(/\s+/gu, " ").trim();
        if (inOverlay && !reanchorQuote(turn.text, { text: quote, start: 0, context })) return listener(null);
        const rect = range.getBoundingClientRect();
        const last = [...range.getClientRects()].findLast((line) => line.width > 0) ?? rect;
        listener(
          selectionFromQuote({
            turnId: turn.id,
            markdown: turn.text,
            quote: range.toString(),
            context,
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
      const settle = (after: number) => {
        clearTimeout(settling);
        settling = setTimeout(read, after);
      };
      const onPointerDown = (event: Event) => {
        if (!inAperture(event.target)) dragging = true;
      };
      const onPointerUp = () => {
        if (!dragging) return;
        dragging = false;
        settle(0);
      };
      const onSelectionChange = () => {
        if (dragging) {
          clearTimeout(settling);
          if (!inAperture(doc.activeElement)) listener(null);
          return;
        }
        if (doc.getSelection()?.isCollapsed === false) return settle(SELECTION_PAUSE_MS);
        clearTimeout(settling);
        read();
      };
      // The selection moves with the page, so what is anchored to it is placed again as it scrolls.
      let scrolled = 0;
      const onScroll = () => {
        if (dragging || scrolled) return;
        scrolled = requestAnimationFrame(() => {
          scrolled = 0;
          const selection = doc.getSelection();
          if (!dragging && selection && selection.rangeCount > 0) read();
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
