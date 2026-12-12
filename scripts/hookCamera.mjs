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
// A window is 16k x 9k device px for a whole k: K_MAX at zoom 1, K_MIN at MAX_ZOOM.
const ASPECT = { width: 16, height: 9 };
const K_MAX = Math.round((VIEW_WIDTH * DEVICE_SCALE) / ASPECT.width);
const K_MIN = Math.round(K_MAX / MAX_ZOOM);

const OMEGA = 11; // rad/s; a critically damped spring at 11 settles a short move in about 0.7 s
// The caps are the fastest at which a move alone stays under verify-motion's frame-jump gate
// (a mean luma difference of 18 between frames) on all three hooks; scripts/verify-motion.py
// measured them. A pan cap is on-screen speed, so it is divided by the zoom in CSS px.
const PAN = { maxSpeed: Number(process.env.TUNE_PAN ?? 150), maxAccel: Number(process.env.TUNE_PAN ?? 150) * 6 }; // CSS px/s and px/s^2 at zoom 1
const ZOOM = { maxSpeed: Number(process.env.TUNE_ZOOM ?? 0.5), maxAccel: Number(process.env.TUNE_ZOOM ?? 0.5) * 6 }; // zoom/s and zoom/s^2
const FRAME_S = 1 / 60;
const PAN_REST = 0.5 / DEVICE_SCALE; // half a device pixel
const ZOOM_REST = 1e-3;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** One step of `dt` seconds of a critically damped spring toward `target`, its speed and acceleration capped. */
export function springStep({ p, v }, target, dt, { maxSpeed, maxAccel }) {
  const accel = clamp(OMEGA ** 2 * (target - p) - 2 * OMEGA * v, -maxAccel, maxAccel);
  const speed = clamp(v + accel * dt, -maxSpeed, maxSpeed);
  return { p: p + speed * dt, v: speed };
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
 * A camera for one clip. `step(target, viewHeight)` springs one frame toward `target` (a
 * fitWindow) and returns the screenshot clip in CSS px, its origin on whole device pixels and its
 * size exactly 16k x 9k device px, plus that `device` size; it never leaves the viewport.
 */
export function createCamera() {
  let x = null;
  let y = null;
  let zoom = null;
  const settle = (spring, target, rest, caps) => {
    const next = springStep(spring, target, FRAME_S, caps);
    return Math.abs(next.p - target) < rest && Math.abs(next.v) < rest ? { p: target, v: 0 } : next;
  };
  function step(target, viewHeight) {
    if (!x) {
      x = { p: target.x, v: 0 };
      y = { p: target.y, v: 0 };
      zoom = { p: target.zoom, v: 0 };
    } else {
      zoom = settle(zoom, target.zoom, ZOOM_REST, ZOOM);
      const pan = { maxSpeed: PAN.maxSpeed / zoom.p, maxAccel: PAN.maxAccel / zoom.p };
      x = settle(x, target.x, PAN_REST, pan);
      y = settle(y, target.y, PAN_REST, pan);
    }
    const k = clamp(Math.round(K_MAX / zoom.p), K_MIN, K_MAX);
    const device = { width: ASPECT.width * k, height: ASPECT.height * k };
    const left = clamp(Math.round(x.p * DEVICE_SCALE - device.width / 2), 0, Math.round(VIEW_WIDTH * DEVICE_SCALE) - device.width);
    const top = clamp(Math.round(y.p * DEVICE_SCALE - device.height / 2), 0, Math.floor(viewHeight * DEVICE_SCALE) - device.height);
    return {
      clip: { x: left / DEVICE_SCALE, y: top / DEVICE_SCALE, width: device.width / DEVICE_SCALE, height: device.height / DEVICE_SCALE },
      device,
    };
  }
  return { step };
}
