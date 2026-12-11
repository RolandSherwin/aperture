import { type ApertureTurn } from "@aperture/core";
import type { ApertureTurnFeed } from "@aperture/ui";

import { getJson, type T3Environment } from "./bridge";
import { decodeThreadTurns } from "./t3Wire";

const POLL_MS = 1200;

/** Follows one thread by polling its snapshot; listeners hear only real changes. */
export function createPolledThreadFeed(environment: T3Environment, threadId: string): ApertureTurnFeed & { readonly error: () => string | null } {
  const listeners = new Set<(turns: ReadonlyArray<ApertureTurn>) => void>();
  let latest: ReadonlyArray<ApertureTurn> = [];
  let signature = "";
  let failure: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: AbortController | undefined;

  const tick = async () => {
    abort = new AbortController();
    try {
      const turns = decodeThreadTurns(await getJson(environment, `/api/orchestration/threads/${encodeURIComponent(threadId)}`, abort.signal));
      failure = null;
      const next = JSON.stringify(turns);
      if (next !== signature) {
        signature = next;
        latest = turns;
        for (const listener of listeners) listener(turns);
      }
    } catch (error) {
      if (!abort.signal.aborted) failure = error instanceof Error ? error.message : String(error);
    }
    if (listeners.size > 0 && !abort.signal.aborted) timer = setTimeout(() => void tick(), POLL_MS);
  };

  return {
    error: () => failure,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(latest);
      if (listeners.size === 1) void tick();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          abort?.abort();
          clearTimeout(timer);
        }
      };
    },
  };
}
