import { describe, expect, it, vi } from "vitest";

import { renderAperturePrompt } from "./defaultPetals.ts";
import { createCachedRedirectPredictor, predictRedirectSuggestions } from "./redirectPredictor.ts";
import type { RedirectSuggestion } from "./types.ts";

const labels = (suggestions: ReadonlyArray<RedirectSuggestion>) =>
  suggestions.map((suggestion) => suggestion.label);

describe("predictRedirectSuggestions", () => {
  it("offers caching alternatives for a cache span", () => {
    expect(
      labels(
        predictRedirectSuggestions({
          selection: "distributed Redis cache with write-through invalidation",
          context: "To resolve bottlenecking at the database layer, the system deploys a cache.",
        }),
      ),
    ).toEqual(["Use local SQLite", "Compare with Valkey", "Skip caching layer"]);
  });

  it("offers database alternatives for a database span", () => {
    expect(
      labels(
        predictRedirectSuggestions({
          selection: "store sessions in a Postgres table with a covering index",
          context: "",
        }),
      ),
    ).toEqual(["Compare with SQLite", "Simplify the schema", "Use an append-only log"]);
  });

  it("offers architecture alternatives for a service design", () => {
    expect(
      labels(
        predictRedirectSuggestions({
          selection: "split checkout into microservices that talk over a Kafka queue",
          context: "",
        }),
      ),
    ).toEqual(["Start as a monolith", "Make it synchronous", "Contract first"]);
  });

  it("offers plan alternatives for a numbered plan", () => {
    expect(
      labels(
        predictRedirectSuggestions({
          selection: "1. Write the parser\n2. Wire the command\n3. Ship it",
          context: "",
        }),
      ),
    ).toEqual(["Fewer steps", "Riskiest step first", "Smallest shippable slice"]);
  });

  it("reads the surrounding paragraph when the span itself has no signal", () => {
    expect(
      labels(
        predictRedirectSuggestions({
          selection: "this approach",
          context: "We deploy this approach to cut p99 latency in half.",
        }),
      ),
    ).toEqual(["Optimize for cost", "Measure first", "Accept slower, simpler"]);
  });

  it("falls back to general redirects for plain prose", () => {
    expect(
      labels(predictRedirectSuggestions({ selection: "a quiet morning", context: "" })),
    ).toEqual(["Simpler approach", "Opposite take", "Explain for a newcomer"]);
  });
});

describe("createCachedRedirectPredictor", () => {
  const suggestion = { label: "Use Valkey", direction: "use Valkey" };

  it("asks the adapter once per span", async () => {
    const predict = vi.fn(async () => [suggestion]);
    const cached = createCachedRedirectPredictor({ predict });
    const span = { selection: "Redis cache", context: "paragraph" };

    await expect(cached.predict(span)).resolves.toEqual([suggestion]);
    await expect(cached.predict({ ...span })).resolves.toEqual([suggestion]);
    await cached.predict({ selection: "Redis cache", context: "another paragraph" });

    expect(predict).toHaveBeenCalledTimes(2);
  });

  it("evicts the least recently used span past capacity", async () => {
    const predict = vi.fn(async () => [suggestion]);
    const cached = createCachedRedirectPredictor({ predict }, 2);
    const a = { selection: "a", context: "" };
    const b = { selection: "b", context: "" };
    const c = { selection: "c", context: "" };

    await cached.predict(a);
    await cached.predict(b);
    await cached.predict(a);
    await cached.predict(c);
    await cached.predict(a);
    expect(predict).toHaveBeenCalledTimes(3);
    await cached.predict(b);
    expect(predict).toHaveBeenCalledTimes(4);
  });

  it("forgets a failed prediction so the next open retries", async () => {
    const predict = vi
      .fn<() => Promise<ReadonlyArray<RedirectSuggestion>>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([suggestion]);
    const cached = createCachedRedirectPredictor({ predict });
    const span = { selection: "Redis cache", context: "" };

    await expect(cached.predict(span)).rejects.toThrow("offline");
    await expect(cached.predict(span)).resolves.toEqual([suggestion]);
  });
});

describe("renderAperturePrompt", () => {
  it("fills the selection and direction placeholders", () => {
    expect(
      renderAperturePrompt("Rework {{selection}} to {{direction}}.", {
        selection: "the cache",
        direction: "use SQLite",
      }),
    ).toBe("Rework the cache to use SQLite.");
  });

  it("appends a direction the template has no placeholder for", () => {
    expect(
      renderAperturePrompt("Rethink {{selection}}.", {
        selection: "the cache",
        direction: "go local",
      }),
    ).toBe("Rethink the cache.\n\nDirection: go local");
  });
});
