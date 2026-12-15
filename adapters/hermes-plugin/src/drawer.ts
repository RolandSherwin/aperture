import type { PluginStorage } from "@hermes/plugin-sdk";

/** Which route started a job whose result lands in the drawer. */
export type DrawerJobKind = "blind" | "fork" | "drawer";
export type DrawerJobStatus = "starting" | "streaming" | "settled" | "failed";

/** One job's result in the right-hand drawer: what was asked, where it ran, and its reply so far. */
export interface DrawerEntry {
  readonly id: string;
  readonly kind: DrawerJobKind;
  /** The first line of the request, as the drawer's heading for it. */
  readonly title: string;
  /** The side session the job runs in, once the host made it. */
  readonly sessionId: string | null;
  readonly status: DrawerJobStatus;
  readonly text: string;
  readonly error?: string;
}

export const DRAWER_STORAGE_KEY = "drawer.v1";
/** The drawer keeps the latest jobs only; older ones age out as new ones start. */
export const DRAWER_CAP = 20;

const KINDS: ReadonlyArray<DrawerJobKind> = ["blind", "fork", "drawer"];
const STATUSES: ReadonlyArray<DrawerJobStatus> = ["starting", "streaming", "settled", "failed"];

/** Parses what storage holds: anything a newer or broken build wrote that is not an entry is dropped. */
function parseEntries(raw: unknown): DrawerEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): DrawerEntry[] => {
    if (typeof item !== "object" || item === null) return [];
    const e = item as Record<string, unknown>;
    if (typeof e["id"] !== "string" || typeof e["title"] !== "string" || typeof e["text"] !== "string") return [];
    const kind = KINDS.find((k) => k === e["kind"]);
    const status = STATUSES.find((s) => s === e["status"]);
    if (!kind || !status) return [];
    // A job still running when the window closed cannot be heard again: it reads as cut short.
    const stale = status === "starting" || status === "streaming";
    return [{
      id: e["id"],
      kind,
      title: e["title"],
      text: e["text"],
      sessionId: typeof e["sessionId"] === "string" ? e["sessionId"] : null,
      status: stale ? "failed" : status,
      ...(stale ? { error: "The window closed before this reply finished." } : typeof e["error"] === "string" ? { error: e["error"] } : {}),
    }];
  });
}

export interface DrawerStore {
  readonly entries: () => ReadonlyArray<DrawerEntry>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly add: (entry: DrawerEntry) => void;
  readonly update: (id: string, change: Partial<Omit<DrawerEntry, "id" | "kind">>) => void;
  readonly clear: () => void;
}

/** The drawer's entries, newest first, kept in the plugin's own storage across reloads. */
export function createDrawerStore(storage: PluginStorage): DrawerStore {
  let entries: ReadonlyArray<DrawerEntry> = parseEntries(storage.get<unknown>(DRAWER_STORAGE_KEY, []));
  const listeners = new Set<() => void>();
  // A streamed chunk only redraws; storage is written when a job starts, settles or fails.
  const commit = (next: ReadonlyArray<DrawerEntry>, persist = true) => {
    entries = next.slice(0, DRAWER_CAP);
    if (persist) storage.set(DRAWER_STORAGE_KEY, entries);
    for (const listener of listeners) listener();
  };
  return {
    entries: () => entries,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    add: (entry) => commit([entry, ...entries.filter((e) => e.id !== entry.id)]),
    update: (id, change) => commit(entries.map((e) => (e.id === id ? { ...e, ...change } : e)), change.status !== undefined && change.status !== "streaming"),
    clear: () => commit([]),
  };
}
