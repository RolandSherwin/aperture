// The few T3 Code server calls the check needs, over its real HTTP and WebSocket RPC.
import { randomUUID } from "node:crypto";

const PROTOCOL = { "x-t3-orchestration-protocol": "2" };

export async function getJson(base, token, path) {
  const response = await fetch(base + path, { headers: { ...PROTOCOL, authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

/** One RPC socket; `call` resolves with the request's exit value and rejects with its failure. */
export async function connect(base, token) {
  const ticketResponse = await fetch(`${base}/api/auth/websocket-ticket/rpc`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!ticketResponse.ok) throw new Error(`websocket ticket: ${ticketResponse.status} ${await ticketResponse.text()}`);
  const { ticket } = await ticketResponse.json();
  const socket = new WebSocket(`${base.replace(/^http/u, "ws")}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("the RPC socket did not open")), { once: true });
  });
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const frames = JSON.parse(String(event.data));
    for (const frame of Array.isArray(frames) ? frames : [frames]) {
      const waiter = frame._tag === "Exit" ? pending.get(frame.requestId) : undefined;
      if (!waiter) continue;
      pending.delete(frame.requestId);
      if (frame.exit._tag === "Success") waiter.resolve(frame.exit.value);
      else waiter.reject(new Error(JSON.stringify(frame.exit.cause).slice(0, 600)));
    }
  });
  let next = 1;
  return {
    call: (tag, payload) =>
      new Promise((resolve, reject) => {
        const id = String(next++);
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] }));
      }),
    close: () => socket.close(),
  };
}

/** Registers the scripted agent as a provider, then starts one thread on it with one question. */
export async function seedThread(base, token, { agentPath, workspaceRoot, question }) {
  const rpc = await connect(base, token);
  try {
    await rpc.call("server.updateSettings", {
      patch: {},
      providerInstanceMutation: {
        operation: "upsert",
        instanceId: "apertureCheck",
        instance: {
          driver: "acpRegistry",
          displayName: "Aperture check",
          config: { source: "local", commandPath: process.execPath, commandArgs: [agentPath] },
        },
      },
    });
    const projectId = randomUUID();
    await rpc.call("projects.mutate", {
      type: "project.create",
      commandId: randomUUID(),
      projectId,
      title: "Aperture check",
      workspaceRoot,
      createWorkspaceRootIfMissing: true,
    });
    const threadId = randomUUID();
    await rpc.call("orchestration.launchThread", {
      commandId: randomUUID(),
      creationSource: "web",
      threadId,
      projectId,
      title: "Aperture check",
      modelSelection: { instanceId: "apertureCheck", model: "scripted" },
      runtimeMode: "full-access",
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
      initialMessage: { messageId: randomUUID(), text: question, attachments: [] },
    });
    return { projectId, threadId };
  } finally {
    rpc.close();
  }
}

/** Waits until the thread holds `count` assistant messages that have stopped streaming. */
export async function waitForReplies(base, token, threadId, count, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { projection } = await getJson(base, token, `/api/orchestration/threads/${threadId}`);
    const replies = projection.messages.filter((message) => message.role === "assistant" && !message.streaming && message.text.length > 0);
    if (replies.length >= count) return projection.messages;
    if (Date.now() > deadline) throw new Error(`thread ${threadId} has ${replies.length} of ${count} replies after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The thread as the server holds it now. */
export const projectionOf = async (base, token, threadId) => (await getJson(base, token, `/api/orchestration/threads/${threadId}`)).projection;

/** Waits until `count` of the thread's runs have ended, whatever their replies look like. */
export async function waitForRuns(base, token, threadId, count, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { runs } = await projectionOf(base, token, threadId);
    const ended = runs.filter((run) => ["completed", "failed", "interrupted", "cancelled"].includes(run.status)).length;
    if (ended >= count && !runs.some((run) => run.status === "running" || run.status === "starting")) return runs;
    if (Date.now() > deadline) throw new Error(`thread ${threadId} has ${ended} of ${count} runs ended after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** Polls `test` until it returns something truthy, or fails with `what`. */
export async function until(what, test, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`${what} (waited ${timeoutMs} ms)`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}
