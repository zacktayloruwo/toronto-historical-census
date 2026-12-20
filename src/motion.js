// Small motion helpers. Every animation in the app is short, eases out, and is skipped when the reader
// has asked for reduced motion.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
export const calm = () => reduce.matches;

export const easeOut = (t) => 1 - (1 - t) ** 3;

/** Run onFrame(value) from `from` to `to` over `ms`. Returns a cancel function. */
export function tween(from, to, ms, onFrame) {
  if (calm() || from === to || !Number.isFinite(from)) { onFrame(to); return () => {}; }
  const t0 = performance.now();
  let raf = 0;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    onFrame(from + (to - from) * easeOut(t));
    if (t < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

/** Restart a CSS animation class on an element. */
export function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // restart the animation
  el.classList.add(cls);
}
