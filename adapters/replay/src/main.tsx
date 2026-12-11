import type { ApertureSkinId, ApertureTurn } from "@aperture/core";
import { ApertureThread, createDomHostAdapter, createMermaidRenderer, mountAperture } from "@aperture/ui";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import "./page.css";
import { createReplayFeed, createReplayStorage, pickReplaySkin, ReplayGapError } from "./replayFeed";
import { playScript } from "./scriptedPlay";
import { pickReplayTrace, type ReplayTrace } from "./trace";

const renderMermaid = createMermaidRenderer(() => import("mermaid").then((m) => m.default));

const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

function ReplayThread({ name, trace, skin, scripted }: { name: string; trace: ReplayTrace; skin: ApertureSkinId | null; scripted: boolean }) {
  const replay = useMemo(() => createReplayFeed(trace), [trace]);
  const [turns, setTurns] = useState<ReadonlyArray<ApertureTurn>>([]);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => replay.feed.subscribe(setTurns), [replay]);
  useEffect(() => {
    const send = (prompt: string) => {
      try {
        replay.send(prompt);
        setMessage(null);
      } catch (failure) {
        if (failure instanceof ReplayGapError) document.documentElement.dataset["replayGap"] = failure.prompt;
        console.error(failure);
        setMessage(messageOf(failure));
      }
    };
    const adapter = createDomHostAdapter({ feed: replay.feed, send, storage: createReplayStorage(skin) });
    const mount = mountAperture(adapter, { threadKey: `replay:${name}`, renderMermaid });
    return mount.dispose;
  }, [replay, name, skin]);
  useEffect(() => {
    if (!scripted) return;
    playScript(trace.script, (failure) => {
      console.error(failure);
      setMessage(failure.message);
    });
  }, [scripted, trace]);
  return (
    <main className="thread">
      <ApertureThread turns={turns} />
      {message ? <p role="status" className="toast">{message}</p> : null}
    </main>
  );
}

function ReplayPage() {
  const params = new URLSearchParams(window.location.search);
  try {
    const { name, trace } = pickReplayTrace(params.get("trace"));
    const skin = pickReplaySkin(params.get("skin"));
    return <ReplayThread name={name} trace={trace} skin={skin} scripted={params.get("play") === "scripted"} />;
  } catch (failure) {
    return (
      <main className="thread">
        <p role="alert">{messageOf(failure)}</p>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(<ReplayPage />);
