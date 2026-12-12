// The hook stage's camera (scripts/hookStage.mjs): a 16:9 window onto the replay page, fitted each
// frame around the boxes of the beat in play and sprung toward that fit in x, y and zoom. The
// page is shot at DEVICE_SCALE, so every zoom up to MAX_ZOOM films from real device pixels.

/** The page is laid out at VIEW_WIDTH CSS px; at zoom 1 the window is VIEW_WIDTH x VIEW_HEIGHT. */
export const VIEW_WIDTH = 800;
export const VIEW_HEIGHT = 450;
/** 1920 / 800: at zoom 1 ApertureMarkdown's 14 px text films 33.6 px tall in the 1080p output. */
export const SCALE = 2.4;
export const MAX_ZOOM = 1.5;
/** Device pixels per CSS pixel: the most a 1080p frame needs, at MAX_ZOOM. */
export const DEVICE_SCALE = SCALE * MAX_ZOOM;
// A window is a whole number of device px wide, FULL_WIDTH at zoom 1 and MIN_WIDTH at MAX_ZOOM, and
// as tall as 16:9 makes it to the nearest device px (capture scales every frame to 1920x1080, so the
// rounding is under half a device px). One device px of width per zoom step keeps a zoom smooth; a
// window held to 16k x 9k rescales the frame by 1/k at each step, a visible jump on dense text.
const ASPECT = { width: 16, height: 9 };
const FULL_WIDTH = Math.round(VIEW_WIDTH * DEVICE_SCALE);
const MIN_WIDTH = Math.round(FULL_WIDTH / MAX_ZOOM);

const OMEGA = 11; // rad/s; a critically damped spring at 11 settles a short move in about 0.7 s
// Each frame the picture may move only so far, in 1920-wide output px, pan and zoom together, so
// that scripts/verify-motion.py's frame-jump gate (a mean luma difference of MAX_DIFF = 18 over its
// 1400x800 centre crop) never trips. What a move costs that gate is the ink it slides: a window of
// dense text changes most of its pixels per px moved, a window of mostly page background few. So the
// budget is INK_BUDGET output px divided by the fraction of the window the text boxes cover (inkIn),
// held to at least INK_FLOOR so an empty window does not divide by zero, and capped at CEILING px so
// even a bare page never whips. A horizontal px is weighed as H px: sliding sideways crosses text's
// vertical strokes and costs the gate more than the same slide up or down. A zoom moves a pixel by
// its distance from the centre times the relative zoom change; ZOOM_REACH is the farthest pixel the
// gate measures, the corner of its crop, weighed the same way. The proof is the gate itself: each of
// the rewrite, batch and diagram hooks, filmed with --hook, passes verify-motion --no-audio. On a
// frame where the page cuts, the camera holds, so the page's change and a move never share a diff.
const FRAME_S = 1 / 60;
// Output px per frame across a window wholly covered by text. At 1.5 the rewrite hook's pan over its
// densest window cost the gate 18.48; 1.25 keeps every hook under 18.
const INK_BUDGET = 1.25;
const INK_FLOOR = 0.06;
const CEILING = 15;
const H = 1.37;
const ZOOM_REACH = Math.hypot(H * 700, 400); // output px
const PAN_ACCEL = 900; // CSS px/s^2 at zoom 1
const ZOOM_ACCEL = 3; // zoom/s^2
const PAN_REST = 0.5 / DEVICE_SCALE; // half a device pixel
const ZOOM_REST = 1e-3;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** One step of `dt` seconds of a critically damped spring toward `target`, its speed and acceleration capped. */
export function springStep({ p, v }, target, dt, { maxSpeed, maxAccel }) {
  const accel = clamp(OMEGA ** 2 * (target - p) - 2 * OMEGA * v, -maxAccel, maxAccel);
  const speed = clamp(v + accel * dt, -maxSpeed, maxSpeed);
  return { p: p + speed * dt, v: speed };
}

/** The fraction of `clip` (x, y, width, height) the `text` boxes cover, clamped to INK_FLOOR..1. */
function inkIn(clip, text) {
  let covered = 0;
  for (const r of text) {
    const w = Math.min(r.right, clip.x + clip.width) - Math.max(r.left, clip.x);
    const h = Math.min(r.bottom, clip.y + clip.height) - Math.max(r.top, clip.y);
    if (w > 0 && h > 0) covered += w * h;
  }
  return clamp(covered / (clip.width * clip.height), INK_FLOOR, 1);
}

/** The smallest box holding every box given, or null when none is. */
export function unionBox(boxes) {
  const shown = boxes.filter(Boolean);
  if (!shown.length) return null;
  return {
    left: Math.min(...shown.map((b) => b.left)),
    top: Math.min(...shown.map((b) => b.top)),
    right: Math.max(...shown.map((b) => b.right)),
    bottom: Math.max(...shown.map((b) => b.bottom)),
  };
}

/**
 * The window that fits `subjects`: zoomed in as far as they fit (1 to MAX_ZOOM), centred on them,
 * then moved inside `bounds` (or centred on it, along an axis it is narrower than the window).
 * Subjects wider than VIEW_WIDTH or taller than VIEW_HEIGHT get zoom 1 and are cut at the edges;
 * the hook stage refuses such a beat before it asks (scripts/hookStage.mjs, cameraTarget).
 */
export function fitWindow(subjects, bounds) {
  const zoom = clamp(Math.min(VIEW_WIDTH / (subjects.right - subjects.left), VIEW_HEIGHT / (subjects.bottom - subjects.top)), 1, MAX_ZOOM);
  const along = (low, high, size, centre) => (size >= high - low ? (low + high) / 2 : clamp(centre, low + size / 2, high - size / 2));
  return {
    x: along(bounds.left, bounds.right, VIEW_WIDTH / zoom, (subjects.left + subjects.right) / 2),
    y: along(bounds.top, bounds.bottom, VIEW_HEIGHT / zoom, (subjects.top + subjects.bottom) / 2),
    zoom,
  };
}

/**
 * A camera for one clip. `step(target, viewHeight, text, cut)` springs one frame toward `target` (a
 * fitWindow), no faster on screen than the ink of the `text` boxes in its window allows, and returns
 * the screenshot clip in CSS px, its origin and size on whole device pixels and 16:9 to the nearest
 * one, plus that `device` size; it never leaves the viewport. On a `cut` frame (the page itself
 * changes) it holds still, positions and speeds untouched, and returns the same window.
 */
export function createCamera() {
  let x = null;
  let y = null;
  let zoom = null;
  // Advance from `spring` at speed `v`; at rest once within `rest` of the target and slower than it.
  const advance = (spring, v, target, rest) => {
    const p = spring.p + v * FRAME_S;
    return Math.abs(p - target) < rest && Math.abs(v) < rest ? { p: target, v: 0 } : { p, v };
  };
  // The screenshot clip of the window at x, y and zoom, in CSS px, and its device size.
  const windowAt = (viewHeight) => {
    const width = clamp(Math.round(FULL_WIDTH / zoom.p), MIN_WIDTH, FULL_WIDTH);
    const device = { width, height: Math.round((width * ASPECT.height) / ASPECT.width) };
    const left = clamp(Math.round(x.p * DEVICE_SCALE - device.width / 2), 0, FULL_WIDTH - device.width);
    const top = clamp(Math.round(y.p * DEVICE_SCALE - device.height / 2), 0, Math.floor(viewHeight * DEVICE_SCALE) - device.height);
    return {
      clip: { x: left / DEVICE_SCALE, y: top / DEVICE_SCALE, width: device.width / DEVICE_SCALE, height: device.height / DEVICE_SCALE },
      device,
    };
  };
  function step(target, viewHeight, text, cut = false) {
    if (x && cut) return windowAt(viewHeight);
    if (!x) {
      x = { p: target.x, v: 0 };
      y = { p: target.y, v: 0 };
      zoom = { p: target.zoom, v: 0 };
    } else {
      const pan = { maxSpeed: Infinity, maxAccel: PAN_ACCEL / zoom.p };
      const vx = springStep(x, target.x, FRAME_S, pan).v;
      const vy = springStep(y, target.y, FRAME_S, pan).v;
      const vzoom = springStep(zoom, target.zoom, FRAME_S, { maxSpeed: Infinity, maxAccel: ZOOM_ACCEL }).v;
      const out = zoom.p * SCALE * FRAME_S; // CSS px/s at this zoom to output px/frame
      const screen = Math.hypot(H * vx * out, vy * out) + (Math.abs(vzoom) / zoom.p) * ZOOM_REACH * FRAME_S;
      const budget = Math.min(INK_BUDGET / inkIn(windowAt(viewHeight).clip, text), CEILING);
      // One scale for all three keeps the springs' ratio between them, so no axis outruns the others.
      const k = screen > budget ? budget / screen : 1;
      x = advance(x, vx * k, target.x, PAN_REST);
      y = advance(y, vy * k, target.y, PAN_REST);
      zoom = advance(zoom, vzoom * k, target.zoom, ZOOM_REST);
    }
    return windowAt(viewHeight);
  }
  return { step };
}
