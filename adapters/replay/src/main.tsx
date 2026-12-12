import type { ApertureSkinId, ApertureTurn } from "@aperture/core";
import { APERTURE_CSS, ApertureThread, createDomHostAdapter, createMermaidRenderer, mountAperture } from "@aperture/ui";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import "./page.css";
import { createReplayFeed, createReplayStorage, pickReplaySkin, ReplayGapError } from "./replayFeed";
import { playScript, pressPoint, quoteRange } from "./scriptedPlay";
import { pickReplayTrace, type ReplayTarget, type ReplayTrace } from "./trace";

declare global {
  interface Window {
    /** Published in scripted play, so the capture's hook stage measures what the script acts on. */
    __apertureReplay?: {
      /** The trace this page plays, as built, so the stage times its pointer and beats by the same script. */
      trace: ReplayTrace;
      quoteRange: (turnId: string, quote: string) => Range;
      pressPoint: (target: ReplayTarget) => { x: number; y: number };
    };
  }
}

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
    window.__apertureReplay = {
      trace,
      quoteRange: (turnId, quote) => quoteRange(document, turnId, quote),
      pressPoint: (target) => pressPoint(document, target),
    };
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

/**
 * The original turns render with ApertureMarkdown in the light DOM, so they get Aperture's bundled
 * stylesheet once here and lay out exactly like the edited copy in its slot's shadow root.
 */
function adoptApertureStyles() {
  if (document.head.querySelector("style[data-aperture-page-styles]")) return;
  const style = document.createElement("style");
  style.dataset["aperturePageStyles"] = "";
  style.textContent = APERTURE_CSS;
  document.head.prepend(style);
}

adoptApertureStyles();
createRoot(document.getElementById("root")!).render(<ReplayPage />);
