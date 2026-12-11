import { describe, expect, it } from "vitest";

import { extractBlockquoteCitation, formatBlockquoteCitation } from "./blockquoteCitation.ts";

describe("blockquote citations", () => {
  it("quotes a passage as a blockquote and reads exactly that quote back", () => {
    const quoted = formatBlockquoteCitation("line one\n\nline three");
    expect(quoted).toBe("> line one\n>\n> line three\n\n");
    expect(extractBlockquoteCitation(`<!-- marker -->\n${quoted}Shorter.`, "m2")).toBe("line one\n\nline three");
    expect(extractBlockquoteCitation("plain message", "m2")).toBeNull();
  });
});
