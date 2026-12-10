import APERTURE_CSS from "./styles.css?inline";

export { APERTURE_CSS };

const mounts = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Gives a node its own Shadow DOM with the bundled styles and returns the element to render into.
 * Host CSS never reaches in, and Aperture's CSS never leaks out. Idempotent per node.
 */
export function shadowMountPoint(container: HTMLElement): HTMLElement {
  const known = mounts.get(container);
  if (known) return known;
  const shadow = container.shadowRoot ?? container.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = APERTURE_CSS;
  const point = document.createElement("div");
  point.style.display = "contents";
  shadow.append(style, point);
  mounts.set(container, point);
  return point;
}
