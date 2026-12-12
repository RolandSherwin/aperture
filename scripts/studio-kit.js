// The page side of scripts/studio.mjs. A study page builds one paused GSAP timeline, binds <img>
// elements to filmed footage with Study.footage(), and calls Study.define(); the renderer then
// seeks it frame by frame. Footage is a hook clip extracted to /frames/<clip>/f0001.jpg... at FPS.
(() => {
  const FPS = 60;
  const reels = [];

  /**
   * Binds `img` to a shot list. Each shot `{ at, clip, from, rate = 1, frames }` plays `clip` from
   * source second `from` at `rate` starting at study second `at`, until the next shot starts;
   * `rate: 0` holds a frame. `frames` is the clip's frame count, so a shot past its end holds the last.
   */
  function footage(img, shots) {
    const sorted = [...shots].sort((a, b) => a.at - b.at);
    reels.push({ img, shots: sorted, src: null });
  }

  /** The source frame a reel shows at study time `t`, or null before its first shot. */
  function frameAt(reel, t) {
    let shot = null;
    for (const s of reel.shots) if (s.at <= t + 1e-9) shot = s;
    if (!shot) return null;
    const source = shot.from + (t - shot.at) * (shot.rate ?? 1);
    const n = Math.min(shot.frames, Math.max(1, Math.round(source * FPS) + 1));
    return `/frames/${shot.clip}/f${String(n).padStart(4, "0")}.jpg`;
  }

  function define({ duration, timeline }) {
    timeline.pause(0);
    window.__study = {
      ready: false,
      duration,
      async seek(t) {
        timeline.seek(t, false);
        const loads = [];
        for (const reel of reels) {
          const src = frameAt(reel, t);
          if (src && src !== reel.src) {
            reel.src = src;
            reel.img.src = src;
            loads.push(reel.img.decode());
          }
        }
        await Promise.all(loads);
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      },
    };
    document.fonts.ready.then(async () => {
      await window.__study.seek(0);
      window.__study.ready = true;
    });
  }

  /** Broadcast easing (close to cubic-bezier(0.22, 1, 0.36, 1)), the curve entrances share unless they have a reason not to. */
  const EASE = "power4.out";

  /**
   * The camera transform that puts footage point (cx, cy) at screen point (sx, sy) at scale `s`,
   * for a .cam box with transform-origin 0 0. At s >= 1 it is clamped so no frame edge shows.
   */
  function aim(cx, cy, s, sx = 960, sy = 540) {
    let x = sx - cx * s;
    let y = sy - cy * s;
    if (s >= 1) {
      x = Math.min(0, Math.max(1920 - 1920 * s, x));
      y = Math.min(0, Math.max(1080 - 1080 * s, y));
    }
    return { x, y, scale: s };
  }

  window.Study = { footage, define, aim, EASE, FPS };
})();
