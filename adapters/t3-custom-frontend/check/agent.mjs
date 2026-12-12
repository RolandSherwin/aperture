#!/usr/bin/env node
// A scripted Agent Client Protocol agent for the T3 Code check: no model, no network, no login.
// It answers a plain prompt with a fixed answer and an Aperture edit request with a fixed edit,
// so the check exercises T3's real server, provider runtime and web app end to end.
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const ANSWER = [
  "Each job enters the queue with an attempt count of zero. A worker leases it for thirty seconds, runs it, and acknowledges it on success, which removes it for good.",
  "If the job throws, the worker records the error, increments the attempt count and puts the job back with a delay that doubles on each attempt: ten seconds, then twenty, then forty. After five failed attempts the job moves to a dead-letter queue instead.",
  "A worker that crashes never acknowledges, so its lease runs out and another worker picks the job up. That is why every job must be safe to run twice.",
].join("\n\n");
const DIAGRAM =
  "```mermaid\nflowchart LR\n  Q[Queue] -->|lease| W[Worker]\n  W -->|success| D[Done]\n  W -->|failure| R[Retry with delay]\n  R --> Q\n  R -->|five failures| X[Dead letter]\n```\n\nA failed job returns to the queue with a longer delay each time. After five failures it leaves for the dead-letter queue.";
const REWRITE =
  // Two paragraphs, because T3 Code hands a reply to its web app a paragraph at a time.
  "A worker leases the job for thirty seconds and nobody else can take it during that window.\n\nIf the worker finishes, it acknowledges the job, and the queue deletes it.";

/** The reply for one prompt: Aperture's marker names the action, a plain prompt gets the answer. */
export function replyFor(prompt) {
  const op = /<!-- aperture:v2 [^>]*\bop=([A-Za-z]+)/u.exec(prompt)?.[1];
  if (!op) return ANSWER;
  return op === "diagram" ? DIAGRAM : REWRITE;
}

// Slow enough that the check can look at a reply while it is still arriving.
const CHUNK_MS = 60;
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MODELS = { currentModelId: "scripted", availableModels: [{ modelId: "scripted", name: "Scripted" }] };

async function handle(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, promptCapabilities: { image: false, audio: false, embeddedContext: true } },
        authMethods: [],
        agentInfo: { name: "aperture-check", version: "1" },
      };
    case "session/new":
      return { sessionId: randomUUID(), models: MODELS };
    case "session/load":
      return { models: MODELS };
    case "session/prompt": {
      const prompt = (params.prompt ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n");
      for (const chunk of replyFor(prompt).match(/\S+\s*|\s+/gu) ?? []) {
        await sleep(CHUNK_MS);
        send({
          method: "session/update",
          params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunk } } },
        });
      }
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
