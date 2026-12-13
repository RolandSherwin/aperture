import { createRoot } from "react-dom/client";

import { ApertureRoot } from "./ApertureRoot";
import { ApertureBuildContext, ApertureErrorBoundary, ApertureWhyLine, apertureTrail } from "./ApertureTrail";
import { APERTURE_HOST_ATTR } from "./domHost";
import { shadowMountPoint } from "./shadow";
import type { ApertureDomAdapter, UseApertureOptions } from "./useAperture";

export interface MountApertureOptions extends UseApertureOptions {
  /** Where the host element goes; defaults to document.body. */
  readonly parent?: HTMLElement;
  /**
   * False in a view that cannot send (a read-only timeline): selections are still read, and the page
   * says the ring is off there instead of opening it. Defaults to true.
   */
  readonly canSend?: boolean;
  /** The build this overlay comes from, as the host's bundle was stamped; shown in settings and the trail. */
  readonly build?: string;
}

export interface ApertureMount {
  readonly host: HTMLElement;
  readonly dispose: () => void;
}

/**
 * Mounts Aperture over any chat surface. The ring, queue tray and edit chrome live in one
 * Shadow DOM host pinned above the page; per-turn edits get their own shadow root in the slot
 * the adapter provides. A crash inside the overlay is caught, said in one line, and recovered from.
 */
export function mountAperture(adapter: ApertureDomAdapter, options: MountApertureOptions = {}): ApertureMount {
  const { parent = document.body, canSend = true, build = "dev", ...rest } = options;
  const host = document.createElement("div");
  host.setAttribute(APERTURE_HOST_ATTR, "");
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;";
  parent.append(host);
  apertureTrail.record({ kind: "boot", step: "booted", detail: `overlay started, build ${build}, can send: ${canSend ? "yes" : "no"}` });
  const root = createRoot(shadowMountPoint(host));
  root.render(
    <ApertureBuildContext value={build}>
      <ApertureErrorBoundary>
        <ApertureRoot adapter={adapter} options={rest} canSend={canSend} />
      </ApertureErrorBoundary>
      <ApertureWhyLine storage={adapter.storage} />
    </ApertureBuildContext>,
  );
  return {
    host,
    dispose: () => {
      apertureTrail.record({ kind: "boot", step: "disposed", detail: "overlay removed" });
      root.unmount();
      host.remove();
    },
  };
}
