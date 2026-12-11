// Shared motion plumbing: the reduced-motion preference and an animation loop
// that only runs while its element is on screen and the tab is visible.

const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

/** True when the user asked for reduced motion. */
export const prefersReducedMotion = () => !!query && query.matches;

/** Call `fn(reduced)` when the preference changes. Returns an unsubscribe function. */
export function onReducedMotionChange(fn) {
  if (!query) return () => {};
  const handler = () => fn(query.matches);
  query.addEventListener("change", handler);
  return () => query.removeEventListener("change", handler);
}

/**
 * Run `tick(now, dt)` on animation frames while `el` is on screen and the tab
 * is visible. `dt` is milliseconds since the previous tick, 0 on the first tick
 * after a pause. Returns `{ stop(), running }`.
 *
 * Options: `fps` caps the rate; `margin` is the IntersectionObserver rootMargin.
 */
export function createLoop(el, tick, { fps = 0, margin = "0px" } = {}) {
  let raf = 0;
  let last = 0;
  let onScreen = false;
  let stopped = false;
  const minGap = fps > 0 ? 1000 / fps - 1 : 0;

  const frame = (now) => {
    raf = 0;
    if (stopped) return;
    if (!last || now - last >= minGap) {
      const dt = last ? now - last : 0;
      last = now;
      tick(now, dt);
    }
    schedule();
  };
  const schedule = () => {
    if (!raf && !stopped && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  const onVisibility = () => (document.hidden ? pause() : schedule());

  const io = new IntersectionObserver(
    (entries) => {
      onScreen = entries[entries.length - 1].isIntersecting;
      if (onScreen) schedule();
      else pause();
    },
    { rootMargin: margin },
  );
  io.observe(el);
  document.addEventListener("visibilitychange", onVisibility);

  return {
    get running() {
      return !!raf;
    },
    stop() {
      stopped = true;
      pause();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}

/** Call `fn({ width, height })` now and whenever `el` resizes. Returns a stop function. */
export function observeSize(el, fn) {
  const ro = new ResizeObserver((entries) => {
    const r = entries[entries.length - 1].contentRect;
    fn({ width: r.width, height: r.height });
  });
  ro.observe(el);
  return () => ro.disconnect();
}
