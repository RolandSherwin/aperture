import type { ShortcutEventLike } from "./shortcuts.ts";
import type { ApertureSelection, ApertureTurn } from "./types.ts";

export type ApertureUnsubscribe = () => void;

/** Key store the host owns. Core never touches `window.localStorage`; the host picks the medium. */
export interface ApertureStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  subscribe(listener: () => void): ApertureUnsubscribe;
}

/** The slice of a keyboard event Aperture reads; a DOM KeyboardEvent satisfies it as is. */
export interface ApertureKeyEvent extends ShortcutEventLike {
  readonly target: unknown;
  readonly isComposing: boolean;
  readonly repeat: boolean;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

/** A host-owned slot beside one turn. `container` is the host's own node type (an element in a DOM host). */
export interface ApertureTurnOverlay<Container = unknown> {
  readonly container: Container;
  /** Hides or restores the host's own rendering of the turn, so the overlay can show it in place. */
  readonly setOriginalHidden: (hidden: boolean) => void;
  readonly dispose: () => void;
}

/**
 * The single seam between Aperture and any host chat product. Exactly eight members; a host
 * implements this and nothing else, and Aperture never imports from the host.
 */
export interface ApertureHostAdapter<
  Selection extends ApertureSelection = ApertureSelection,
  Container = unknown,
> {
  /** The host's turns, replayed on subscribe and again on every change (streaming included). */
  subscribeTurns(listener: (turns: ReadonlyArray<ApertureTurn>) => void): ApertureUnsubscribe;
  /** The current text selection inside an assistant turn, or null when it clears. */
  subscribeSelection(listener: (selection: Selection | null) => void): ApertureUnsubscribe;
  /** Sends one user prompt as a new turn. */
  send(prompt: string): void;
  /** Reserves an overlay slot for a turn; null when the host no longer renders that turn. */
  mountTurnOverlay(turnId: string): ApertureTurnOverlay<Container> | null;
  /** Keyboard events before the host sees them. The handler returns true when it consumed one. */
  subscribeKeys(handler: (event: ApertureKeyEvent) => boolean): ApertureUnsubscribe;
  readonly storage: ApertureStorage;
  /** The quote text that precedes an instruction in a prompt the host will send. */
  formatCitation(selection: Selection): string;
  /** Reads the quoted passage back out of a sent user prompt; null when it carries none. */
  extractCitationText(userText: string, targetId: string): string | null;
}

/** The members a host implements, by name; the boundary test and adapters check against this. */
export const APERTURE_HOST_ADAPTER_MEMBERS = [
  "subscribeTurns",
  "subscribeSelection",
  "send",
  "mountTurnOverlay",
  "subscribeKeys",
  "storage",
  "formatCitation",
  "extractCitationText",
] as const satisfies ReadonlyArray<keyof ApertureHostAdapter>;

/** Lists what an object is missing to be an {@link ApertureHostAdapter}; empty means it conforms. */
export function checkApertureHostAdapter(candidate: unknown): string[] {
  if (typeof candidate !== "object" || candidate === null) return ["adapter is not an object"];
  const record = candidate as Record<string, unknown>;
  const problems: string[] = [];
  for (const member of APERTURE_HOST_ADAPTER_MEMBERS) {
    if (member === "storage") {
      const storage = record["storage"] as Record<string, unknown> | undefined;
      for (const method of ["get", "set", "subscribe"]) {
        if (typeof storage?.[method] !== "function") problems.push(`storage.${method} is missing`);
      }
    } else if (typeof record[member] !== "function") {
      problems.push(`${member} is missing`);
    }
  }
  const extra = Object.keys(record).filter(
    (key) => !(APERTURE_HOST_ADAPTER_MEMBERS as ReadonlyArray<string>).includes(key),
  );
  return [...problems, ...extra.map((key) => `${key} is not part of the contract`)];
}
