import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module shared with the capture script; it carries no types.
import { launchReplay, playToEnd } from "../scripts/replayBrowser.mjs";

interface Replay {
  readonly page: import("playwright-core").Page;
  readonly failures: string[];
  readonly close: () => Promise<void>;
}

/** Plays a trace's script to its end on the controlled clock and hands the page over for checks. */
async function played(trace: string, check: (replay: Replay) => Promise<void>) {
  const replay: Replay = await launchReplay({ trace, play: "scripted", viewport: { width: 1280, height: 800 } });
  try {
    await playToEnd(replay.page);
    await check(replay);
    const state = await replay.page.evaluate(() => ({ ...document.documentElement.dataset }));
    expect(state["replay"]).toBe("done");
    expect(state["replayGap"]).toBeUndefined();
    expect(replay.failures).toEqual([]);
  } finally {
    await replay.close();
  }
}

const visible = (replay: Replay, scope: string, text: string) =>
  replay.page.locator(scope).getByText(text).filter({ visible: true }).count();

const overlay = '[data-aperture-turn="turn-2"] [data-aperture-slot]';
const turn = '[data-aperture-turn="turn-2"]';

describe("replay page (run `npm run build:replay` first)", () => {
  it("rewrites the selected sentence in place", async () => {
    await played("rewrite", async (replay) => {
      expect(await visible(replay, overlay, "Jitter spreads the misses across the window")).toBe(1);
      expect(await visible(replay, turn, "so popular keys do not all expire in the same second")).toBe(0);
    });
  }, 60_000);

  it("applies three queued edits as one batch", async () => {
    await played("batch", async (replay) => {
      expect(await visible(replay, overlay, "Staff pay with real cards")).toBe(1);
      expect(await visible(replay, overlay, "fix the stop thresholds before the numbers arrive")).toBe(1);
      expect(await visible(replay, overlay, "Weekend and Monday traffic shows problems a quiet Tuesday hides.")).toBe(1);
      expect(await visible(replay, turn, "Staff accounts exercise the full flow")).toBe(0);
      expect(await replay.page.locator('[role="region"]').count()).toBe(0);
    });
  }, 60_000);

  it("unfolds a passage into an inline Mermaid diagram", async () => {
    await played("diagram", async (replay) => {
      const diagram = replay.page.locator(`${overlay} [data-aperture-mermaid="rendered"] svg`);
      await diagram.waitFor({ state: "visible", timeout: 15_000 });
      expect(await visible(replay, overlay, "Dead-letter queue")).toBeGreaterThan(0);
    });
  }, 60_000);
});
