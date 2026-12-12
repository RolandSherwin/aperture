// The hook stage of scripts/capture.mjs: frames, scales and points at the real replay page, never
// restyles it. The camera (scripts/hookCamera.mjs) frames what the beat in play is about, a drawn
// pointer selects and clicks along eased paths onto the point each click presses, riding the end of
// its drag's highlight until Scripted play sets the real Selection, and the landing test
// ends the clip once the change has held for a second. Every frame is a pure function of the page
// state and the frame time.
import { beatAt } from "./beatSheet.mjs";
import { createCamera, fitWindow, unionBox, VIEW_HEIGHT, VIEW_WIDTH } from "./hookCamera.mjs";

const ROOM_PX = 24; // the room kept around each subject a beat frames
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
const DRAG_HIGHLIGHT = "hook-stage-drag";
// Painted like Chromium's real selection on the replay page, so the hand-off at the select step is seamless.
const DRAG_COLOR = "Highlight";
const DRAG_TEXT = "HighlightText";

export const easeInOutCubic = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
export const easeOutCubic = (u) => 1 - (1 - u) ** 3;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const lerp = (from, to, k) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
const around = (box, room) => box && { left: box.left - room, top: box.top - room, right: box.right + room, bottom: box.bottom + room };
const pointBox = (point) => point && { left: point.x, top: point.y, right: point.x, bottom: point.y };

/**
 * The pointer's moves, in script order, as times and targets the page resolves each frame. Each
 * move serving a select or click records that script step's index as `step`.
 */
export function pointerPlan(script) {
  const moves = [];
  const selects = script.filter((step) => step.kind === "select");
  let free = 0; // when the pointer is next free to move
  let quote = 0;
  for (const [index, step] of script.entries()) {
    if (step.kind === "select") {
      const dragFrom = step.atMs - DRAG_MS;
      if (quote === 0) moves.push({ startMs: 0, endMs: dragFrom, to: { quoteStart: 0 }, ease: easeOutCubic, step: index });
      else moves.push({ startMs: Math.max(free, dragFrom - MAX_TRAVEL_MS), endMs: dragFrom, to: { quoteStart: quote }, ease: easeInOutCubic, step: index });
      moves.push({ startMs: dragFrom, endMs: step.atMs, to: { quoteEnd: quote }, ease: easeInOutCubic, pressed: true, step: index });
      free = step.atMs;
      quote = Math.min(quote + 1, selects.length - 1);
    } else if (step.kind === "click") {
      const arrive = step.atMs - CLICK_LEAD_MS;
      moves.push({ startMs: Math.max(free, arrive - MAX_TRAVEL_MS), endMs: arrive, to: { control: step.target }, ease: easeInOutCubic, waitFor: step, pressAt: step.atMs, step: index });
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
 * Measured in the page each frame: one quote's range (its start, end and box), the press point of
 * each control in `controls` (`{ [target]: point | null }`), the Ring, the Queue tray, a turn's
 * edited rendering (its attached cards if it has any, else the whole turn), the page's `main` box,
 * the document height and `text`, the box of every rendered line of text in the document and its
 * shadow roots (the stage's pointer aside). Uses the replay host's published `__apertureReplay` for the quote range
 * and the press points. Self-contained, since Playwright runs it in the page.
 *
 * A drag in progress (`drag`: its quote and `chars`, the eased fraction of the quote dragged over)
 * is measured as `dragPoint`, the right end of the last line box of the quote up to character
 * n = round(chars * length) (the quote's start until that part shows a character),
 * and painted while `drag.paint` as the `highlight.name` Custom Highlight from the quote's start to
 * that same character; otherwise the highlight is cleared. It never touches the real Selection,
 * whose `selectionchange` would open the Ring mid-drag.
 */
function measurePage({ quote, controls, turnId, drag, highlight }) {
  const box = (r) => (r && r.width + r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null);
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  const find = (selector) => roots.map((root) => root.querySelector(selector)).find(Boolean) ?? null;
  const replay = window.__apertureReplay;
  let quoted = null;
  const original = quote && document.querySelector(`[data-aperture-turn="${CSS.escape(quote.turnId)}"] [data-aperture-original]`);
  if (original && original.offsetParent !== null) {
    let range = null;
    try {
      range = replay.quoteRange(quote.turnId, quote.quote);
    } catch {
      range = null; // the quote is not showing yet: a normal state between frames
    }
    if (range) {
      const lines = [...range.getClientRects()].filter((r) => r.width > 0);
      const first = lines[0];
      const last = lines.at(-1);
      if (first) quoted = { ...box(range.getBoundingClientRect()), start: { x: first.left, y: (first.top + first.bottom) / 2 }, end: { x: last.right, y: (last.top + last.bottom) / 2 } };
    }
  }
  if (!document.getElementById(`${highlight.name}-style`)) {
    const style = document.createElement("style");
    style.id = `${highlight.name}-style`;
    style.textContent = `::highlight(${highlight.name}) { background-color: ${highlight.color}; color: ${highlight.text}; }`;
    document.head.append(style);
  }
  let dragPoint = null;
  if (drag) {
    const range = replay.quoteRange(drag.turnId, drag.quote); // the quote is showing for its whole drag
    const container = range.commonAncestorContainer;
    const walker = document.createTreeWalker(container.nodeType === Node.TEXT_NODE ? container.parentNode : container, NodeFilter.SHOW_TEXT);
    const pieces = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.data.length;
      if (to > from) pieces.push({ node, from, to });
    }
    const length = pieces.reduce((sum, piece) => sum + piece.to - piece.from, 0);
    const n = Math.round(drag.chars * length);
    let caret = { node: range.startContainer, offset: range.startOffset };
    for (let left = n, i = 0; i < pieces.length; left -= pieces[i].to - pieces[i].from, i++) {
      if (left <= pieces[i].to - pieces[i].from) {
        caret = { node: pieces[i].node, offset: pieces[i].from + left };
        break;
      }
    }
    const middle = (r) => (r.top + r.bottom) / 2;
    const painted = range.cloneRange();
    painted.setEnd(caret.node, caret.offset);
    // The end of the painted range's last line box. A collapsed range's own rect is all zeros at a
    // soft wrap or a collapsed space, which would throw the pointer to the page's corner.
    // Until the drag covers a visible character, it sits at the quote's start.
    const visible = (r) => [...r.getClientRects()].filter((rect) => rect.width > 0);
    const end = visible(painted).at(-1);
    const start = visible(range)[0];
    dragPoint = end ? { x: end.right, y: middle(end) } : { x: start.left, y: middle(start) };
    if (drag.paint) CSS.highlights.set(highlight.name, new Highlight(painted));
    else CSS.highlights.delete(highlight.name);
  } else {
    CSS.highlights.delete(highlight.name);
  }
  const pressAt = {};
  for (const control of controls) {
    try {
      pressAt[control] = replay.pressPoint(control);
    } catch {
      pressAt[control] = null; // the control is not showing yet: a normal state between frames
    }
  }
  const text = [];
  const pointerEl = document.getElementById("hook-stage-pointer");
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.data.trim() || pointerEl?.contains(node)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) text.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
  }
  const hosts = [...document.querySelectorAll("[data-aperture-host]")].map((host) => host.shadowRoot).filter(Boolean);
  const inHost = (sel) => hosts.map((root) => root.querySelector(sel)).find(Boolean) ?? null;
  const message = turnId ? (find(`[data-aperture-message="${CSS.escape(turnId)}"]`) ?? document.querySelector(`[data-aperture-turn="${CSS.escape(turnId)}"]`)) : null;
  const cards = message ? [...message.querySelectorAll("section[aria-label]")].map((card) => box(card.getBoundingClientRect())).filter(Boolean) : [];
  const result = cards.length
    ? { left: Math.min(...cards.map((b) => b.left)), top: Math.min(...cards.map((b) => b.top)), right: Math.max(...cards.map((b) => b.right)), bottom: Math.max(...cards.map((b) => b.bottom)) }
    : box(message?.getBoundingClientRect());
  return {
    quote: quoted,
    dragPoint,
    controls: pressAt,
    // Layout boxes, not the union of every descendant: the Ring's paint-containment layer reaches
    // 192 px past its disc and the tray's chip list scrolls past its edge, neither of them seen.
    // The Ring is its toolbar's column (disc and footer); the tray is its region.
    ring: box(inHost("[data-aperture-ring-anchor] [role=toolbar]")?.firstElementChild?.getBoundingClientRect()),
    tray: box(inHost('[role="region"]')?.getBoundingClientRect()),
    result,
    main: box(document.querySelector("main")?.getBoundingClientRect()),
    scrollHeight: document.documentElement.scrollHeight,
    text,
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
  return { svg, hotX: POINTER_VIEWBOX.hotX * k, hotY: POINTER_VIEWBOX.hotY * k, width: POINTER_VIEWBOX.width * k, height: POINTER_HEIGHT_PX, z: POINTER_Z };
};

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/**
 * The stage for one trace on an open replay page laid out at VIEW_WIDTH, framing `sheetBeats` (a
 * Beat sheet's, scripts/beatSheet.mjs), whose anchors it resolves once against the trace's script
 * and the pointer's moves; `beats` is the resolved list ({ atMs, line, frame }). `frame(t)` measures the page at clock time t (ms), grows the
 * viewport so the page never scrolls and the Queue tray never covers the Ring, moves the pointer
 * (and its drag's highlight) and the camera onto the beat's subjects, and returns the PNG of the camera's window.
 * `landed(png, t)` is true once the change has landed and the last HOLD_FRAMES frames are byte-identical.
 */
export function createHookStage(page, trace, sheetBeats, settle) {
  const { script, exchanges } = trace;
  const selects = script.filter((step) => step.kind === "select");
  const clicks = script.filter((step) => step.kind === "click");
  const finalClick = clicks.at(-1);
  const sendAt = Math.max(...clicks.filter((step) => !step.shift).map((step) => step.atMs));
  const landAt = sendAt + Math.max(...exchanges.map((exchange) => exchange.reply.at(-1).afterMs));
  if (!finalClick || !Number.isFinite(landAt)) throw new Error("the trace's script never sends a prompt, so nothing lands");
  const moves = pointerPlan(script);
  const anchorMs = (at, field) => {
    if (at === "start") return 0;
    if (at === "landed") return landAt;
    const [kind, index] = Object.entries(at)[0];
    const step = script[index];
    if (!step) throw new Error(`${field}: script step ${index} does not exist (the script has steps 0 to ${script.length - 1})`);
    if (kind === "after") return step.atMs;
    if (step.kind !== "select" && step.kind !== "click") throw new Error(`${field}: { reach: ${index} } needs a select or click step, and step ${index} is a ${step.kind}`);
    return moves.find((move) => move.step === index).startMs;
  };
  const beats = sheetBeats.map(({ at, line, frame }, index) => ({ atMs: anchorMs(at, `beat ${index + 1} ("${line}")`), line, frame }));
  for (const [index, beat] of beats.entries()) {
    if (index > 0 && beat.atMs <= beats[index - 1].atMs) {
      throw new Error(`beat ${index + 1} ("${beat.line}") starts at ${beat.atMs} ms, not after beat ${index}'s ${beats[index - 1].atMs} ms: the beats' anchors must fall in order in the trace's script`);
    }
  }
  const art = pointerArt();
  const camera = createCamera();
  const known = new Map(); // the last place each quote or control was seen
  const seenAt = new Map();
  let viewHeight = 0;
  let pointer = null;
  let active = -1;
  let from = null;
  let effectiveStart = 0;
  let lastQuote = null;
  let lastTarget = null;
  let beatPointer = { beat: -1, box: null }; // the pointer's box so far in the beat in play
  let held = 0;
  let previous = null;
  let stepsDone = null; // trace steps landed by the previous frame

  const resolve = (to, measured) => {
    if (to.rest) return { x: from.x + REST_OFFSET.x, y: from.y + REST_OFFSET.y };
    const key = JSON.stringify(to);
    const quote = to.quoteStart ?? to.quoteEnd;
    const live = to.control ? measured.controls[to.control] : quote === measured.quoteIndex && measured.quote && (to.quoteStart !== undefined ? measured.quote.start : measured.quote.end);
    if (live) known.set(key, live);
    return known.get(key);
  };

  async function measure(t) {
    const clicksDone = clicks.filter((step) => step.atMs <= t).length;
    const quoteIndex = clicksDone < clicks.length ? Math.min(clicksDone, selects.length - 1) : null;
    const next = clicks.find((step) => step.atMs >= t);
    // The control a press is still on and the next click's, so each click move resolves its own.
    const controls = [...new Set(clicks.filter((step) => step.atMs + PRESS_AFTER_MS >= t).map((step) => step.target))].slice(0, 2);
    // A drag never waits, so the move in play at t (and its progress) is known from t alone.
    const current = moves.findLast((move) => move.startMs <= t);
    const select = current?.pressed ? script[current.step] : null;
    const drag = select && { turnId: select.turnId, quote: select.quote, chars: current.ease(clamp((t - current.startMs) / (current.endMs - current.startMs), 0, 1)), paint: t < select.atMs };
    const highlight = { name: DRAG_HIGHLIGHT, color: DRAG_COLOR, text: DRAG_TEXT };
    const arg = { quote: quoteIndex === null ? null : selects[quoteIndex], controls, turnId: finalClick && selects.at(-1).turnId, drag, highlight };
    const measureAll = async () => ({ ...(await page.evaluate(measurePage, arg)), quoteIndex });
    let measured = await measureAll();
    // The tray is fixed to the viewport's bottom, so it sits clear of the Ring when the viewport
    // reaches past the Ring by RING_ROOM_PX plus the tray and the gap below it.
    const below = measured.tray ? viewHeight - measured.tray.top : 0;
    const needed = Math.ceil(Math.max(measured.scrollHeight, measured.ring ? measured.ring.bottom + RING_ROOM_PX + below : 0));
    if (needed > viewHeight) {
      viewHeight = needed;
      await page.setViewportSize({ width: VIEW_WIDTH, height: viewHeight });
      await settle();
      measured = await measureAll();
    }
    return { measured, next };
  }

  /**
   * The box of what the beat in play at t is about: its subjects on the page, each with ROOM_PX
   * around it. The pointer's box spans where it has been since the beat began, its current move and
   * every later move that starts within the beat, so the camera moves only when the beat or a page
   * subject's box changes.
   */
  function subjectsAt(t, measured, at, next) {
    if (measured.quote) lastQuote = measured.quote;
    const beat = beatAt(beats, t);
    const beatEnd = beats[beat + 1]?.atMs ?? Infinity;
    const ahead = moves.slice(active + 1).filter((move) => move.startMs < beatEnd && !move.to.rest).map((move) => resolve(move.to, measured));
    const pointerBox = (p) => ({ left: p.x - art.hotX, top: p.y - art.hotY, right: p.x - art.hotX + art.width, bottom: p.y - art.hotY + art.height });
    const pointer = unionBox([beatPointer.beat === beat ? beatPointer.box : null, ...[at, at.from, at.to, ...ahead.filter(Boolean)].map(pointerBox)]);
    beatPointer = { beat, box: pointer };
    const press = pointBox(next ? measured.controls[next.target] : null);
    const boxes = { passage: measured.quote ?? lastQuote, pointer, ring: measured.ring, press, queue: measured.tray, result: measured.result };
    const framed = Object.fromEntries(beats[beat].frame.map((subject) => [subject, boxes[subject]]));
    return { box: unionBox(Object.values(framed).map((b) => around(b, ROOM_PX))), framed };
  }

  function cameraTarget({ box: subjects, framed }, measured, t) {
    if (!subjects) return lastTarget;
    const shown = unionBox(Object.values(framed));
    // A window shows at most VIEW_WIDTH x VIEW_HEIGHT CSS px of the viewport, so a beat whose
    // subjects span more of it would film without some subject its line is about: refuse it rather
    // than drop one. What lies past the viewport (the pointer entering from off the page) no frame shows.
    // The check is on the subjects' own boxes: the ROOM_PX around them is breathing space, not subject.
    const width = Math.min(VIEW_WIDTH, shown.right) - Math.max(0, shown.left);
    const height = Math.min(viewHeight, shown.bottom) - Math.max(0, shown.top);
    if (width > VIEW_WIDTH || height > VIEW_HEIGHT) {
      const beat = beatAt(beats, t);
      throw new Error(`frame at ${t} ms: beat ${beat + 1}'s subjects (${beats[beat].frame.join(", ")}) span ${Math.round(width)}x${Math.round(height)} CSS px, more than the ${VIEW_WIDTH}x${VIEW_HEIGHT} window, so the frame cannot show them all: ${Object.entries(framed).filter(([, b]) => b).map(([name, b]) => `${name} ${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)}`).join("; ")}`);
    }
    // Kept to the page's content and the subjects, so the window never shows empty viewport past them.
    const content = unionBox([measured.main, subjects]);
    const bounds = { left: Math.max(0, content.left), top: Math.max(0, content.top), right: Math.min(VIEW_WIDTH, content.right), bottom: Math.min(viewHeight, content.bottom) };
    lastTarget = fitWindow(subjects, bounds);
    return lastTarget;
  }

  /** The pointer at t (x, y and press scale) and where its current move began (`from`) and ends (`to`). */
  function pointerAt(t, { measured, next }) {
    if (next && measured.controls[next.target] && !seenAt.has(next)) seenAt.set(next, t);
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
    if (active < 0) return { ...pointer, scale: 1, from: { ...pointer }, to: { ...pointer } };
    const move = moves[active];
    const to = resolve(move.to, measured) ?? from;
    const end = Math.max(move.endMs, effectiveStart + (move.waitFor ? MIN_TRAVEL_MS : 0));
    const u = end > effectiveStart ? clamp((t - effectiveStart) / (end - effectiveStart), 0, 1) : 1;
    // A drag rides the end of its highlight: the caret point measured at the dragged character.
    pointer = move.pressed ? measured.dragPoint : lerp(from, to, move.ease(u));
    return { ...pointer, scale: pressScale(move, t), from, to };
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
    const target = cameraTarget(subjectsAt(t, state.measured, at, state.next), state.measured, t);
    if (!target) throw new Error(`frame at ${t} ms: none of beat ${beatAt(beats, t) + 1}'s subjects is on the page, and no earlier frame had any`);
    // A frame on which a trace step lands is a cut: the page changes on its own, so the camera holds.
    const landedSteps = [...selects, ...clicks].filter((step) => step.atMs <= t).length;
    const cut = stepsDone !== null && landedSteps !== stepsDone;
    stepsDone = landedSteps;
    const { clip, device } = camera.step(target, viewHeight, state.measured.text, cut);
    // A full-page shot keeps the clip's fractional CSS size (a viewport shot floors it to whole CSS
    // px); the page never scrolls, so the full page is the viewport.
    const png = await page.screenshot({ type: "png", clip, fullPage: true });
    const size = pngSize(png);
    if (size.width !== device.width || size.height !== device.height) {
      throw new Error(`frame at ${t} ms is ${size.width}x${size.height}, not ${device.width}x${device.height} (camera clip ${JSON.stringify(clip)})`);
    }
    return png;
  }

  function landed(png, t) {
    held = previous && png.equals(previous) ? held + 1 : 1;
    previous = png;
    return t >= landAt && held >= HOLD_FRAMES;
  }

  return { frame, landed, beats };
}
