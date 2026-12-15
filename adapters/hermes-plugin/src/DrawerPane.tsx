import { useSyncExternalStore } from "react";

import type { DrawerEntry, DrawerJobKind, DrawerJobStatus, DrawerStore } from "./drawer";
import { HERMES_TOKENS } from "./theme";

/** The drawer's words, in one table. */
const COPY = {
  empty: "Pick a Verify, Side chat or drawer action on a passage: its reply shows here, beside the thread.",
  clear: "Clear",
  kind: { blind: "Blind verify", fork: "Side chat", drawer: "Drawer" } satisfies Record<DrawerJobKind, string>,
  status: { starting: "Starting…", streaming: "Writing…", settled: "Done", failed: "Failed" } satisfies Record<DrawerJobStatus, string>,
} as const;

/** Spacing in the host's own units; colours and type are Hermes's own theme tokens. */
const STYLE = {
  pane: { display: "flex", flexDirection: "column", gap: "0.75rem", padding: "0.75rem", overflowY: "auto", height: "100%", color: HERMES_TOKENS.ink, fontFamily: HERMES_TOKENS.font },
  header: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem", fontSize: "0.75rem", color: HERMES_TOKENS.inkMuted },
  entry: { borderTop: `1px solid ${HERMES_TOKENS.edge}`, paddingTop: "0.75rem" },
  title: { fontWeight: 600, margin: "0.25rem 0" },
  text: { whiteSpace: "pre-wrap", margin: 0, lineHeight: 1.5 },
  clear: { font: "inherit", fontSize: "0.75rem", background: "none", border: "none", color: HERMES_TOKENS.inkMuted, cursor: "pointer" },
} as const;

function Entry({ entry }: { readonly entry: DrawerEntry }) {
  return (
    <article style={STYLE.entry} data-aperture-drawer-entry={entry.id} data-status={entry.status} aria-busy={entry.status === "starting" || entry.status === "streaming"}>
      <header style={STYLE.header}>
        <span>{COPY.kind[entry.kind]}</span>
        <span role="status">{COPY.status[entry.status]}</span>
      </header>
      <h3 style={STYLE.title}>{entry.title}</h3>
      {entry.text ? <p style={STYLE.text}>{entry.text}</p> : null}
      {entry.error ? <p role="alert" style={STYLE.text}>{entry.error}</p> : null}
    </article>
  );
}

/** The right-hand drawer: every blind, fork and drawer job's reply, newest first. */
export function DrawerPane({ store }: { readonly store: DrawerStore }) {
  const entries = useSyncExternalStore(store.subscribe, store.entries);
  return (
    <section style={STYLE.pane} aria-label="Aperture drawer">
      {entries.length === 0 ? (
        <p style={STYLE.text}>{COPY.empty}</p>
      ) : (
        <>
          <div style={STYLE.header}>
            <button type="button" style={STYLE.clear} onClick={store.clear}>{COPY.clear}</button>
          </div>
          {entries.map((entry) => <Entry key={entry.id} entry={entry} />)}
        </>
      )}
    </section>
  );
}
