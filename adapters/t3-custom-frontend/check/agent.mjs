#!/usr/bin/env node
// A scripted Agent Client Protocol agent for the T3 Code check: no model, no network, no login.
// It behaves like a real agent where that has broken Aperture before: it streams in small pieces
// over seconds, says something and runs a tool before it answers (so T3 holds the reply as
// several messages and shows the last), writes long answers with headings, lists, a quote and code, forks a session natively
// (as Antigravity does), and is often still busy when an edit arrives. Every prompt it gets is
// appended to $APERTURE_AGENT_LOG, so the check can read what the agent was told.
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

/** The first answer: long, with headings, a list, a quote and code, after a tool run as real agents do. */
export const ANSWER = [
  "## How a failing job moves",
  "Each job enters the queue with an attempt count of zero. A worker leases it for thirty seconds, runs it, and acknowledges it on success, which removes it for good.",
  "If the job throws, the worker records the error, increments the attempt count and puts the job back with a delay that doubles on each attempt: ten seconds, then twenty, then forty. After five failed attempts the job moves to a dead-letter queue instead.",
  "### What the worker checks",
  "- The lease is still held when the job finishes.\n- The attempt count is below the limit of five.\n- The error is worth retrying, not a bad payload.",
  "> A retry that cannot succeed only delays the alert.",
  "```ts\nconst delay = 10_000 * 2 ** (attempt - 1);\n```",
  "## When a worker crashes",
  "A worker that crashes never acknowledges, so its lease runs out and another worker picks the job up. That is why every job must be safe to run twice.",
].join("\n\n");
/** A long answer for the question the check sends to keep the agent busy while edits arrive. */
const BUSY =
  "Dead letters stay until someone looks at them.\n\nThe queue keeps each one with its last error, its payload and every attempt's timestamp, so the person on call can see what went wrong without rerunning it.\n\nMost teams replay a dead letter by hand once the cause is fixed, and delete the ones that can never succeed.";
const SHORT = "The on-call engineer gets the alert, through the same channel as any other page.";
/** What a real agent says before it runs a tool in an edit's side chat; T3 folds it away as work. */
const PREAMBLE = "Reading the thread first.";
const DIAGRAM =
  "```mermaid\nflowchart LR\n  Q[Queue] -->|lease| W[Worker]\n  W -->|success| D[Done]\n  W -->|failure| R[Retry with delay]\n  R --> Q\n  R -->|five failures| X[Dead letter]\n```\n\nA failed job returns to the queue with a longer delay each time. After five failures it leaves for the dead-letter queue.";
// Two paragraphs, because T3 Code hands a reply to its web app a paragraph at a time.
const REWRITE =
  "A worker leases the job for thirty seconds and nobody else can take it during that window.\n\nIf the worker finishes, it acknowledges the job, and the queue deletes it.";
/** A note for Research and Prove: it sits under the passage, which stays as it was. */
const NOTE = "Checked against the queue's documentation: the doubling delay and the limit of five match the current release.";
/** A zoom-in on the newest reply, worded apart from every other answer so the check can find it. */
const NEWEST = "Whoever is on call that week gets the page, in the same tool as every other alert.";
const CONDENSE = "Failures retry with a doubling delay; five failures send the job to the dead-letter queue.";

/**
 * What one prompt gets: optional words before a tool run, the tool run, then the answer itself.
 * T3 shows the last message as the reply and folds what came before the tool into "Worked for".
 */
/**
 * Replay mode (APERTURE_AGENT_REPLAY = a thread-shape fixture): the n-th prompt gets the assistant
 * messages that followed the n-th user message in that thread, a tool run between each, so a check can
 * rebuild a real thread's shape on a fresh server.
 */
const replayGroups = (() => {
  const path = process.env.APERTURE_AGENT_REPLAY;
  if (!path) return null;
  const { messages } = JSON.parse(readFileSync(path, "utf8"));
  const groups = [];
  for (const message of messages) {
    if (message.role === "user") groups.push([]);
    else groups.at(-1)?.push(message.text);
  }
  return groups;
})();
let replayed = 0;

export function replyFor(prompt) {
  if (replayGroups) {
    const group = replayGroups[replayed++] ?? [];
    return group.length === 0 ? { before: null, tool: false, text: "Ok." } : { replay: group };
  }
  // T3 puts handed-over history (a fork's thread, a merged edit) before the person's own message;
  // only that message is the request.
  const request = (prompt.split("User message:\n").at(-1) ?? prompt).replace(/^[\s\S]*<user_request>\n?/u, "").trim();
  // An edit names its action at the start of its request ("Zoom in: ...") or, in older edits, in its marker.
  const marker = /^<!-- aperture:v2 [^>]*\bop=([A-Za-z]+)/u.exec(request)?.[1];
  const named = /^(Diagram|Condense|Zoom in|Redirect|Research|Prove):/u.exec(request)?.[1];
  const action = marker ?? named?.toLowerCase().replace(" in", "In");
  // The floor: a model that errors part-way through an edit, after it has already said something.
  if (action && /cannot succeed only delays/u.test(request)) return { before: PREAMBLE, tool: false, text: "", error: "the model is overloaded" };
  if (action === "diagram") return { before: PREAMBLE, tool: true, text: DIAGRAM };
  if (action === "zoomIn" && /same channel as any other page/u.test(request)) return { before: PREAMBLE, tool: true, text: NEWEST, slow: true };
  if (action === "research" || action === "prove") return { before: PREAMBLE, tool: true, text: NOTE };
  if (action === "condense") return { before: null, tool: false, text: CONDENSE };
  if (action) return { before: PREAMBLE, tool: true, text: REWRITE };
  if (/dead letters stay/iu.test(request)) return { before: null, tool: true, text: BUSY, slow: true };
  if (/keeps failing/iu.test(request)) return { before: null, tool: true, text: ANSWER };
  return { before: null, tool: false, text: SHORT };
}

// Small pieces at a steady pace, as a model streams; the busy answer is slower, so edits land mid-turn.
const CHUNK_MS = Number(process.env.APERTURE_AGENT_CHUNK_MS ?? 25);
const SLOW_CHUNK_MS = Number(process.env.APERTURE_AGENT_SLOW_CHUNK_MS ?? 160);
const TOOL_MS = 900;
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MODELS = { currentModelId: "scripted", availableModels: [{ modelId: "scripted", name: "Scripted" }] };
const log = (entry) => process.env.APERTURE_AGENT_LOG && appendFileSync(process.env.APERTURE_AGENT_LOG, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);

async function stream(sessionId, text, pace) {
  for (const chunk of text.match(/.{1,6}/gsu) ?? []) {
    await sleep(pace);
    send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunk } } } });
  }
}

async function handle(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: false, audio: false, embeddedContext: true },
          sessionCapabilities: { fork: {}, load: {} },
        },
        authMethods: [],
        agentInfo: { name: "aperture-check", version: "2" },
      };
    case "session/new":
      return { sessionId: randomUUID(), models: MODELS };
    case "session/load":
      return { models: MODELS };
    case "session/fork": {
      const sessionId = randomUUID();
      log({ kind: "fork", from: params.sessionId, sessionId });
      return { sessionId, models: MODELS };
    }
    case "session/prompt": {
      const prompt = (params.prompt ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n");
      log({ kind: "prompt", sessionId: params.sessionId, prompt });
      const reply = replyFor(prompt);
      if (reply.replay) {
        for (const [index, text] of reply.replay.entries()) {
          if (index > 0) {
            const toolCallId = `tool-${randomUUID()}`;
            send({ method: "session/update", params: { sessionId: params.sessionId, update: { toolCallId, sessionUpdate: "tool_call", title: "Read the thread", kind: "read", status: "in_progress" } } });
            send({ method: "session/update", params: { sessionId: params.sessionId, update: { toolCallId, sessionUpdate: "tool_call_update", status: "completed" } } });
          }
          await stream(params.sessionId, text, 0);
        }
        return { stopReason: "end_turn" };
      }
      if (reply.before) await stream(params.sessionId, reply.before, CHUNK_MS);
      if (reply.tool) {
        const toolCallId = `tool-${randomUUID()}`;
        const update = (fields) => send({ method: "session/update", params: { sessionId: params.sessionId, update: { toolCallId, ...fields } } });
        update({ sessionUpdate: "tool_call", title: "Read the thread", kind: "read", status: "in_progress" });
        await sleep(TOOL_MS);
        update({ sessionUpdate: "tool_call_update", status: "completed" });
      }
      if (reply.error) throw new Error(reply.error);
      await stream(params.sessionId, reply.text, reply.slow ? SLOW_CHUNK_MS : CHUNK_MS);
      return { stopReason: "end_turn" };
    }
    default:
      return {};
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    const message = JSON.parse(line);
    if (message.method === undefined || message.id === undefined) return;
    handle(message.method, message.params ?? {}).then(
      (result) => send({ id: message.id, result }),
      (error) => send({ id: message.id, error: { code: -32603, message: String(error) } }),
    );
  });
}
