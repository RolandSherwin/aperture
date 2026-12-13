import { describe, expect, it } from "vitest";

import {
  encodeApertureBatchPrompt,
  encodeApertureInPlacePrompt,
  encodeApertureRevertNote,
  parseApertureMarker,
  splitAperturePrompt,
  stripApertureRevertedHeader,
  withApertureRevertNote,
} from "./codec.ts";
import { formatApertureBatchPrompt } from "./queue.ts";
import {
  applyApertureReplacements,
  apertureReplacements,
  apertureVersionSnapshots,
  buildAnchoredMarkdownSegments,
  expandSelectionScope,
  projectApertureTurns,
  withLiveApertureText,
} from "./projection.ts";
import type { ApertureQueuedEditInput, ApertureTurn } from "./types.ts";

// A neutral host: citations are `[[quote id]]text[[/quote]]`, rows are a host's own timeline shape.
interface AssistantCitation {
  readonly messageId: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}
const formatAssistantCitationForComposer = (cited: AssistantCitation) =>
  `[[quote ${cited.messageId}]]${cited.text}[[/quote]]\n\n`;
const extractCitationText = (userText: string, targetId: string) =>
  new RegExp(String.raw`\[\[quote ${targetId}\]\]([\s\S]*?)\[\[/quote\]\]`, "u").exec(userText)?.[1] ??
  null;

interface MessagesTimelineRow {
  readonly kind: "message" | "work" | "assistant-meta" | "working";
  readonly id: string;
  readonly message?: { readonly id: string; readonly role: "user" | "assistant"; readonly text: string; readonly streaming: boolean };
  readonly itemId?: string;
}

const rowTurn = (row: MessagesTimelineRow): ApertureTurn =>
  row.kind !== "message" || !row.message
    ? { id: row.id, role: "activity", text: "", streaming: row.kind === "working" }
    : {
        id: row.id,
        role: row.message.role,
        text: row.message.text,
        streaming: row.message.streaming,
        meta: { messageId: row.message.id, streamKey: row.itemId },
      };

function projectApertureTimeline(rows: MessagesTimelineRow[], undone: ReadonlySet<string>) {
  const { hiddenTurnIds, effectsByMessageId, effects } = projectApertureTurns(
    rows.map(rowTurn),
    undone,
    extractCitationText,
  );
  return {
    rows: hiddenTurnIds.size === 0 ? rows : rows.filter((row) => !hiddenTurnIds.has(row.id)),
    effectsByMessageId,
    effects,
  };
}

const TARGET = "assistant-1";

function citation(text: string, start = 10): AssistantCitation {
  return { messageId: TARGET, text, start, end: start + text.length };
}

function encode(
  op: string,
  label: string,
  cited: AssistantCitation,
  mode: "replace" | "attach" = "replace",
  instruction = "Do the thing.",
) {
  return encodeApertureInPlacePrompt({
    marker: { mode, op, scope: "phrase", target: cited.messageId, start: cited.start, end: cited.end, label },
    citation: formatAssistantCitationForComposer(cited),
    citedText: cited.text,
    instruction,
  });
}

function prompt(
  source: "condense" | "zoomIn" | "diagram",
  text: string,
  mode: "replace" | "attach" = "replace",
) {
  const label = source === "condense" ? "Condense" : source === "zoomIn" ? "Zoom in" : "Diagram";
  return encode(source, label, citation(text), mode);
}

function message(
  id: string,
  role: "user" | "assistant",
  text: string,
  options: { streaming?: boolean; itemId?: string } = {},
): MessagesTimelineRow {
  return {
    kind: "message",
    id,
    message: { id, role, text, streaming: options.streaming ?? false },
    ...(options.itemId ? { itemId: options.itemId } : {}),
  };
}

const work = (id: string): MessagesTimelineRow => ({ kind: "work", id });
const meta = (id: string, _replyId: string): MessagesTimelineRow => ({ kind: "assistant-meta", id });

const BASE_ROWS = [
  message("user-0", "user", "How does caching work?"),
  message("assistant-1", "assistant", "The system deploys a distributed Redis cache."),
];

describe("aperture in-place codec", () => {
  it("round-trips the target, op, mode, scope, offsets, label and cited text", () => {
    const encoded = encode("zoomIn", "Zoom in & out", citation("distributed Redis cache", 22));

    expect(
      encoded.startsWith(
        "<!-- aperture:v2 mode=replace op=zoomIn scope=phrase target=assistant-1 start=22 end=45 label=Zoom%20in%20%26%20out -->",
      ),
    ).toBe(true);
    expect(encoded).toContain("Respond with ONLY the exact replacement text");
    expect(parseApertureMarker(encoded, extractCitationText)).toEqual({
      mode: "replace",
      op: "zoomIn",
      scope: "phrase",
      target: "assistant-1",
      start: 22,
      end: 45,
      label: "Zoom in & out",
      citedText: "distributed Redis cache",
    });
  });

  it("encodes attach mode without the replacement directive", () => {
    const encoded = prompt("diagram", "the cache", "attach");

    expect(encoded).not.toContain("Respond with ONLY");
    expect(parseApertureMarker(encoded, extractCitationText)).toMatchObject({
      mode: "attach",
      op: "diagram",
    });
  });

  it("still reads aperture:v1 markers written before the upgrade", () => {
    const text =
      "<!-- aperture:v1 mode=replace op=condense target=assistant-1 start=0 end=9 label=Condense -->\n> the cache\n\nShorter.";

    expect(parseApertureMarker(text)).toEqual({
      mode: "replace",
      op: "condense",
      scope: "phrase",
      target: "assistant-1",
      start: 0,
      end: 9,
      label: "Condense",
      citedText: "the cache",
    });
  });

  it("reads custom ops verbatim from the marker and rejects unsafe ones", () => {
    const custom = (op: string) =>
      `<!-- aperture:v2 mode=attach op=${op} scope=phrase target=assistant-1 start=0 end=9 label=Explain%20like%20I'm%205 -->\n> the cache`;

    expect(parseApertureMarker(custom("eli5"))).toMatchObject({
      op: "eli5",
      mode: "attach",
      label: "Explain like I'm 5",
    });
    expect(parseApertureMarker(custom("my-team_check-2"))?.op).toBe("my-team_check-2");
    expect(parseApertureMarker(custom("drop;table"))).toBeNull();
    expect(parseApertureMarker(custom("x".repeat(49)))).toBeNull();
    expect(parseApertureMarker("Please condense this")).toBeNull();
  });

  it("quotes a whole section and reads it back from the blockquote", () => {
    const section = "## Caching\n\nReads hit Redis first.\n\n- TTL is 60s";
    const encoded = encodeApertureInPlacePrompt({
      marker: {
        mode: "replace",
        op: "condense",
        scope: "section",
        target: "assistant-1",
        start: 4,
        end: 4 + section.length,
        label: "Condense",
      },
      citation: formatAssistantCitationForComposer(citation("Caching")),
      citedText: section,
      instruction: "Condense it.",
    });

    // The agent is told to read the whole topic and carry the change through every coupled line.
    expect(encoded).toContain("one whole topic");
    expect(encoded).toContain("adjust any line in the topic that depends on what changed");
    expect(parseApertureMarker(encoded, extractCitationText)).toMatchObject({
      scope: "section",
      citedText: section,
    });
    // A batch carrying a section edit says how to answer it too, and the instruction still reads back clean.
    const batch = encodeApertureBatchPrompt([
      { marker: { mode: "replace", op: "condense", scope: "section", target: "assistant-1", start: 4, end: 4 + section.length, label: "Condense" }, citation: "", citedText: section, instruction: "Condense it." },
      { marker: { mode: "replace", op: "zoom", scope: "phrase", target: "assistant-1", start: 0, end: 5, label: "Zoom" }, citation: "> Intro\n\n", citedText: "Intro", instruction: "Expand it." },
    ]);
    expect(batch).toContain("A scope=section edit quotes one whole topic");
    expect(splitAperturePrompt(encoded)?.[0]?.instruction).toBe("Condense it.");
  });
});

describe("aperture undo sync", () => {
  const reverted = [{ id: "user-2", label: "Condense", excerpt: "distributed Redis cache" }];

  it("prefixes the next normal message with one hidden marker and a one-line note", () => {
    const sent = withApertureRevertNote("What about TTLs?", reverted);

    expect(sent).toBe(
      '<!-- aperture:reverted ids=user-2 -->\n[Note: reverted earlier "Condense" edit on "distributed Redis cache"; treat original as active.]\nWhat about TTLs?',
    );
    expect(stripApertureRevertedHeader(sent)).toBe("What about TTLs?");
  });

  it("leaves Aperture prompts, empty queues and ordinary text untouched", () => {
    const aperturePrompt = prompt("condense", "distributed Redis cache");

    expect(withApertureRevertNote(aperturePrompt, reverted)).toBe(aperturePrompt);
    expect(withApertureRevertNote("Hi", [])).toBe("Hi");
    expect(stripApertureRevertedHeader("Hi <!-- aperture:reverted ids=x -->")).toBe(
      "Hi <!-- aperture:reverted ids=x -->",
    );
  });

  it("keeps a reverted note from being read as an in-place edit after reload", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", `${encodeApertureRevertNote(reverted)}Next question`),
    ];

    expect(projectApertureTimeline(rows, new Set()).rows).toBe(rows);
  });
});

describe("applyApertureReplacements", () => {
  const patch = (citedText: string, replacement: string, start = 0) => ({
    citedText,
    replacement,
    start,
  });

  it("replaces the exact occurrence nearest the cited offset", () => {
    const markdown = "Cache reads. Later, cache reads again.";

    expect(applyApertureReplacements(markdown, [patch("cache reads", "lookups", 20)])).toBe(
      "Cache reads. Later, lookups again.",
    );
  });

  it("matches across soft wraps and repeated spaces", () => {
    const markdown = "The system deploys a\ndistributed   Redis cache today.";

    expect(
      applyApertureReplacements(markdown, [
        patch("deploys a distributed Redis cache", "uses Valkey"),
      ]),
    ).toBe("The system uses Valkey today.");
  });

  it("splices rendered text back into bold, code and link markdown", () => {
    expect(
      applyApertureReplacements("Use a **write-through** cache now.", [
        patch("a write-through cache", "an LRU cache"),
      ]),
    ).toBe("Use an LRU cache now.");
    expect(
      applyApertureReplacements("Call `flush()` before exit.", [
        patch("Call flush() before", "Run cleanup before"),
      ]),
    ).toBe("Run cleanup before exit.");
    expect(
      applyApertureReplacements("Read [the docs](https://example.com) first, then code.", [
        patch("the docs first", "the guide first"),
      ]),
    ).toBe("Read the guide first, then code.");
    expect(
      applyApertureReplacements("Read [the docs](https://example.com) first.", [
        patch("docs", "manual"),
      ]),
    ).toBe("Read [the manual](https://example.com) first.");
  });

  it("chains edits so a later edit targets the earlier replacement", () => {
    const markdown = "Intro.\n\nCaching is fast.\n\nOutro.";

    expect(
      applyApertureReplacements(markdown, [
        patch("Caching is fast.", "Caching is fast because reads skip the database entirely."),
        patch("reads skip the database entirely", "reads skip the DB"),
      ]),
    ).toBe("Intro.\n\nCaching is fast because reads skip the DB.\n\nOutro.");
  });

  it("strips wrapping quotes and a lone code fence from the reply", () => {
    expect(
      applyApertureReplacements("A long passage.", [patch("long passage", '"short one"')]),
    ).toBe("A short one.");
    expect(
      applyApertureReplacements("A long passage.", [patch("long passage", "```\nshort one\n```")]),
    ).toBe("A short one.");
  });

  it("replaces the closest paragraph, else appends, when the passage no longer matches", () => {
    const markdown = "Intro.\n\nThe cache invalidates on every write.\n\nOutro.";

    expect(
      applyApertureReplacements(markdown, [
        patch("The cache invalidates on each write.", "Writes invalidate the cache."),
      ]),
    ).toBe("Intro.\n\nWrites invalidate the cache.\n\nOutro.");
    expect(
      applyApertureReplacements(markdown, [patch("Something unrelated entirely", "Kept.")]),
    ).toBe(`${markdown}\n\nKept.`);
  });
});

describe("projectApertureTimeline", () => {
  it("leaves ordinary turns untouched", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", "Thanks"),
      work("work-2"),
      message("assistant-3", "assistant", "Sure."),
    ];

    const projection = projectApertureTimeline(rows, new Set());

    expect(projection.rows).toBe(rows);
    expect(projection.effectsByMessageId.size).toBe(0);
  });

  it("folds the whole Aperture turn and attaches a completed replace edit to the target", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", prompt("condense", "distributed Redis cache")),
      work("work-2"),
      message("assistant-3", "assistant", "Redis cache"),
      meta("meta-3", "assistant-3"),
      message("user-4", "user", "Next question"),
    ];

    const projection = projectApertureTimeline(rows, new Set());

    expect(projection.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1", "user-4"]);
    const effects = projection.effectsByMessageId.get(TARGET) ?? [];
    expect(effects).toEqual([
      expect.objectContaining({
        id: "user-2",
        mode: "replace",
        op: "condense",
        label: "Condense",
        citedText: "distributed Redis cache",
        replyId: "assistant-3",
        replyText: "Redis cache",
        streaming: false,
        undone: false,
      }),
    ]);
    expect(
      applyApertureReplacements(
        "The system deploys a distributed Redis cache.",
        apertureReplacements(effects),
      ),
    ).toBe("The system deploys a Redis cache.");
  });

  it("marks a streaming reply, and a pending reply while the turn is still working", () => {
    const streamingRows = [
      ...BASE_ROWS,
      message("user-2", "user", prompt("zoomIn", "Redis cache")),
      message("assistant-3", "assistant", "", { streaming: true, itemId: "item-3" }),
    ];
    const pendingRows = [
      ...BASE_ROWS,
      message("user-2", "user", prompt("zoomIn", "Redis cache")),
      { kind: "working", id: "working" } satisfies MessagesTimelineRow,
    ];

    expect(
      projectApertureTimeline(streamingRows, new Set()).effectsByMessageId.get(TARGET),
    ).toEqual([expect.objectContaining({ streaming: true, replyStreamKey: "item-3" })]);
    const pending = projectApertureTimeline(pendingRows, new Set());
    expect(pending.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1"]);
    expect(pending.effectsByMessageId.get(TARGET)).toEqual([
      expect.objectContaining({ streaming: true, replyId: null, replyText: "" }),
    ]);
  });

  it("folds an edit that ended without a reply, keeping its notice and leaving the passage as it was", () => {
    const turns = [
      ...BASE_ROWS.map(rowTurn),
      rowTurn(message("user-2", "user", prompt("zoomIn", "Redis cache"))),
      { id: "failed", role: "activity", text: "", streaming: false, notice: "The agent stopped before answering." },
    ] satisfies ApertureTurn[];
    const projection = projectApertureTurns(turns, new Set(), extractCitationText);
    expect(projection.hiddenTurnIds).toEqual(new Set(["user-2", "failed"]));
    const effects = projection.effectsByMessageId.get(TARGET) ?? [];
    expect(effects).toEqual([
      expect.objectContaining({ streaming: false, replyText: "", notice: "The agent stopped before answering." }),
    ]);
    expect(apertureReplacements(effects)).toEqual([]);
  });

  it("attaches diagram notes and skips undone edits", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", prompt("condense", "distributed Redis cache")),
      message("assistant-3", "assistant", "Redis cache"),
      message("user-4", "user", prompt("diagram", "Redis cache", "attach")),
      message("assistant-5", "assistant", "```mermaid\ngraph TD; A-->B\n```"),
    ];

    const projection = projectApertureTimeline(rows, new Set(["user-2"]));
    const effects = projection.effectsByMessageId.get(TARGET) ?? [];

    expect(projection.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1"]);
    expect(effects.map((effect) => [effect.op, effect.mode, effect.undone])).toEqual([
      ["condense", "replace", true],
      ["diagram", "attach", false],
    ]);
    expect(apertureReplacements(effects)).toEqual([]);
  });

  it("folds custom ops after reload using only the marker, with no action registry", () => {
    const eli5 = encode("eli5", "ELI5", citation("distributed Redis cache"));
    const hyphen = encode("team-check_2", "Team check", citation("Redis cache"), "attach");
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", eli5),
      message("assistant-3", "assistant", "a shared memory box"),
      message("user-4", "user", hyphen),
      message("assistant-5", "assistant", "Looks right."),
    ];

    const projection = projectApertureTimeline(rows, new Set());

    expect(projection.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1"]);
    expect(
      (projection.effectsByMessageId.get(TARGET) ?? []).map((effect) => [
        effect.op,
        effect.mode,
        effect.label,
      ]),
    ).toEqual([
      ["eli5", "replace", "ELI5"],
      ["team-check_2", "attach", "Team check"],
    ]);
  });

  it("keeps a turn visible when its target is missing or it ended without a reply", () => {
    const orphan = [message("user-2", "user", prompt("condense", "distributed Redis cache"))];
    const failed = [
      ...BASE_ROWS,
      message("user-2", "user", prompt("condense", "distributed Redis cache")),
      work("work-2"),
    ];

    expect(projectApertureTimeline(orphan, new Set()).rows).toBe(orphan);
    expect(projectApertureTimeline(failed, new Set()).rows).toBe(failed);
  });
});

function queued(
  op: string,
  label: string,
  text: string,
  start: number,
  mode: "replace" | "attach" = "replace",
): ApertureQueuedEditInput {
  return {
    targetId: TARGET,
    op,
    label,
    mode,
    scope: "phrase",
    citedText: text,
    start,
    end: start + text.length,
    instruction: "Do the thing.",
    formattedCitation: formatAssistantCitationForComposer(citation(text, start)),
  };
}

const out = (index: number, text: string) =>
  `<!-- aperture:out i=${index} -->\n${text}\n<!-- /aperture:out -->`;

describe("projectApertureTimeline with a queued batch", () => {
  const ORIGINAL = "The system deploys a distributed Redis cache.";
  const BATCH = formatApertureBatchPrompt([
    queued("redirect", "Redirect", "The system", 0),
    queued("condense", "Condense", "distributed Redis cache", 21),
  ]);

  it("folds the batch turn away and applies both replacements to the original in place", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", BATCH),
      work("work-2"),
      message("assistant-3", "assistant", `${out(1, "Our service")}\n${out(2, "Redis cache")}`),
      meta("meta-3", "assistant-3"),
      message("user-4", "user", "Next question"),
    ];

    const projection = projectApertureTimeline(rows, new Set());
    const effects = projection.effectsByMessageId.get(TARGET) ?? [];

    expect(projection.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1", "user-4"]);
    expect(effects.map((effect) => [effect.id, effect.op, effect.replyText])).toEqual([
      ["user-2#1", "redirect", "Our service"],
      ["user-2#2", "condense", "Redis cache"],
    ]);
    expect(applyApertureReplacements(ORIGINAL, apertureReplacements(effects))).toBe(
      "Our service deploys a Redis cache.",
    );
  });

  it("applies a rewrite and anchors a diagram under its own paragraph from one turn", () => {
    const text = `${ORIGINAL}\n\nTelemetry exports metrics.`;
    const rows = [
      message("user-0", "user", "How does caching work?"),
      message("assistant-1", "assistant", text),
      message(
        "user-2",
        "user",
        formatApertureBatchPrompt([
          queued("condense", "Condense", "distributed Redis cache", 21),
          queued("diagram", "Diagram", "The system deploys", 0, "attach"),
        ]),
      ),
      message("assistant-3", "assistant", `${out(1, "Redis cache")}\n${out(2, "graph TD; A-->B")}`),
    ];

    const effects = projectApertureTimeline(rows, new Set()).effectsByMessageId.get(TARGET) ?? [];
    const applied = applyApertureReplacements(text, apertureReplacements(effects));
    const segments = buildAnchoredMarkdownSegments(
      applied,
      effects.filter((effect) => effect.mode === "attach"),
    );

    expect(
      segments.map((segment) =>
        segment.kind === "attach" ? segment.effect.replyText : segment.text,
      ),
    ).toEqual([
      "The system deploys a Redis cache.",
      "graph TD; A-->B",
      "Telemetry exports metrics.",
    ]);
  });

  it("gives each edit its own slice of a reply that is still streaming", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", BATCH),
      message("assistant-3", "assistant", out(1, "Our service"), {
        streaming: true,
        itemId: "item-3",
      }),
    ];
    const projection = projectApertureTimeline(rows, new Set());
    const effects = projection.effectsByMessageId.get(TARGET) ?? [];

    expect(projection.rows.map((row) => row.id)).toEqual(["user-0", "assistant-1"]);
    expect(
      effects.map((effect) => [effect.streaming, effect.replyStreamKey, effect.replyText]),
    ).toEqual([
      [true, "item-3", "Our service"],
      [true, "item-3", ""],
    ]);
    const live = `${out(1, "Our service")}\n<!-- aperture:out i=2 -->\nRedis ca<!-- /aper`;
    expect(withLiveApertureText(effects, live).map((effect) => effect.replyText)).toEqual([
      "Our service",
      "Redis ca",
    ]);
  });

  it("keeps a finished reply visible when the model ignored the output tags", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", BATCH),
      message("assistant-3", "assistant", "1. Our service\n2. Redis cache"),
    ];

    const projection = projectApertureTimeline(rows, new Set());

    expect(projection.rows).toBe(rows);
    expect(projection.effects).toEqual([]);
  });

  it("undoes one edit of a batch and keeps its sibling applied", () => {
    const rows = [
      ...BASE_ROWS,
      message("user-2", "user", BATCH),
      message("assistant-3", "assistant", `${out(1, "Our service")}\n${out(2, "Redis cache")}`),
    ];

    const effects =
      projectApertureTimeline(rows, new Set(["user-2#1"])).effectsByMessageId.get(TARGET) ?? [];

    expect(effects.map((effect) => effect.undone)).toEqual([true, false]);
    expect(applyApertureReplacements(ORIGINAL, apertureReplacements(effects))).toBe(
      "The system deploys a Redis cache.",
    );
  });
});

describe("buildAnchoredMarkdownSegments", () => {
  const note = (id: string, citedText: string, start = 0) =>
    ({
      id,
      target: TARGET,
      mode: "attach",
      op: "diagram",
      scope: "phrase",
      label: "Diagram",
      citedText,
      start,
      end: start + citedText.length,
      replyId: null,
      replyStreamKey: undefined,
      replyText: "graph TD; A-->B",
      batchSlot: null,
      streaming: false,
      undone: false,
      notice: null,
    }) as const;
  const shape = (segments: ReturnType<typeof buildAnchoredMarkdownSegments>) =>
    segments.map((segment) =>
      segment.kind === "attach" ? `[${segment.effect.id}]` : segment.text,
    );

  const THREE =
    "First paragraph about caching.\n\nMiddle paragraph about Redis.\n\nLast paragraph.";

  it("places a note directly under the first or a middle paragraph", () => {
    expect(shape(buildAnchoredMarkdownSegments(THREE, [note("n1", "about caching")]))).toEqual([
      "First paragraph about caching.",
      "[n1]",
      "Middle paragraph about Redis.\n\nLast paragraph.",
    ]);
    expect(shape(buildAnchoredMarkdownSegments(THREE, [note("n1", "about Redis", 40)]))).toEqual([
      "First paragraph about caching.\n\nMiddle paragraph about Redis.",
      "[n1]",
      "Last paragraph.",
    ]);
  });

  it("places a note under the list item it cites", () => {
    const markdown = "Steps:\n\n1. Read the key\n2. Miss the cache\n3. Load from disk";

    expect(shape(buildAnchoredMarkdownSegments(markdown, [note("n1", "Miss the cache")]))).toEqual([
      "Steps:\n\n1. Read the key\n2. Miss the cache",
      "[n1]",
      "3. Load from disk",
    ]);
  });

  it("never splits inside a fenced code block", () => {
    const markdown = "Setup:\n\n```ts\nconst a = 1;\n\nconst cache = new Map();\n```\n\nDone.";

    expect(shape(buildAnchoredMarkdownSegments(markdown, [note("n1", "const a = 1;")]))).toEqual([
      "Setup:\n\n```ts\nconst a = 1;\n\nconst cache = new Map();\n```",
      "[n1]",
      "Done.",
    ]);
  });

  it("puts notes on separate paragraphs under their own paragraph, in reading order", () => {
    expect(
      shape(
        buildAnchoredMarkdownSegments(THREE, [
          note("late", "Last paragraph"),
          note("early", "First paragraph"),
        ]),
      ),
    ).toEqual([
      "First paragraph about caching.",
      "[early]",
      "Middle paragraph about Redis.\n\nLast paragraph.",
      "[late]",
    ]);
  });

  it("falls back to the end of the message when the cited span is gone", () => {
    expect(
      shape(buildAnchoredMarkdownSegments(THREE, [note("n1", "Something unrelated entirely")])),
    ).toEqual([THREE, "[n1]"]);
  });
});

describe("apertureVersionSnapshots", () => {
  it("gives the original and each cumulative edit in order", () => {
    const original =
      "The system deploys a distributed Redis cache with write-through invalidation.";

    expect(
      apertureVersionSnapshots(original, [
        {
          citedText: "a distributed Redis cache with write-through invalidation",
          start: 19,
          replacement: "a Redis cache",
        },
        { citedText: "Redis", start: 21, replacement: "SQLite" },
      ]),
    ).toEqual([
      original,
      "The system deploys a Redis cache.",
      "The system deploys a SQLite cache.",
    ]);
  });
});

describe("a note as a passage of its own", () => {
  it("folds an edit on a finished note and shows the note's new version on the turn it is attached to", () => {
    const note = "Redis keeps hot keys in memory.";
    const turns: ApertureTurn[] = [
      { id: "user-0", role: "user", text: "How does caching work?" },
      { id: TARGET, role: "assistant", text: "The system deploys a distributed Redis cache." },
      { id: "user-1", role: "user", text: prompt("zoomIn", "distributed Redis cache", "attach") },
      { id: "note-r", role: "assistant", text: note },
      { id: "user-2", role: "user", text: encode("condense", "Condense", { messageId: "note-r", text: "hot keys in memory", start: 12, end: 30 }) },
      { id: "assistant-3", role: "assistant", text: "the hottest keys" },
    ];
    const projection = projectApertureTurns(turns, new Set(), extractCitationText);
    const attached = projection.effectsByMessageId.get(TARGET)?.[0];
    expect(attached?.replyText).toBe("Redis keeps the hottest keys.");
    expect(projection.effectsByMessageId.get("note-r")?.[0]?.citedText).toBe("hot keys in memory");
    expect([...projection.hiddenTurnIds]).toEqual(["user-1", "note-r", "user-2", "assistant-3"]);
    // Undoing the note's edit brings the note back as it was written.
    const undone = projectApertureTurns(turns, new Set(["user-2"]), extractCitationText);
    expect(undone.effectsByMessageId.get(TARGET)?.[0]?.replyText).toBe(note);
  });
});

describe("expandSelectionScope", () => {
  const MARKDOWN = [
    "Intro paragraph.",
    "",
    "## Caching",
    "",
    "Reads hit Redis first.",
    "",
    "```md",
    "# not a heading",
    "```",
    "",
    "### Eviction",
    "",
    "LRU drops cold keys.",
    "",
    "## Storage",
    "",
    "Postgres keeps the rest.",
  ].join("\n");
  const SECTION = MARKDOWN.slice(
    MARKDOWN.indexOf("## Caching"),
    MARKDOWN.indexOf("\n\n## Storage"),
  );

  it("expands a selected heading to its whole section, stopping at the next peer heading", () => {
    expect(
      expandSelectionScope(MARKDOWN, { text: "Caching", start: 17, end: 24 }, "selection"),
    ).toEqual({
      scope: "section",
      text: SECTION,
      start: MARKDOWN.indexOf("## Caching"),
      end: MARKDOWN.indexOf("\n\n## Storage"),
    });
  });

  it("never treats a heading-like line inside a code fence as a section break", () => {
    expect(SECTION).toContain("# not a heading");
    expect(SECTION).toContain("LRU drops cold keys.");
  });

  it("expands a body phrase to its enclosing section when the action asks for section scope", () => {
    const expanded = expandSelectionScope(
      MARKDOWN,
      { text: "LRU drops", start: 80, end: 89 },
      "section",
    );

    expect(expanded.scope).toBe("section");
    expect(expanded.text).toBe("### Eviction\n\nLRU drops cold keys.");
  });

  it("keeps a body phrase as a phrase and re-anchors its offsets to the markdown", () => {
    const at = MARKDOWN.indexOf("Redis first");
    expect(
      expandSelectionScope(MARKDOWN, { text: "Redis first", start: 30, end: 41 }, "selection"),
    ).toEqual({ scope: "phrase", text: "Redis first", start: at, end: at + "Redis first".length });
  });

  it("takes the whole section when a selection starts on a heading and runs on into its body", () => {
    const text = "Caching\n\nReads hit";
    const scoped = expandSelectionScope(MARKDOWN, { text: "Caching\n\nReads hit", start: 0, end: text.length }, "selection");
    expect(scoped).toMatchObject({ scope: "section", text: SECTION });
  });

  const TOPICS = [
    "Plan:",
    "",
    "- **Caching**: put Redis in front.",
    "  - warm the hot keys",
    "  - evict with LRU",
    "- **Storage**: keep Postgres.",
    "",
    "**Rollout**",
    "",
    "Ship to one region.",
    "",
    "- then the rest",
    "",
    "**Risks**",
    "",
    "Cold starts.",
    "",
    "**Why now.** Traffic doubled. The **cache** is cold.",
  ].join("\n");
  const scopeOf = (text: string) => {
    const at = TOPICS.indexOf(text);
    return expandSelectionScope(TOPICS, { text, start: at, end: at + text.length }, "selection");
  };

  it("takes a list item with its sub-items when the selection starts on the item's bold lead", () => {
    expect(scopeOf("Caching")).toMatchObject({
      scope: "section",
      text: "- **Caching**: put Redis in front.\n  - warm the hot keys\n  - evict with LRU",
    });
  });

  it("takes a bold line standing alone as a heading: it and what follows up to the next bold line like it", () => {
    expect(scopeOf("Rollout")).toMatchObject({ scope: "section", text: "**Rollout**\n\nShip to one region.\n\n- then the rest" });
  });

  it("takes the paragraph a bold lead-in opens, and leaves bold text inside a sentence a phrase", () => {
    expect(scopeOf("Why now.")).toMatchObject({ scope: "section", text: "**Why now.** Traffic doubled. The **cache** is cold." });
    expect(scopeOf("cache")).toMatchObject({ scope: "phrase", text: "cache" });
  });

  it("uses the quoted context to pick the right repeat of a phrase", () => {
    const doc = "Use the cache. It is warm.\n\nLater the cache is cold, so rebuild the cache.";
    const second = doc.indexOf("cache is cold");
    const scoped = expandSelectionScope(
      doc,
      { text: "cache", start: 0, end: 5, context: "Later the cache is cold" },
      "selection",
    );
    expect(scoped.start).toBe(second);
  });
});
