import {
  APERTURE_RING_CONFIG_KEY,
  APERTURE_SKIN_IDS,
  type ApertureSkinId,
  type ApertureStorage,
  type ApertureTurn,
  DEFAULT_APERTURE_RING_CONFIG,
} from "@aperture/core";
import type { ApertureTurnFeed } from "@aperture/ui";

import { type ReplayTrace, replayReplyId } from "./trace";

/** A prompt the trace has no recording for. The message carries the whole prompt, so it can be recorded. */
export class ReplayGapError extends Error {
  override readonly name = "ReplayGapError";
  constructor(
    readonly prompt: string,
    recorded: number,
  ) {
    super(`No recorded reply for this prompt (the trace records ${recorded} exchange${recorded === 1 ? "" : "s"}):\n${prompt}`);
  }
}

export interface ReplayClock {
  readonly setTimeout: (run: () => void, ms: number) => unknown;
}

// Recorded and live prompts can differ only in line endings and trailing whitespace.
const normalizePrompt = (prompt: string) =>
  prompt
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trimEnd();

/**
 * The thread a trace records, played back: `send` appends the prompt and streams its recorded
 * reply on the clock. Turns are only ever appended; the reply grows in its own turn until it ends.
 */
export function createReplayFeed(trace: ReplayTrace, clock: ReplayClock = { setTimeout: (run, ms) => setTimeout(run, ms) }) {
  const listeners = new Set<(turns: ReadonlyArray<ApertureTurn>) => void>();
  let turns: ReadonlyArray<ApertureTurn> = trace.turns;
  let sent = 0;
  const replies = new Map(trace.exchanges.map((exchange) => [normalizePrompt(exchange.prompt), exchange.reply]));

  const publish = (next: ReadonlyArray<ApertureTurn>) => {
    turns = next;
    for (const listener of listeners) listener(turns);
  };
  const updateTurn = (id: string, change: Partial<ApertureTurn>) =>
    publish(turns.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)));

  const feed: ApertureTurnFeed = {
    subscribe: (listener) => {
      listeners.add(listener);
      listener(turns);
      return () => void listeners.delete(listener);
    },
  };

  const send = (prompt: string) => {
    const reply = replies.get(normalizePrompt(prompt));
    if (!reply) throw new ReplayGapError(prompt, trace.exchanges.length);
    sent += 1;
    const replyId = replayReplyId(sent);
    publish([
      ...turns,
      { id: `replay-user-${sent}`, role: "user", text: prompt },
      { id: replyId, role: "assistant", text: "", streaming: true },
    ]);
    let text = "";
    for (const [index, chunk] of reply.entries()) {
      clock.setTimeout(() => {
        text += chunk.text;
        updateTurn(replyId, { text, streaming: index < reply.length - 1 });
      }, chunk.afterMs);
    }
  };

  return { feed, send };
}

/** A key store that lives as long as the page, so every replay starts from the same empty state. */
export function createMemoryStorage(): ApertureStorage {
  const values = new Map<string, string>();
  const listeners = new Set<() => void>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The skin a `?skin=` value names; none keeps the stored default, an unknown id lists the valid ones. */
export function pickReplaySkin(name: string | null): ApertureSkinId | null {
  if (name === null) return null;
  if (!(APERTURE_SKIN_IDS as ReadonlyArray<string>).includes(name)) {
    throw new Error(`No skin named "${name}". Valid skins: ${APERTURE_SKIN_IDS.join(", ")}.`);
  }
  return name as ApertureSkinId;
}

/**
 * A fresh store, with the ring config set to the chosen skin when one is named. A scripted play
 * selects and then acts on the ring on a clock, so there the ring opens by itself; a person driving
 * the page gets the handle, as in any host.
 */
export function createReplayStorage(skin: ApertureSkinId | null, scripted: boolean): ApertureStorage {
  const storage = createMemoryStorage();
  const config = {
    ...DEFAULT_APERTURE_RING_CONFIG,
    ...(skin ? { skin } : {}),
    ...(scripted ? { shortcuts: { ...DEFAULT_APERTURE_RING_CONFIG.shortcuts, trigger: "auto" } } : {}),
  };
  storage.set(APERTURE_RING_CONFIG_KEY, JSON.stringify(config));
  return storage;
}
