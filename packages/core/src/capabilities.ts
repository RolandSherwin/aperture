/**
 * What a host can do beyond the core seam. An overlay-only page and a full chat host both satisfy
 * Core: each capability is negotiated from what the host declares and the members it really has.
 */
export interface ApertureCapabilities {
  /** Edits land in place in the host's own thread (an In-place edit sent through `send`). */
  readonly inlineEdit: boolean;
  /** A job can run as a separate task that never sees the thread (`runBlind`). */
  readonly blindVerify: boolean;
  /** A job can run in a fork of the thread (`openSideChat`). */
  readonly sideChat: boolean;
  /** A result can land in a side drawer (`openDrawer`). */
  readonly drawer: boolean;
  /** Core can read the context around a turn (`readContext`). */
  readonly contextRead: boolean;
}

export const APERTURE_CAPABILITY_NAMES = [
  "inlineEdit",
  "blindVerify",
  "sideChat",
  "drawer",
  "contextRead",
] as const satisfies ReadonlyArray<keyof ApertureCapabilities>;

/** The optional host members, each with the capability it backs. */
export const APERTURE_CAPABILITY_MEMBERS = {
  runBlind: "blindVerify",
  openSideChat: "sideChat",
  openDrawer: "drawer",
  readContext: "contextRead",
} as const satisfies Readonly<Record<string, keyof ApertureCapabilities>>;

/** The slice of a host that capability negotiation reads. */
export interface ApertureCapabilityHost {
  readonly capabilities?: (() => Partial<ApertureCapabilities>) | undefined;
  readonly runBlind?: ((prompt: string) => void) | undefined;
  readonly openSideChat?: ((prompt: string) => void) | undefined;
  readonly openDrawer?: ((prompt: string) => void) | undefined;
  readonly readContext?: ((turnId: string) => string | null) | undefined;
}

/**
 * The capabilities Core may rely on. A capability backed by a member holds only when the member is
 * there and the host does not declare it off; `inlineEdit` holds unless the host declares it off
 * (an overlay-only page that reads selections but cannot edit its thread).
 */
export function negotiateApertureCapabilities(host: ApertureCapabilityHost): ApertureCapabilities {
  const declared = host.capabilities?.() ?? {};
  const backed = (member: keyof typeof APERTURE_CAPABILITY_MEMBERS) =>
    typeof host[member] === "function" && declared[APERTURE_CAPABILITY_MEMBERS[member]] !== false;
  return {
    inlineEdit: declared.inlineEdit !== false,
    blindVerify: backed("runBlind"),
    sideChat: backed("openSideChat"),
    drawer: backed("openDrawer"),
    contextRead: backed("readContext"),
  };
}
