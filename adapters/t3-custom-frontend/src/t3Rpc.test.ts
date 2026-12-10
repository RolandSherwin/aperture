import { describe, expect, it } from "vitest";

import { dispatchFrame, readReply, sendTurn, socketUrl, type T3SendDeps } from "./t3Rpc";

const target = { httpBaseUrl: "http://t3.local:3773", wsBaseUrl: "ws://t3.local:3773/", token: "bearer-1" };

class FakeSocket {
  readonly sent: string[] = [];
  closed = false;
  private readonly handlers = new Map<string, Array<(event: unknown) => void>>();
  constructor(readonly url: string, private readonly answer: (frame: string) => unknown) {}
  addEventListener(type: string, handler: (event: unknown) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  send(frame: string) {
    this.sent.push(frame);
    queueMicrotask(() => this.emit("message", { data: this.answer(frame) }));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.emit("open", {});
  }
  private emit(type: string, event: unknown) {
    for (const handler of this.handlers.get(type) ?? []) handler(event);
  }
}

function deps(answer: (frame: string) => unknown, ticketStatus = 200) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const sockets: FakeSocket[] = [];
  let ids = 0;
  const fake: T3SendDeps = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), headers: init?.headers as Record<string, string> });
      return new Response(JSON.stringify({ ticket: "tk 1" }), { status: ticketStatus });
    },
    createSocket: (url) => {
      const socket = new FakeSocket(url, answer);
      sockets.push(socket);
      queueMicrotask(() => socket.open());
      return socket as unknown as WebSocket;
    },
    randomId: () => `id-${++ids}`,
  };
  return { fake, calls, sockets };
}

const success = (frame: string) => JSON.stringify({ _tag: "Exit", requestId: JSON.parse(frame).id, exit: { _tag: "Success", value: { sequence: 4 } } });

describe("T3 WebSocket send", () => {
  it("mints an rpc ticket with the bearer token and dispatches the prompt as a user message", async () => {
    const { fake, calls, sockets } = deps(success);
    await sendTurn(target, "thread-1", "Rewrite this", fake);
    expect(calls[0]?.url).toBe("http://t3.local:3773/api/auth/websocket-ticket/rpc");
    expect(calls[0]?.headers["authorization"]).toBe("Bearer bearer-1");
    expect(sockets[0]?.url).toBe("ws://t3.local:3773/ws?orchestrationProtocol=2&wsTicket=tk+1");
    const request = JSON.parse(sockets[0]!.sent[0]!);
    expect(request).toMatchObject({
      _tag: "Request",
      tag: "orchestration.dispatchCommand",
      payload: { type: "message.dispatch", threadId: "thread-1", text: "Rewrite this", createdBy: "user", creationSource: "web", attachments: [] },
    });
    expect(sockets[0]?.closed).toBe(true);
  });

  it("falls back to the bare ticket path on an older server", async () => {
    const { fake, calls } = deps(success);
    const first = fake.fetch;
    let count = 0;
    await sendTurn(target, "t", "x", { ...fake, fetch: (input, init) => (++count === 1 ? Promise.resolve(new Response("", { status: 404 })) : first(input, init)) });
    expect(calls.map((call) => call.url)).toEqual(["http://t3.local:3773/api/auth/websocket-ticket"]);
  });

  it("rejects when T3 answers with a failure exit or refuses the ticket", async () => {
    const failure = deps((frame) => JSON.stringify({ _tag: "Exit", requestId: JSON.parse(frame).id, exit: { _tag: "Failure", cause: [] } }));
    await expect(sendTurn(target, "t", "x", failure.fake)).rejects.toThrow("refused");
    await expect(sendTurn(target, "t", "x", deps(success, 401).fake)).rejects.toThrow("401");
  });

  it("ignores pings and replies to other requests", () => {
    expect(readReply('{"_tag":"Pong"}', "1")).toBeNull();
    expect(readReply(JSON.stringify({ _tag: "Exit", requestId: "9", exit: { _tag: "Success" } }), "1")).toBeNull();
    expect(readReply("not json", "1")).toBeNull();
    expect(JSON.parse(dispatchFrame({ requestId: "1", commandId: "c", messageId: "m", threadId: "t", text: "x" })).id).toBe("1");
    expect(socketUrl("wss://h", "a")).toBe("wss://h/ws?orchestrationProtocol=2&wsTicket=a");
  });
});
