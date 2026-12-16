/**
 * The reader's selection, wherever it is drawn. An edited turn lives in its overlay's open shadow
 * root, and there Chromium's document selection is rescoped to the overlay's host: collapsed, its
 * anchor and focus on the host. The composed range (`getComposedRanges`, given the overlays' roots)
 * sees inside; a Chromium without it (an older Electron) still answers through the shadow root's own
 * `getSelection()`. A selection in the page itself reads as the document's own range, as ever.
 */

type ShadowSelection = ShadowRoot & { getSelection?: () => Selection | null };

interface Bounds {
  readonly startContainer: Node;
  readonly startOffset: number;
  readonly endContainer: Node;
  readonly endOffset: number;
}

/** The open shadow roots under `slotSelector` in `doc`: where edited turns are drawn. */
const overlayRoots = (doc: Document, slotSelector: string): ShadowRoot[] =>
  [...doc.querySelectorAll(slotSelector)].flatMap((slot) => (slot.shadowRoot ? [slot.shadowRoot] : []));

function boundsOf(doc: Document, slotSelector: string): Bounds | null {
  const selection = doc.getSelection();
  const overlays = overlayRoots(doc, slotSelector);
  const inOverlay = (bounds: Bounds) => overlays.includes(bounds.startContainer.getRootNode() as ShadowRoot);
  const composed = selection?.getComposedRanges?.({ shadowRoots: overlays })[0];
  // Chromium can report document selection as collapsed OR rangeCount=0 when selecting inside a shadow root.
  if (composed && !composed.collapsed && (inOverlay(composed) || (selection !== null && selection.rangeCount > 0 && !selection.isCollapsed))) {
    return composed;
  }
  for (const overlay of overlays as ShadowSelection[]) {
    const own = overlay.getSelection?.();
    const range = own && own.rangeCount > 0 && !own.isCollapsed ? own.getRangeAt(0) : null;
    if (range && inOverlay(range)) return range;
  }
  return selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0) : null;
}

/** The selection as a live, non-collapsed range of `doc`, or null when nothing is selected. */
export function readSelectedRange(doc: Document, slotSelector: string): Range | null {
  const bounds = boundsOf(doc, slotSelector);
  if (!bounds) return null;
  const range = doc.createRange();
  range.setStart(bounds.startContainer, bounds.startOffset);
  range.setEnd(bounds.endContainer, bounds.endOffset);
  return range.collapsed ? null : range;
}

/** Where the selection starts and ends, comparable between two reads; null when nothing is selected. */
export function selectedExtent(doc: Document, slotSelector: string): readonly [Node, number, Node, number] | null {
  const range = readSelectedRange(doc, slotSelector);
  return range ? [range.startContainer, range.startOffset, range.endContainer, range.endOffset] : null;
}
