/** A full-window element's size in device px and the screen scale it was measured at. */
export type ScreenSize = { W: number; H: number; ratio: number };

/**
 * Calls `onSize` with `el`'s size in device px and the screen scale whenever they change; returns the stop. Zooming the
 * page and moving the window to a screen with another scale change the scale, which no size of the element tells: the
 * window's own `resize` does.
 */
export function watchScreenSize(el: Element, onSize: (s: ScreenSize) => void): () => void {
  let last: ScreenSize | null = null;
  const seen = () => {
    const ratio = devicePixelRatio || 1, { width, height } = el.getBoundingClientRect();
    const W = Math.round(width * ratio), H = Math.round(height * ratio);
    if (last && last.W === W && last.H === H && last.ratio === ratio) return;
    onSize((last = { W, H, ratio }));
  };
  const box = new ResizeObserver(seen);
  box.observe(el);
  addEventListener("resize", seen);
  return () => {
    box.disconnect();
    removeEventListener("resize", seen);
  };
}
