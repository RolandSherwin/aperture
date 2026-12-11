import { apertureBlockquote } from "./codec.ts";

/** Quotes a passage as a blockquote; the codec reads it back without a host-specific format. */
export const formatBlockquoteCitation = (text: string) => `${apertureBlockquote(text)}\n\n`;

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
