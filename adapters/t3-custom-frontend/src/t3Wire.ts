import type { ApertureTurn } from "@aperture/core";

/** Header every orchestration request carries; T3 Code v0.1.16 speaks protocol 2. */
export const T3_PROTOCOL_HEADER = "x-t3-orchestration-protocol";
export const T3_PROTOCOL_VERSION = "2";

export interface T3ThreadSummary {
  readonly id: string;
  readonly title: string;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class T3WireError extends Error {}

/** Reads the thread list out of `GET /api/orchestration/shell`. */
export function decodeShellThreads(snapshot: unknown): T3ThreadSummary[] {
  if (!isObj(snapshot) || !Array.isArray(snapshot["threads"])) {
    throw new T3WireError("The shell snapshot has no thread list.");
  }
  if (snapshot["compactShell"] !== undefined || snapshot["idTable"] !== undefined) {
    throw new T3WireError("The server sent the compact shell wire, which this frontend does not expand.");
  }
  return snapshot["threads"].flatMap((thread): T3ThreadSummary[] =>
    isObj(thread) && typeof thread["id"] === "string"
      ? [{ id: thread["id"], title: typeof thread["title"] === "string" && thread["title"] ? thread["title"] : "Untitled thread" }]
      : [],
  );
}

/** Reads the conversation out of `GET /api/orchestration/threads/:id` (`projection.messages`). */
export function decodeThreadTurns(snapshot: unknown): ApertureTurn[] {
  const projection = isObj(snapshot) ? snapshot["projection"] : undefined;
  const messages = isObj(projection) ? projection["messages"] : undefined;
  if (!Array.isArray(messages)) throw new T3WireError("The thread snapshot has no messages.");
  return messages.flatMap((message): ApertureTurn[] => {
    if (!isObj(message) || typeof message["id"] !== "string" || typeof message["text"] !== "string") return [];
    const role = message["role"];
    if (role !== "user" && role !== "assistant") return [];
    return [
      {
        id: message["id"],
        role,
        text: message["text"],
        streaming: message["streaming"] === true,
        meta: { messageId: message["id"] },
      },
    ];
  });
}

/** Quotes a passage as a blockquote; the codec reads it back without a host-specific format. */
export const formatBlockquoteCitation = (text: string) =>
  `${text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n")}\n\n`;

/** The first blockquote after the Aperture marker line is the cited passage. */
export function extractBlockquoteCitation(userText: string, _targetId: string): string | null {
  const lines = userText.split("\n").slice(1);
  const start = lines.findIndex((line) => line.startsWith(">"));
  if (start === -1) return null;
  const quoted: string[] = [];
  for (const line of lines.slice(start)) {
    if (!line.startsWith(">")) break;
    quoted.push(line.replace(/^>[ \t]?/u, ""));
  }
  const text = quoted.join("\n");
  return text.trim() ? text : null;
}
