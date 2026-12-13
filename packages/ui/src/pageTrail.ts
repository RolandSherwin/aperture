import { type ApertureTrail, createApertureTrail } from "@aperture/core";

/**
 * The page's one flight recorder. A page carries one Aperture overlay (or, in a host that shows two
 * timelines, two that share it), so everything that decides whether the ring opens writes here.
 */
export const apertureTrail: ApertureTrail = createApertureTrail({ now: () => Date.now() });
