import type { ApertureHostAdapter, ApertureSelection, ApertureStorage } from "@aperture/core";
import { type ApertureTurnFeed, createDomHostAdapter, createDomStorage } from "@aperture/ui";

/** How a prompt leaves the page. T3 accepts new turns over its WebSocket RPC, not HTTP. */
export type T3Send = (prompt: string) => void;

/** The T3 Custom Frontend host: the shared DOM host, with its keys kept under the T3 prefix in localStorage. */
export function createT3Adapter(options: {
  readonly feed: ApertureTurnFeed;
  readonly send: T3Send;
  readonly root?: Document;
  readonly storage?: ApertureStorage;
}): ApertureHostAdapter<ApertureSelection, HTMLElement> {
  return createDomHostAdapter({
    feed: options.feed,
    send: options.send,
    storage: options.storage ?? createDomStorage(window.localStorage, "aperture-t3:"),
    ...(options.root ? { root: options.root } : {}),
  });
}
