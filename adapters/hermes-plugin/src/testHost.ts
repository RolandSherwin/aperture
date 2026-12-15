import type { GatewayEvent, PluginContribution, PluginStorage, ReadableAtom } from "@hermes/plugin-sdk";

import type { HermesApertureContext, HermesApertureHost } from "./hermesAperture";

/** A writable stand-in for one of the host's read-only state atoms. */
function atom<T>(value: T): ReadableAtom<T> & { set: (next: T) => void } {
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(value);
      return () => void listeners.delete(listener);
    },
    set: (next) => {
      value = next;
      for (const listener of listeners) listener(next);
    },
  };
}

/**
 * Hermes at its boundary, for tests: the gateway's JSON-RPC answers `session.create` with a fresh
 * session and `prompt.submit` with a receipt, recording every call; `emit` plays gateway events.
 */
export function fakeHermes(focused: string | null = "focused-session") {
  const requests: Array<{ method: string; params: Record<string, unknown> }> = [];
  const listeners = new Map<string, Set<(event: GatewayEvent) => void>>();
  const contributions: PluginContribution[] = [];
  const stored = new Map<string, unknown>();
  const notices: string[] = [];
  const revealed: string[] = [];
  let sessions = 0;
  const state = { focusedSessionId: atom<string | null>(focused), busy: atom(false) };
  const host: HermesApertureHost = {
    state,
    request: async <T>(method: string, params: Record<string, unknown> = {}) => {
      requests.push({ method, params });
      if (method === "session.create") return { session_id: `side-${++sessions}` } as T;
      return { status: "queued" } as T;
    },
    notify: (input) => {
      notices.push(input.message);
      return String(notices.length);
    },
    revealPane: (id) => void revealed.push(id),
  };
  const storage: PluginStorage = {
    get: <T>(key: string, fallback: T) => (stored.has(key) ? (JSON.parse(JSON.stringify(stored.get(key))) as T) : fallback),
    set: (key, value) => void stored.set(key, value),
    remove: (key) => void stored.delete(key),
  };
  const ctx: HermesApertureContext = {
    register: (contribution) => {
      contributions.push(contribution);
      return () => void contributions.splice(contributions.indexOf(contribution), 1);
    },
    onEvent: (type, listener) => {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
      return () => void set.delete(listener);
    },
    storage,
  };
  const emit = (event: GatewayEvent) => {
    for (const listener of listeners.get(event.type) ?? []) listener(event);
  };
  /** Lets the routes' awaited requests run. */
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return { host, ctx, state, requests, contributions, stored, notices, revealed, emit, settle };
}

/** A Hermes transcript as the desktop renders it: one root per message, its role, its text slot. */
export function hermesTranscriptFixture(doc: Document) {
  doc.body.innerHTML = `
    <main style="overflow-y:auto">
      <div data-message-id="m-user-1" data-role="user">
        <div data-slot="aui_user-message-text">Why do retries need a dead-letter queue?</div>
      </div>
      <div data-message-id="m-asst-1" data-role="assistant">
        <div data-slot="aui_assistant-message-content">
          <h2>Retries</h2>
          <p>A job that fails is retried <strong>five times</strong> with backoff.</p>
          <ul><li>First retry after one second</li><li>Then doubling</li></ul>
          <pre><code>retry(job, 5)</code></pre>
        </div>
        <div class="toolbar"><button>Copy</button></div>
      </div>
      <div data-message-id="m-asst-2" data-role="assistant">
        <div data-slot="aui_assistant-message-content"><p>Still writing</p></div>
        <span data-slot="aui_message-streaming-marker" data-message-streaming="true"></span>
      </div>
    </main>`;
}
