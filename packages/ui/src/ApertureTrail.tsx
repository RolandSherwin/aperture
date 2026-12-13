import {
  APERTURE_SKIN_IDS,
  APERTURE_RING_CONFIG_KEY,
  APERTURE_RING_CONFIG_V1_KEY,
  type ApertureNoRingWhy,
  type ApertureStorage,
  type ApertureTrailSpot,
  apertureCrashMessage,
  apertureJsonShape,
  apertureNoRingWhy,
  loadApertureRingConfig,
  apertureTrailSpot,
  apertureTrailText,
  endsApertureSelection,
} from "@aperture/core";
import { Component, createContext, type ReactNode, use, useEffect, useState, useSyncExternalStore } from "react";

import { APERTURE_HOST_ATTR } from "./domHost";
import { useGT } from "./i18n";
import { apertureTrail } from "./pageTrail";

export { apertureTrail };

/** The build a page runs, as its host's bundle names it; `dev` when nothing stamped it. */
export const ApertureBuildContext = createContext("dev");
export const useApertureBuild = () => use(ApertureBuildContext);

/** Absent means on: the line that says why no ring opened. */
export const APERTURE_WHY_LINE_KEY = "aperture:why-line:v1";
/** How long after a finished selection the ring is expected; the auto trigger waits 320 ms of it. */
export const APERTURE_WHY_WINDOW_MS = 900;

const readSafely = (storage: ApertureStorage, key: string) => {
  try {
    return storage.get(key);
  } catch {
    return null;
  }
};

export function useApertureWhyLineSetting(storage: ApertureStorage) {
  const on = useSyncExternalStore(storage.subscribe, () => readSafely(storage, APERTURE_WHY_LINE_KEY) !== "off");
  return { on, set: (next: boolean) => storage.set(APERTURE_WHY_LINE_KEY, next ? "on" : "off") };
}

/** Puts text on the clipboard; a window that refuses the clipboard API still copies through a selection. */
export async function copyApertureText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
    }
  }
}

/** The settings the overlay runs, through the overlay's own loader, and how the saved ones fared. */
function settingsOf(storage: ApertureStorage) {
  const raw = readSafely(storage, APERTURE_RING_CONFIG_KEY);
  const { config, source } = loadApertureRingConfig(raw, readSafely(storage, APERTURE_RING_CONFIG_V1_KEY));
  const shape = apertureJsonShape(raw);
  const note = {
    saved: "",
    migrated: " (from settings an older build saved, migrated)",
    default: " (nothing saved, defaults)",
    rejected: " (saved settings rejected, defaults in use)",
  }[source];
  return {
    trigger: `${config.shortcuts.trigger}${note}`,
    settings: source === "rejected" ? `rejected by this build, defaults in use; saved shape: ${shape}` : shape,
  };
}

/** Copies the trail: the facts that name the build and setup first, then the last 50 events. */
export const copyApertureTrail = (build: string, storage: ApertureStorage) =>
  copyApertureText(
    apertureTrailText(
      apertureTrail.snapshot(),
      {
        build,
        ...settingsOf(storage),
        whyLine: readSafely(storage, APERTURE_WHY_LINE_KEY) !== "off",
      },
      Date.now(),
    ),
  );

function useWhyText() {
  const gt = useGT();
  return (why: ApertureNoRingWhy): string => {
    switch (why.kind) {
      case "ringOff":
        return gt`The ring is off here: this view can't send messages.`;
      case "notMarked":
        return gt`Aperture can't edit this part of the thread: it isn't marked as an agent reply.`;
      case "notLoaded":
        return gt`This reply isn't loaded into Aperture yet, so no ring opens on it.`;
      case "hidden":
        return {
          zeroSize: gt`The ring opened but could not be seen: it had no size.`,
          offscreen: gt`The ring opened but could not be seen: it was off screen.`,
          transparent: gt`The ring opened but could not be seen: it was fully transparent.`,
          invisible: gt`The ring opened but could not be seen: it was set invisible.`,
          covered: gt({ context: "{by} names the page element on top of the ring" })`The ring opened but something on the page covers it (${{ by: why.by ?? "unknown" }}).`,
        }[why.cause];
      case "closedSoon":
        return {
          blur: gt`The ring opened but closed at once because the window lost focus.`,
          scrollOut: gt`The ring opened but closed at once because the selection scrolled out of view.`,
          clickAway: gt`The ring opened but closed at once on a click elsewhere.`,
          escape: gt`The ring opened and was put away.`,
          gone: gt`The ring opened but closed at once: the page lost the selection when it read it again.`,
        }[why.cause];
      case "dropped":
        return why.cause === "short"
          ? gt`Too short to edit. Select a few more letters.`
          : why.cause === "controls"
            ? gt`Buttons and labels in a reply can't be edited. Select the reply's own text.`
            : gt`Only the agent's replies can be edited.`;
      case "closed":
        return {
          blur: gt`The ring closed because the window lost focus.`,
          scrollOut: gt`The ring closed because the selection scrolled out of view.`,
          clickAway: gt`The ring closed on a click elsewhere.`,
          escape: gt`The ring was put away.`,
          gone: gt`The selection was lost before the ring could open.`,
        }[why.cause];
      case "waiting":
        return gt({ context: "{count} is how many times the page moved under the selection" })`The ring kept waiting: the page moved under the selection ${{ count: why.restarts }} times.`;
      case "crash":
        if (why.reader) return gt({ context: "{message} is the error's name and first line" })`Aperture couldn't read that selection: ${{ message: why.message }}`;
        return why.stopped
          ? gt({ context: "{message} is the error's name and first line" })`Aperture hit a problem three times in a row and stopped trying until the window reloads: ${{ message: why.message }}`
          : gt({ context: "{message} is the error's name and first line" })`Aperture hit a problem and will start again on your next click: ${{ message: why.message }}`;
      case "unknown":
        return gt`The ring didn't open, and Aperture couldn't tell why.`;
    }
  };
}

/**
 * One quiet line near the selection when it got no ring, saying why in plain words, with a way to copy
 * what happened. It reads only the trail, so it still speaks when the rest of the overlay has crashed.
 */
export function ApertureWhyLine({ storage }: { storage: ApertureStorage }) {
  const gt = useGT();
  const build = useApertureBuild();
  const whyText = useWhyText();
  const { on } = useApertureWhyLineSetting(storage);
  const [line, setLine] = useState<{ readonly text: string; readonly spot: ApertureTrailSpot | null } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let check: ReturnType<typeof setTimeout> | undefined;
    // Set once this overlay has stopped after repeated crashes.
    let stoppedWhy: ApertureNoRingWhy | null = null;
    const noteStop = (why: ApertureNoRingWhy | undefined) => {
      if (why?.kind === "crash" && why.stopped) stoppedWhy = why;
    };
    const say = (given?: ApertureNoRingWhy) => {
      const events = apertureTrail.events();
      const why = given ?? apertureNoRingWhy(events);
      if (!why) return;
      const text = whyText(why);
      apertureTrail.record({ kind: "line", step: "shown", detail: text });
      setCopied(false);
      setLine({ text, spot: apertureTrailSpot(events) });
    };
    const stop = apertureTrail.subscribe((event) => {
      if (event.kind === "line") return;
      if (endsApertureSelection(event) && event.times === 1) {
        setLine(null);
        clearTimeout(check);
        check = setTimeout(say, APERTURE_WHY_WINDOW_MS);
      }
      // A crash says so at once, selection or not: nothing else of the overlay is left to show for it.
      if (event.kind === "crash") {
        noteStop(event.why);
        clearTimeout(check);
        say(event.why ?? { kind: "crash", message: event.detail });
      }
      // A ring that opened unseen, or was put away at once, says so as soon as that is known.
      if (event.kind === "ring" && (event.step === "hidden" || event.step === "closed")) {
        const why = apertureNoRingWhy(apertureTrail.events());
        if (why?.kind === "hidden" || why?.kind === "closedSoon") {
          clearTimeout(check);
          say(why);
        }
      }
    });
    // A crash during the overlay's first render came before this line was listening: say it now.
    const events = apertureTrail.events();
    const booted = events.findLastIndex((event) => event.kind === "boot" && event.step === "booted");
    const early = events.slice(booted + 1).findLast((event) => event.kind === "crash");
    if (booted !== -1 && early) {
      noteStop(early.why);
      say(early.why ?? { kind: "crash", message: early.detail });
    }
    // Once the overlay has stopped after repeated crashes, every later selection gets the stopped line.
    const release = (event: PointerEvent) => {
      const stopped = stoppedWhy;
      if (!stopped) return;
      setCopied(false);
      setLine({ text: whyText(stopped), spot: { left: Math.round(event.clientX), top: Math.round(event.clientY) + 8 } });
    };
    document.addEventListener("pointerup", release, true);
    // A press anywhere but on Aperture's own controls puts the line away.
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest(`[${APERTURE_HOST_ATTR}]`))) setLine(null);
    };
    document.addEventListener("pointerdown", press, true);
    return () => {
      stop();
      clearTimeout(check);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("pointerup", release, true);
    };
  }, []);

  if (!line || !on) return null;
  const skin = lookOf(storage);
  const spot = line.spot ?? { left: 16, top: window.innerHeight - 64 };
  return (
    <div className="aperture-root" data-aperture-look={skin}>
      <div
        role="status"
        data-aperture-why=""
        className="aperture-glass pointer-events-auto fixed z-50 flex max-w-sm items-center gap-2 rounded-full border border-(--aperture-edge) bg-(--aperture-surface) py-1 ps-2.5 pe-1 text-(--aperture-ink-muted) text-xs shadow-aperture-chip"
        style={{
          left: Math.max(12, Math.min(spot.left, window.innerWidth - 12 - 384)),
          top: Math.max(12, Math.min(spot.top + 4, window.innerHeight - 40)),
        }}
      >
        <span data-aperture-why-text="">{line.text}</span>
        <button
          type="button"
          data-aperture-copy-trail=""
          className="cursor-pointer rounded-full border-0 bg-transparent px-2 py-0.5 text-(--aperture-accent) text-xs hover:bg-(--aperture-active)"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void copyApertureTrail(build, storage).then(setCopied)}
        >
          {copied ? gt`Copied` : gt`Copy details`}
        </button>
      </div>
    </div>
  );
}

/** The Skin id for the line's look, read without trusting the stored config to parse. */
function lookOf(storage: ApertureStorage): string {
  try {
    const skin: unknown = JSON.parse(readSafely(storage, APERTURE_RING_CONFIG_KEY) ?? "{}")?.skin;
    return typeof skin === "string" && (APERTURE_SKIN_IDS as ReadonlyArray<string>).includes(skin) ? skin : "default";
  } catch {
    return "default";
  }
}

/** A crash that comes back this many times in a row, with no ring shown between, is not retried. */
const CRASHES_BEFORE_STOPPING = 3;

/**
 * Catches a crash anywhere in the overlay: the trail records its error's name and first line (the line
 * shows it) and the overlay starts again on the reader's next press, not on keys, which would crash it
 * again on every keystroke in the host's composer. Three crashes in a row and it stops trying.
 */
export class ApertureErrorBoundary extends Component<{ children: ReactNode }, { readonly crashed: boolean }> {
  override state = { crashed: false };
  private release: (() => void) | null = null;
  private crashes = 0;
  private stopWatching: (() => void) | null = null;

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override componentDidMount() {
    // A ring or handle shown means the overlay works again: the next crash starts a new count.
    this.stopWatching = apertureTrail.subscribe((event) => {
      if (event.kind === "ring" && (event.step === "open" || event.step === "handle")) this.crashes = 0;
    });
  }

  override componentDidCatch(error: unknown) {
    const message = apertureCrashMessage(error);
    this.crashes += 1;
    const stopped = this.crashes >= CRASHES_BEFORE_STOPPING;
    apertureTrail.record({
      kind: "crash",
      step: "render",
      detail: `${message}${stopped ? " (stopped retrying)" : ""}`,
      why: { kind: "crash", message, ...(stopped ? { stopped } : {}) },
    });
    this.stopListening();
    if (stopped) return;
    const recover = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`[${APERTURE_HOST_ATTR}]`)) return;
      this.stopListening();
      apertureTrail.record({ kind: "boot", step: "recovered", detail: `overlay started again after crash ${this.crashes}` });
      this.setState({ crashed: false });
    };
    document.addEventListener("pointerdown", recover, true);
    this.release = () => document.removeEventListener("pointerdown", recover, true);
  }

  override componentWillUnmount() {
    this.stopListening();
    this.stopWatching?.();
  }

  private stopListening() {
    this.release?.();
    this.release = null;
  }

  override render() {
    return this.state.crashed ? null : this.props.children;
  }
}
