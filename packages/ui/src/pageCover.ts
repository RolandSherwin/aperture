import { APERTURE_HOST_ATTR } from "./domHost";
import type { RingBox } from "./ringPlacement";

const CONTROLS = "a,button,input,textarea,select,img,svg,canvas,video,[role='button']";
const GRID = 5;

/** What the page shows at a point, looking through shadow roots; Aperture's own layer is not the page. */
function occupied(root: Document | ShadowRoot, x: number, y: number): boolean {
  const element = root.elementFromPoint(x, y);
  if (!element || element === root.ownerDocument?.documentElement || element.tagName === "BODY" || element.tagName === "HTML") return false;
  if (element.closest(`[${APERTURE_HOST_ATTR}]`)) return false;
  if (element.shadowRoot && element.shadowRoot !== root) return occupied(element.shadowRoot, x, y);
  if (element.closest(CONTROLS)) return true;
  return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
}

/** The share of `box`, 0 to 1, that text or controls of the page stand under, sampled on a grid. */
export function pageCover(doc: Document, box: RingBox): number {
  if (box.width <= 0 || box.height <= 0) return 0;
  let hits = 0;
  for (let row = 0; row < GRID; row += 1) {
    for (let column = 0; column < GRID; column += 1) {
      const x = box.left + ((column + 0.5) * box.width) / GRID;
      const y = box.top + ((row + 0.5) * box.height) / GRID;
      if (occupied(doc, x, y)) hits += 1;
    }
  }
  return hits / (GRID * GRID);
}
