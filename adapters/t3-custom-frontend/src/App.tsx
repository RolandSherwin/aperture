import { type ApertureTurn, projectApertureTurns } from "@aperture/core";
import { ApertureMarkdown, mountAperture } from "@aperture/ui";
import { useEffect, useMemo, useState } from "react";

import { getJson, resolveEnvironment, type T3Environment } from "./bridge";
import { createPolledThreadFeed } from "./feed";
import { createT3Adapter, ORIGINAL_ATTR, SLOT_ATTR, TURN_ATTR } from "./t3Host";
import { decodeShellThreads, extractBlockquoteCitation, type T3ThreadSummary } from "./t3Wire";

const route = () => decodeURIComponent(window.location.hash.replace(/^#\/?thread\//u, "")) || null;
const useRoute = () => {
  const [current, setCurrent] = useState(window.location.hash.startsWith("#/thread/") ? route() : null);
  useEffect(() => {
    const onHash = () => setCurrent(window.location.hash.startsWith("#/thread/") ? route() : null);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return current;
};

function Notice({ title, detail }: { title: string; detail?: string }) {
  return (
    <main className="notice">
      <h1>{title}</h1>
      {detail ? <p>{detail}</p> : null}
    </main>
  );
}

/** T3 takes new turns over WebSocket RPC; this build hands the prompt over on the clipboard. */
async function handOffPrompt(prompt: string, announce: (text: string) => void) {
  try {
    await navigator.clipboard.writeText(prompt);
    announce("Edit request copied. Paste it into this thread's T3 composer and send; the edit lands here in place.");
  } catch {
    announce("Could not reach the clipboard. Select the request below and paste it into the T3 composer.");
  }
}

function ThreadView({ environment, threadId }: { environment: T3Environment; threadId: string }) {
  const feed = useMemo(() => createPolledThreadFeed(environment, threadId), [environment, threadId]);
  const [turns, setTurns] = useState<ReadonlyArray<ApertureTurn>>([]);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => feed.subscribe(setTurns), [feed]);
  useEffect(() => {
    const adapter = createT3Adapter({ feed, send: (prompt) => void handOffPrompt(prompt, setMessage) });
    const mount = mountAperture(adapter, { threadKey: `${environment.httpBaseUrl}:${threadId}` });
    return mount.dispose;
  }, [feed, environment, threadId]);
  // An edit request and its reply fold into the turn they edit, so they get no row of their own.
  const { hiddenTurnIds } = useMemo(
    () => projectApertureTurns(turns, new Set(), extractBlockquoteCitation),
    [turns],
  );
  const visible = turns.filter((turn) => !hiddenTurnIds.has(turn.id));
  return (
    <main className="thread">
      <a href="#/">All threads</a>
      {feed.error() ? <p role="alert">{feed.error()}</p> : null}
      {visible.map((turn) => (
        <article key={turn.id} className={`turn turn-${turn.role}`} {...{ [TURN_ATTR]: turn.id }}>
          <div {...{ [ORIGINAL_ATTR]: "" }}>
            <ApertureMarkdown text={turn.text} streaming={turn.streaming === true} streamId={turn.id} />
          </div>
          <div {...{ [SLOT_ATTR]: "" }} />
        </article>
      ))}
      {message ? <p role="status" className="toast">{message}</p> : null}
    </main>
  );
}

function ThreadList({ environment }: { environment: T3Environment }) {
  const [threads, setThreads] = useState<ReadonlyArray<T3ThreadSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getJson(environment, "/api/orchestration/shell").then(
      (snapshot) => setThreads(decodeShellThreads(snapshot)),
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    );
  }, [environment]);
  if (error) return <Notice title="Could not read your threads" detail={error} />;
  if (!threads) return <Notice title="Loading threads…" />;
  return (
    <main className="threads">
      <h1>Aperture</h1>
      <ul>
        {threads.map((thread) => (
          <li key={thread.id}>
            <a href={`#/thread/${encodeURIComponent(thread.id)}`}>{thread.title}</a>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function App() {
  const threadId = useRoute();
  const [environment, setEnvironment] = useState<T3Environment | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    resolveEnvironment().then(setEnvironment, (failure: unknown) =>
      setError(failure instanceof Error ? failure.message : String(failure)),
    );
  }, []);
  if (error) return <Notice title="Aperture needs T3 Code" detail={error} />;
  if (!environment) return <Notice title="Connecting to T3 Code…" />;
  return threadId ? <ThreadView environment={environment} threadId={threadId} /> : <ThreadList environment={environment} />;
}
