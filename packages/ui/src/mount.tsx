import { createRoot } from "react-dom/client";

import { ApertureRoot } from "./ApertureRoot";
import { shadowMountPoint } from "./shadow";
import type { ApertureDomAdapter, UseApertureOptions } from "./useAperture";

export interface MountApertureOptions extends UseApertureOptions {
  readonly dark?: boolean;
  /** Where the host element goes; defaults to document.body. */
  readonly parent?: HTMLElement;
}

export interface ApertureMount {
  readonly host: HTMLElement;
  readonly dispose: () => void;
}

/**
 * Mounts Aperture over any chat surface. The ring, queue tray and edit chrome live in one
 * Shadow DOM host pinned above the page; per-turn edits get their own shadow root in the slot
 * the adapter provides.
 */
export function mountAperture(adapter: ApertureDomAdapter, options: MountApertureOptions = {}): ApertureMount {
  const { parent = document.body, dark = false, ...rest } = options;
  const host = document.createElement("div");
  host.setAttribute("data-aperture-host", "");
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;";
  parent.append(host);
  const root = createRoot(shadowMountPoint(host));
  root.render(<ApertureRoot adapter={adapter} options={rest} dark={dark} />);
  return {
    host,
    dispose: () => {
      root.unmount();
      host.remove();
    },
  };
}
