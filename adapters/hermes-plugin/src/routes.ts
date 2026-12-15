import type { GatewayEvent, HermesHost, PluginContext } from "@hermes/plugin-sdk";

import type { DrawerJobKind, DrawerStore } from "./drawer";

/** The gateway methods and events the routes use, in one place. */
export const HERMES_RPC = { submit: "prompt.submit", createSession: "session.create" } as const;
export const HERMES_EVENTS = { delta: "message.delta", complete: "message.complete" } as const;

/** What the routes need from Hermes; the plugin passes the SDK's own `host` and `ctx`. */
export type HermesRouteHost = Pick<HermesHost, "state" | "request" | "notify" | "revealPane">;
export type HermesRouteContext = Pick<PluginContext, "onEvent">;

export interface HermesRoutes {
  /** `inline`: the prompt goes to the focused chat, as the user's own next turn. */
  readonly send: (prompt: string) => void;
  /** `blind`: a fresh session of its own that never sees the thread; the reply lands in the drawer. */
  readonly runBlind: (prompt: string) => void;
  /** `fork`: a side session that carries the thread so far; the reply lands in the drawer. */
  readonly openSideChat: (prompt: string) => void;
  /** `drawer` output: the same side session, for a result meant to be read beside the thread. */
  readonly openDrawer: (prompt: string) => void;
}

interface DeltaPayload { readonly text?: string | null }
interface CompletePayload { readonly text?: string | null; readonly status?: string; readonly failure_reason?: string }

const firstLine = (prompt: string) =>
  prompt.split("\n").map((line) => line.replace(/^>\s?/u, "").trim()).find((line) => line && !line.startsWith("<!--"))?.slice(0, 80) ?? "Aperture";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Aperture's Runners over Hermes's gateway (`session.create` and `prompt.submit` fields as the
 * gateway's `CREATE_FIELDS` and submit check accept them). `inline` submits to the focused session.
 * Every other route makes a session of its own (`source: "tool"`, which the session pickers hide)
 * keyed by the job's `request_id`, so a retried create returns the same session, and streams its reply into the drawer
 * from the gateway's own events. Only `fork` and `drawer` carry the thread; `blind` gets the
 * request alone.
 */
export function createHermesRoutes(deps: {
  readonly host: HermesRouteHost;
  readonly ctx: HermesRouteContext;
  readonly drawer: DrawerStore;
  /** The pane id to front when a job starts (`<pluginId>:<paneId>`). */
  readonly paneId: string;
  /** The visible thread, for the routes that carry it. */
  readonly threadContext: () => string;
  readonly newId: () => string;
}): HermesRoutes & { readonly dispose: () => void } {
  const { host, drawer } = deps;
  /** Side session id → drawer entry id, for the jobs still streaming. */
  const live = new Map<string, string>();
  const text = new Map<string, string>();

  const onDelta = (event: GatewayEvent) => {
    const id = event.session_id ? live.get(event.session_id) : undefined;
    const chunk = (event.payload as DeltaPayload | undefined)?.text;
    if (!id || typeof chunk !== "string") return;
    const next = (text.get(id) ?? "") + chunk;
    text.set(id, next);
    drawer.update(id, { text: next, status: "streaming" });
  };
  const onComplete = (event: GatewayEvent) => {
    const id = event.session_id ? live.get(event.session_id) : undefined;
    if (!id) return;
    const payload = (event.payload as CompletePayload | undefined) ?? {};
    live.delete(event.session_id!);
    const finalText = typeof payload.text === "string" && payload.text ? payload.text : (text.get(id) ?? "");
    text.delete(id);
    const failed = payload.status !== undefined && payload.status !== "complete";
    drawer.update(id, failed ? { text: finalText, status: "failed", error: payload.failure_reason ?? `The reply ended ${payload.status}.` } : { text: finalText, status: "settled" });
  };
  const stops = [deps.ctx.onEvent(HERMES_EVENTS.delta, onDelta), deps.ctx.onEvent(HERMES_EVENTS.complete, onComplete)];

  const startSideJob = (kind: DrawerJobKind, prompt: string) => {
    const id = deps.newId();
    drawer.add({ id, kind, title: firstLine(prompt), sessionId: null, status: "starting", text: "" });
    host.revealPane?.(deps.paneId);
    const request = kind === "blind" ? prompt : `Here is the conversation so far, for context:\n\n${deps.threadContext()}\n\n---\n\n${prompt}`;
    void (async () => {
      try {
        // No `title`: the gateway resolves a title to an existing session of that name, so two jobs on
        // the same passage would share one session and its history.
        const session = await host.request<{ session_id: string }>(HERMES_RPC.createSession, { request_id: `aperture-${kind}-${id}`, source: "tool" });
        live.set(session.session_id, id);
        drawer.update(id, { sessionId: session.session_id });
        await host.request(HERMES_RPC.submit, { session_id: session.session_id, text: request });
      } catch (error) {
        drawer.update(id, { status: "failed", error: messageOf(error) });
      }
    })();
  };

  return {
    send: (prompt) => {
      const sessionId = host.state.focusedSessionId.get();
      if (!sessionId) {
        host.notify({ kind: "warning", message: "Aperture: open a chat first, then pick the action again." });
        return;
      }
      host.request(HERMES_RPC.submit, { session_id: sessionId, text: prompt }).catch((error: unknown) =>
        host.notify({ kind: "error", message: `Aperture could not send the edit: ${messageOf(error)}` }),
      );
    },
    runBlind: (prompt) => startSideJob("blind", prompt),
    openSideChat: (prompt) => startSideJob("fork", prompt),
    openDrawer: (prompt) => startSideJob("drawer", prompt),
    dispose: () => {
      for (const stop of stops) stop();
      live.clear();
      text.clear();
    },
  };
}
