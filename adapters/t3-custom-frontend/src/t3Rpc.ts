import { T3_PROTOCOL_HEADER, T3_PROTOCOL_VERSION } from "./t3Wire";

/** The RPC method T3 Code's protocol 2 uses to submit a message (and so start a turn). */
export const T3_DISPATCH_METHOD = "orchestration.dispatchCommand";
const RPC_TIMEOUT_MS = 15_000;

export interface T3SendTarget {
  readonly httpBaseUrl: string;
  readonly wsBaseUrl: string;
  readonly token: string | null;
}

/** The browser pieces a send needs; tests pass fakes. */
export interface T3SendDeps {
  readonly fetch: typeof fetch;
  readonly createSocket: (url: string) => WebSocket;
  readonly randomId: () => string;
}

const browserDeps = (): T3SendDeps => ({
  fetch: (input, init) => fetch(input, init),
  createSocket: (url) => new WebSocket(url),
  randomId: () => crypto.randomUUID(),
});

const auth = (token: string | null): Record<string, string> => ({
  [T3_PROTOCOL_HEADER]: T3_PROTOCOL_VERSION,
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

/** One-use ticket that lets a WebSocket upgrade carry no headers. A server without `/:use` takes the bare path. */
async function issueTicket(target: T3SendTarget, deps: T3SendDeps): Promise<string> {
  const post = (path: string) => deps.fetch(`${target.httpBaseUrl}${path}`, { method: "POST", headers: auth(target.token) });
  let response = await post("/api/auth/websocket-ticket/rpc");
  if (response.status === 404) response = await post("/api/auth/websocket-ticket");
  if (!response.ok) throw new Error(`T3 Code refused a WebSocket ticket (${response.status}).`);
  const body: unknown = await response.json();
  const ticket = typeof body === "object" && body !== null ? (body as { ticket?: unknown }).ticket : undefined;
  if (typeof ticket !== "string" || !ticket) throw new Error("T3 Code sent no WebSocket ticket.");
  return ticket;
}

export function socketUrl(wsBaseUrl: string, ticket: string): string {
  const url = new URL("ws", wsBaseUrl.endsWith("/") ? wsBaseUrl : `${wsBaseUrl}/`);
  url.searchParams.set("orchestrationProtocol", T3_PROTOCOL_VERSION);
  url.searchParams.set("wsTicket", ticket);
  return url.toString();
}

/** The `message.dispatch` command a user types into the T3 composer, as an Effect RPC request frame. */
export function dispatchFrame(input: { readonly requestId: string; readonly commandId: string; readonly messageId: string; readonly threadId: string; readonly text: string }): string {
  return JSON.stringify({
    _tag: "Request",
    id: input.requestId,
    tag: T3_DISPATCH_METHOD,
    headers: [],
    payload: {
      type: "message.dispatch",
      commandId: input.commandId,
      threadId: input.threadId,
      messageId: input.messageId,
      text: input.text,
      attachments: [],
      createdBy: "user",
      creationSource: "web",
      dispatchMode: { type: "start_immediately" },
    },
  });
}

/** Reads the one reply to our request; null for frames that are not it (pings, other requests). */
export function readReply(data: unknown, requestId: string): { readonly ok: true } | { readonly ok: false; readonly reason: string } | null {
  if (typeof data !== "string") return null;
  let frame: unknown;
  try {
    frame = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof frame !== "object" || frame === null) return null;
  const message = frame as { _tag?: unknown; requestId?: unknown; exit?: { _tag?: unknown } };
  if (message._tag === "ClientProtocolError") return { ok: false, reason: "T3 Code rejected the request." };
  if (message._tag !== "Exit" || String(message.requestId) !== requestId) return null;
  return message.exit?._tag === "Success" ? { ok: true } : { ok: false, reason: "T3 Code refused the edit request." };
}

/** Submits `text` as a new user message on `threadId` over T3's WebSocket RPC, so the turn runs in place. */
export async function sendTurn(target: T3SendTarget, threadId: string, text: string, deps: T3SendDeps = browserDeps()): Promise<void> {
  const ticket = await issueTicket(target, deps);
  const requestId = "1";
  const frame = dispatchFrame({ requestId, commandId: deps.randomId(), messageId: deps.randomId(), threadId, text });
  await new Promise<void>((resolve, reject) => {
    const socket = deps.createSocket(socketUrl(target.wsBaseUrl, ticket));
    const finish = (failure?: Error) => {
      clearTimeout(timer);
      socket.close();
      if (failure) reject(failure);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error("T3 Code did not answer in time.")), RPC_TIMEOUT_MS);
    socket.addEventListener("open", () => socket.send(frame));
    socket.addEventListener("error", () => finish(new Error("Could not open a WebSocket to T3 Code.")));
    socket.addEventListener("close", () => finish(new Error("T3 Code closed the connection before answering.")));
    socket.addEventListener("message", (event) => {
      const reply = readReply(event.data, requestId);
      if (reply) finish(reply.ok ? undefined : new Error(reply.reason));
    });
  });
}
