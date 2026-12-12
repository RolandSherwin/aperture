// Aperture's glue for T3 Code's web app. scripts/build-t3.mjs copies this file and Aperture's
// built bundle into apps/web/src/aperture/ of a T3 Code checkout; it is not T3 Code source.
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useMemo, useRef } from "react";

import { useStableCallback } from "../hooks/useStableCallback";
import type { TimelineEntry } from "../session-logic";
import { useAssistantMessageText } from "../state/entities";
// @ts-expect-error -- Aperture's bundle ships as plain JavaScript.
import { foldedTurnIds, mountApertureInT3 } from "./bundle/aperture.js";

// Aperture takes its ink, surface and accent from T3 Code's theme, so an edited passage reads like the rest.
const THEME = {
  "--aperture-host-ink": "var(--foreground)",
  "--aperture-host-surface": "var(--background)",
  "--aperture-host-accent": "var(--primary)",
};

interface Turn {
  readonly id: string;
  readonly role: "user" | "assistant" | "activity";
  readonly text: string;
  readonly streaming: boolean;
}

type MessageEntry = Extract<TimelineEntry, { kind: "message" }>;

/**
 * `live` is the growing text of the message that is streaming, which the timeline entry does not carry.
 * While the thread works on a request that has no reply yet, an `activity` turn stands in for the
 * reply, so Aperture folds an edit request into its turn from the moment it is sent.
 */
function turnsOf(entries: ReadonlyArray<TimelineEntry>, working: boolean, live?: { id: string; text: string }): ReadonlyArray<Turn> {
  const turns: Turn[] = entries.flatMap((entry) =>
    entry.kind === "message" && entry.message.role !== "system"
      ? [
          {
            id: entry.message.id,
            role: entry.message.role,
            text: live?.id === entry.message.id ? live.text : entry.message.text,
            streaming: entry.message.streaming,
          },
        ]
      : [],
  );
  if (working && turns.at(-1)?.role === "user") turns.push({ id: "aperture:working", role: "activity", text: "", streaming: true });
  return turns;
}

/** The timeline without the edit requests and replies Aperture shows inside the turn they edit. */
export function useApertureVisibleEntries(entries: ReadonlyArray<TimelineEntry>, working: boolean): ReadonlyArray<TimelineEntry> {
  return useMemo(() => {
    const folded: ReadonlySet<string> = foldedTurnIds(turnsOf(entries, working));
    return folded.size === 0 ? entries : entries.filter((entry) => entry.kind !== "message" || !folded.has(entry.message.id));
  }, [entries, working]);
}

/**
 * Aperture's ring and edit chrome over this thread's assistant messages; it renders nothing itself.
 * `send` is the timeline's own "send this text as the user" path, so an edit request is an ordinary turn.
 */
export function ApertureTimeline(props: {
  threadKey: string;
  threadRef: ScopedThreadRef | null;
  entries: ReadonlyArray<TimelineEntry>;
  working: boolean;
  send: ((text: string) => Promise<void>) | undefined;
}) {
  const { threadKey, entries, working } = props;
  const send = useStableCallback((prompt: string) => {
    props.send?.(prompt).catch((error: unknown) => console.error("[aperture] the edit request was not sent", error));
  });
  // An edit's reply has no row of its own, so nothing else on the page reads its text while it streams.
  const streaming = entries.findLast(
    (entry): entry is MessageEntry => entry.kind === "message" && entry.message.role === "assistant" && entry.message.streaming,
  );
  const liveText = useAssistantMessageText(streaming ? props.threadRef : null, streaming?.projectedItem?.item.id);
  const turns = useMemo(
    () => turnsOf(entries, working, streaming && liveText !== null ? { id: streaming.message.id, text: liveText } : undefined),
    [entries, working, streaming, liveText],
  );
  const mounted = useRef<{ setTurns: (turns: ReadonlyArray<Turn>) => void } | null>(null);
  const latest = useRef(turns);
  latest.current = turns;
  // A timeline with no way to send (a read-only view) shows its edits and opens no ring.
  const canSend = props.send !== undefined;
  useEffect(() => {
    for (const [name, value] of Object.entries(THEME)) document.documentElement.style.setProperty(name, value);
    const mount = mountApertureInT3({ threadKey, send: canSend ? send : undefined });
    mounted.current = mount;
    mount.setTurns(latest.current);
    return () => {
      mounted.current = null;
      mount.dispose();
    };
  }, [threadKey, send, canSend]);
  useEffect(() => mounted.current?.setTurns(turns), [turns]);
  return null;
}
