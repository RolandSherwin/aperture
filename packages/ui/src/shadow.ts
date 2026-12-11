import TAILWIND_CSS from "./styles.css?inline";

/**
 * Tailwind v4 gives every `--tw-*` variable its starting value through `@property`, and browsers
 * ignore `@property` inside a shadow root, so there every `border` would compute `border-style:
 * none` and every `shadow-*`/`ring-*` `box-shadow: none`. Tailwind's own fallback (`@layer
 * properties`) sets the same values on every element but is gated to browsers without
 * `@property`. This repeats that fallback's own declarations ungated, so they never drift from the
 * utilities in the build and keep the values Tailwind writes for unregistered use (`0px`, where
 * the typed `@property` says `0`). They stay in the lowest layer, so any utility still overrides
 * them, and inside the shadow root rather than registering properties on the host page.
 */
function propertyInitialValues(css: string): string {
  const fallback = /@layer\s+properties\s*\{\s*@supports[^{]*\{[^{]*\{([^}]*)\}/u.exec(css)?.[1]?.trim();
  if (!fallback) return css;
  return `${css}\n@layer properties{:host,*,::before,::after,::backdrop{${fallback}}}`;
}

export const APERTURE_CSS: string = propertyInitialValues(TAILWIND_CSS);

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
