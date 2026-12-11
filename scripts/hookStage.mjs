// The hook stage of scripts/capture.mjs: frames, scales and points at the real replay page, never
// restyles it. A camera window follows the passage in play, a drawn pointer selects and clicks
// along eased paths, and the landing test ends the clip once the change has held for a second.
// Every frame is a pure function of the page state and the frame time.

/** The page is laid out at VIEW_WIDTH CSS px and filmed through a VIEW_WIDTH x VIEW_HEIGHT window. */
export const VIEW_WIDTH = 800;
export const VIEW_HEIGHT = 450;
/** 1920 / 800: 16 px body text films 38.4 px tall in the 1080p output. */
export const SCALE = 2.4;
const OUTPUT = { width: 1920, height: 1080 };

const CAMERA_OMEGA = 11; // rad/s; a critically damped spring at 11 settles a short move in about 0.7 s
// Text filmed at 2.4x shifting one CSS px a frame differs by about 12 luma levels; verify-motion's
// frame-jump gate is 18. The caps keep the camera under it and ease its start.
const CAMERA_MAX_SPEED = 60; // CSS px/s
const CAMERA_MAX_ACCEL = 240; // CSS px/s^2
const TOP_ROOM_PX = 60; // context kept above the passage in play
const MIN_TOP_ROOM_PX = 24; // the least of it kept when the focus is tall
const BOTTOM_ROOM_PX = 16;
const RING_ROOM_PX = 16; // the viewport reaches this far below the Ring, which is fixed and adds no height
const DRAG_MS = 350;
const CLICK_LEAD_MS = 80;
const PRESS_AFTER_MS = 120;
const MAX_TRAVEL_MS = 650;
const MIN_TRAVEL_MS = 200;
const PRESS_SCALE = 0.9;
const PRESS_RAMP_MS = 60;
const ENTRY_OFFSET = { x: 220, y: 90 }; // where the pointer enters from, relative to the first quote
const REST_OFFSET = { x: 40, y: 40 };
const REST_MS = 400;
const HOLD_FRAMES = 60;

const POINTER_HEIGHT_PX = 22;
const POINTER_VIEWBOX = { width: 13, height: 21, hotX: 1, hotY: 1 };
const POINTER_PATH = "M1 1 L1 17 L5 13.5 L8 20 L10.5 19 L7.5 12.5 L12.5 12.5 Z";
const POINTER_FILL = "#ffffff";
const POINTER_OUTLINE = "#111111";
const POINTER_OUTLINE_WIDTH = 1;
const POINTER_Z = 2147483647;

export const easeInOutCubic = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
export const easeOutCubic = (u) => 1 - (1 - u) ** 3;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const lerp = (from, to, k) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
const union = (rects) => {
  const shown = rects.filter(Boolean);
  if (!shown.length) return null;
  return { top: Math.min(...shown.map((r) => r.top)), bottom: Math.max(...shown.map((r) => r.bottom)) };
};

/** One step of `dt` seconds of a critically damped spring toward `target`, its speed and acceleration capped. */
export function springStep({ y, v }, target, dt) {
  const accel = clamp(CAMERA_OMEGA ** 2 * (target - y) - 2 * CAMERA_OMEGA * v, -CAMERA_MAX_ACCEL, CAMERA_MAX_ACCEL);
  const speed = clamp(v + accel * dt, -CAMERA_MAX_SPEED, CAMERA_MAX_SPEED);
  return { y: y + speed * dt, v: speed };
}

/** The window top that keeps TOP_ROOM_PX above the focus, moved down to fit its bottom while MIN_TOP_ROOM_PX stays. */
export function framedTop(focus) {
  const fitBottom = focus.bottom + BOTTOM_ROOM_PX - VIEW_HEIGHT;
  return Math.min(Math.max(focus.top - TOP_ROOM_PX, fitBottom), focus.top - MIN_TOP_ROOM_PX);
}

/** The pointer's moves, in script order, as times and targets the page resolves each frame. */
export function pointerPlan(script) {
  const moves = [];
  const selects = script.filter((step) => step.kind === "select");
  let free = 0; // when the pointer is next free to move
  let quote = 0;
  for (const step of script) {
    if (step.kind === "select") {
      const dragFrom = step.atMs - DRAG_MS;
      if (quote === 0) moves.push({ startMs: 0, endMs: dragFrom, to: { quoteStart: 0 }, ease: easeOutCubic });
      else moves.push({ startMs: Math.max(free, dragFrom - MAX_TRAVEL_MS), endMs: dragFrom, to: { quoteStart: quote }, ease: easeInOutCubic });
      moves.push({ startMs: dragFrom, endMs: step.atMs, to: { quoteEnd: quote }, ease: easeInOutCubic, pressed: true });
      free = step.atMs;
      quote = Math.min(quote + 1, selects.length - 1);
    } else if (step.kind === "click") {
      const arrive = step.atMs - CLICK_LEAD_MS;
      moves.push({ startMs: Math.max(free, arrive - MAX_TRAVEL_MS), endMs: arrive, to: { control: step.target }, ease: easeInOutCubic, waitFor: step, pressAt: step.atMs });
      free = step.atMs + PRESS_AFTER_MS;
    }
  }
  if (!selects.length) throw new Error("the trace's script has no select step for the pointer to start at");
  moves.push({ startMs: free, endMs: free + REST_MS, to: { rest: true }, ease: easeInOutCubic });
  return moves;
}

function pressScale(move, t) {
  if (move.pressed) {
    const into = Math.min(t - move.startMs, move.endMs - t);
    return into < 0 ? 1 : 1 - (1 - PRESS_SCALE) * clamp(into / PRESS_RAMP_MS, 0, 1);
  }
  if (move.pressAt === undefined) return 1;
  const u = (t - (move.pressAt - CLICK_LEAD_MS)) / (CLICK_LEAD_MS + PRESS_AFTER_MS);
  return u <= 0 || u >= 1 ? 1 : 1 - (1 - PRESS_SCALE) * Math.sin(Math.PI * u);
}

/**
 * Measured in the page each frame: one quote's range (its start, end and box), the next click's
 * control, the Ring, the Queue tray, a turn's edited rendering, and the document height. Copies
 * scriptedPlay's quote walk. Self-contained, since Playwright runs it in the page.
 */
function measurePage({ quote, control, turnId }) {
  const box = (r) => (r && r.width + r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null);
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  const find = (selector) => roots.map((root) => root.querySelector(selector)).find(Boolean) ?? null;
  const deepBox = (el) => {
    if (!el) return null;
    const boxes = [el, ...el.querySelectorAll("*")].map((e) => box(e.getBoundingClientRect())).filter(Boolean);
    if (!boxes.length) return null;
    return { left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)), right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
  };
  let quoted = null;
  const original = quote && document.querySelector(`[data-aperture-turn="${CSS.escape(quote.turnId)}"] [data-aperture-original]`);
  if (original && original.offsetParent !== null) {
    const walker = document.createTreeWalker(original, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
    const from = nodes.map((node) => node.data).join("").indexOf(quote.quote);
    if (from !== -1) {
      const to = from + quote.quote.length;
      const range = document.createRange();
      let offset = 0;
      for (const node of nodes) {
        const end = offset + node.data.length;
        if (from >= offset && from < end) range.setStart(node, from - offset);
        if (to > offset && to <= end) range.setEnd(node, to - offset);
        offset = end;
      }
      const lines = [...range.getClientRects()].filter((r) => r.width > 0);
      const first = lines[0];
      const last = lines.at(-1);
      if (first) quoted = { ...box(range.getBoundingClientRect()), start: { x: first.left, y: (first.top + first.bottom) / 2 }, end: { x: last.right, y: (last.top + last.bottom) / 2 } };
    }
  }
  const selector = !control ? null : control.startsWith("petal:") ? `[data-aperture-petal="${CSS.escape(control.slice(6))}"]` : '[role="region"] > button:last-child';
  const hosts = [...document.querySelectorAll("[data-aperture-host]")].map((host) => host.shadowRoot).filter(Boolean);
  const inHost = (sel) => hosts.map((root) => root.querySelector(sel)).find(Boolean) ?? null;
  const controlBox = selector ? box(inHost(selector)?.getBoundingClientRect()) : null;
  const message = turnId ? (find(`[data-aperture-message="${CSS.escape(turnId)}"]`) ?? document.querySelector(`[data-aperture-turn="${CSS.escape(turnId)}"]`)) : null;
  return {
    quote: quoted,
    control: controlBox && { x: (controlBox.left + controlBox.right) / 2, y: (controlBox.top + controlBox.bottom) / 2 },
    ring: deepBox(inHost("[data-aperture-ring-anchor]")),
    tray: deepBox(inHost('[role="region"]')),
    message: box(message?.getBoundingClientRect()),
    scrollHeight: document.documentElement.scrollHeight,
  };
}

/** Draws (once) and moves the stage's pointer: its hot spot at (x, y), pressed to `scale`. */
function placePointer({ x, y, scale, svg, hotX, hotY, z }) {
  let pointer = document.getElementById("hook-stage-pointer");
  if (!pointer) {
    pointer = document.createElement("div");
    pointer.id = "hook-stage-pointer";
    pointer.innerHTML = svg;
    pointer.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;z-index:${z};line-height:0;transform-origin:${hotX}px ${hotY}px;`;
    document.documentElement.append(pointer);
  }
  pointer.style.transform = `translate(${x - hotX}px, ${y - hotY}px) scale(${scale})`;
}

const pointerArt = () => {
  const k = POINTER_HEIGHT_PX / POINTER_VIEWBOX.height;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${POINTER_VIEWBOX.width * k}" height="${POINTER_HEIGHT_PX}" viewBox="0 0 ${POINTER_VIEWBOX.width} ${POINTER_VIEWBOX.height}"><path d="${POINTER_PATH}" fill="${POINTER_FILL}" stroke="${POINTER_OUTLINE}" stroke-width="${POINTER_OUTLINE_WIDTH}" stroke-linejoin="round"/></svg>`;
  return { svg, hotX: POINTER_VIEWBOX.hotX * k, hotY: POINTER_VIEWBOX.hotY * k, z: POINTER_Z };
};

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/**
 * The stage for one trace on an open replay page laid out at VIEW_WIDTH. `frame(t)` measures the
 * page at clock time t (ms), grows the viewport so the page never scrolls, moves the pointer and
 * the camera, and returns the 1920x1080 PNG. `landed(png, t)` is true once the change has landed
 * and the last HOLD_FRAMES frames are byte-identical.
 */
export function createHookStage(page, trace, settle) {
  const { script, exchanges } = trace;
  const selects = script.filter((step) => step.kind === "select");
  const clicks = script.filter((step) => step.kind === "click");
  const finalClick = clicks.at(-1);
  const sendAt = Math.max(...clicks.filter((step) => !step.shift).map((step) => step.atMs));
  const landAt = sendAt + Math.max(...exchanges.map((exchange) => exchange.reply.at(-1).afterMs));
  if (!finalClick || !Number.isFinite(landAt)) throw new Error("the trace's script never sends a prompt, so nothing lands");
  const moves = pointerPlan(script);
  const art = pointerArt();
  const known = new Map(); // the last place each quote or control was seen
  const seenAt = new Map();
  let viewHeight = 0;
  let camera = null;
  let pointer = null;
  let active = -1;
  let from = null;
  let effectiveStart = 0;
  let lastQuote = null;
  let held = 0;
  let previous = null;

  const resolve = (to, measured) => {
    if (to.rest) return { x: from.x + REST_OFFSET.x, y: from.y + REST_OFFSET.y };
    const key = JSON.stringify(to);
    const live = to.control ? measured.control : measured.quote && (to.quoteStart !== undefined ? measured.quote.start : measured.quote.end);
    if (live) known.set(key, live);
    return known.get(key);
  };

  async function measure(t) {
    const clicksDone = clicks.filter((step) => step.atMs <= t).length;
    const select = selects[Math.min(clicksDone, selects.length - 1)];
    const next = clicks.find((step) => step.atMs >= t);
    const arg = { quote: clicksDone < clicks.length ? select : null, control: next?.target ?? null, turnId: finalClick && selects.at(-1).turnId };
    let measured = await page.evaluate(measurePage, arg);
    const needed = Math.ceil(Math.max(measured.scrollHeight, measured.ring ? measured.ring.bottom + RING_ROOM_PX : 0));
    if (needed > viewHeight) {
      viewHeight = needed;
      await page.setViewportSize({ width: VIEW_WIDTH, height: viewHeight });
      await settle();
      measured = await page.evaluate(measurePage, arg);
    }
    return { measured, clicksDone, next };
  }

  function focusRect({ measured, clicksDone }) {
    if (clicksDone < clicks.length) {
      if (measured.quote) lastQuote = measured.quote;
      return union([measured.quote ?? lastQuote, measured.ring, measured.tray]);
    }
    const turn = measured.message;
    if (!turn) return lastQuote;
    const top = Math.max(turn.top, lastQuote?.top ?? turn.top);
    return { top, bottom: Math.min(turn.bottom, top + VIEW_HEIGHT) };
  }

  function pointerAt(t, { measured, next }) {
    if (next?.atMs !== undefined && measured.control && !seenAt.has(next)) seenAt.set(next, t);
    for (const step of clicks) {
      if (step.atMs <= t && !seenAt.has(step)) throw new Error(`click at ${step.atMs} ms: the control "${step.target}" never showed before its step`);
    }
    if (!pointer) {
      const start = resolve(moves[0].to, measured);
      if (!start) throw new Error(`select at ${selects[0].atMs} ms: the quote is not on the page at frame 0`);
      pointer = { x: start.x + ENTRY_OFFSET.x, y: (measured.quote?.bottom ?? start.y) + ENTRY_OFFSET.y };
    }
    while (active + 1 < moves.length) {
      const move = moves[active + 1];
      if (t < move.startMs || (move.waitFor && !seenAt.has(move.waitFor))) break;
      active++;
      from = { ...pointer };
      effectiveStart = Math.max(move.startMs, move.waitFor ? seenAt.get(move.waitFor) : 0);
    }
    if (active < 0) return { ...pointer, scale: 1 };
    const move = moves[active];
    const to = resolve(move.to, measured) ?? from;
    const end = Math.max(move.endMs, effectiveStart + (move.waitFor ? MIN_TRAVEL_MS : 0));
    const u = end > effectiveStart ? clamp((t - effectiveStart) / (end - effectiveStart), 0, 1) : 1;
    pointer = lerp(from, to, move.ease(u));
    return { ...pointer, scale: pressScale(move, t) };
  }

  function cameraY(focus) {
    const quantum = 1 / SCALE;
    const target = clamp(focus ? framedTop(focus) : 0, 0, viewHeight - VIEW_HEIGHT);
    camera = camera ? springStep(camera, target, 1 / 60) : { y: target, v: 0 };
    if (Math.abs(camera.y - target) < quantum / 2 && Math.abs(camera.v) < quantum) camera = { y: target, v: 0 };
    return clamp(Math.round(camera.y / quantum) * quantum, 0, viewHeight - VIEW_HEIGHT);
  }

  async function frame(t) {
    if (!viewHeight) {
      viewHeight = Math.max(VIEW_HEIGHT, await page.evaluate(() => document.documentElement.scrollHeight));
      await page.setViewportSize({ width: VIEW_WIDTH, height: viewHeight });
      await settle();
    }
    const state = await measure(t);
    const at = pointerAt(t, state);
    await page.evaluate(placePointer, { ...at, ...art });
    const y = cameraY(focusRect(state));
    const png = await page.screenshot({ type: "png", clip: { x: 0, y, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
    const size = pngSize(png);
    if (size.width !== OUTPUT.width || size.height !== OUTPUT.height) {
      throw new Error(`frame at ${t} ms is ${size.width}x${size.height}, not ${OUTPUT.width}x${OUTPUT.height} (camera y ${y})`);
    }
    return png;
  }

  function landed(png, t) {
    held = previous && png.equals(previous) ? held + 1 : 1;
    previous = png;
    return t >= landAt && held >= HOLD_FRAMES;
  }

  return { frame, landed };
}
