import type { ApertureTurn } from "@aperture/core";
import { ApertureThread, mountAperture } from "@aperture/ui";
import { useEffect, useMemo, useState } from "react";

import { getJson, resolveEnvironment, type T3Environment } from "./bridge";
import { createPolledThreadFeed } from "./feed";
import { renderMermaid } from "./mermaid";
import { createT3Adapter } from "./t3Host";
import { sendTurn } from "./t3Rpc";
import { decodeShellThreads, type T3ThreadSummary } from "./t3Wire";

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

function ThreadView({ environment, threadId }: { environment: T3Environment; threadId: string }) {
  const feed = useMemo(() => createPolledThreadFeed(environment, threadId), [environment, threadId]);
  const [turns, setTurns] = useState<ReadonlyArray<ApertureTurn>>([]);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => feed.subscribe(setTurns), [feed]);
  useEffect(() => {
    const adapter = createT3Adapter({ feed, send: (prompt) =>
        void sendTurn(environment, threadId, prompt).then(
          () => setMessage(null),
          (failure: unknown) => setMessage(failure instanceof Error ? failure.message : String(failure)),
        ),
    });
    const mount = mountAperture(adapter, { threadKey: `${environment.httpBaseUrl}:${threadId}`, renderMermaid });
    return mount.dispose;
  }, [feed, environment, threadId]);
  return (
    <main className="thread">
      <a href="#/">All threads</a>
      {feed.error() ? <p role="alert">{feed.error()}</p> : null}
      <ApertureThread turns={turns} />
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
