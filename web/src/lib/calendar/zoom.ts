/** The zoom's geometry: how far one has come closer, and where every part of two neighbouring pages stands meanwhile. */
import type { CalendarView } from "./views.ts";

export type Rect = { x: number; y: number; w: number; h: number };
/** From far to near; a depth of 1.5 lies halfway between the month and the week. */
export const LEVELS = ["year", "month", "week", "day"] as const satisfies readonly CalendarView[];
export const NEAREST = LEVELS.length - 1;
/** The depth a view stands at: Agenda goes over a month, Plan over a day. */
export const depthOf = (view: CalendarView) => (view === "agenda" ? 1 : view === "plan" ? NEAREST : LEVELS.indexOf(view));

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const ease = (value: number) => { const c = clamp(value, 0, 1); return c * c * (3 - 2 * c); };
export const mix = (from: number, to: number, share: number) => from + (to - from) * share;
/** How far a view has come `ms` after it set out for one `levels` away: half a second, a slow start and a slow end. */
export function travelled(ms: number, levels = 1, whole = 500): number {
  const u = clamp(ms / (whole + 150 * Math.max(0, levels - 1)), 0, 1);
  return u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
}

/** What a turn of the wheel (with Ctrl) or a pinch on the touchpad moves the depth by: a notch is coarse, a pinch fine. */
export const wheelDepth = (delta: number) => -clamp(delta, -60, 60) * (Math.abs(delta) < 30 ? 0.012 : 0.0045);
/** What two fingers moving apart by `ratio` move it by: twice as far apart is two thirds of a level. */
export const pinchDepth = (ratio: number) => Math.log2(ratio) * 0.67;

/**
 * The depth after moving `by`, and the level it comes to rest on: the next one in that direction, never two away.
 * Fingers that grip the page say themselves how far they mean, so theirs is the nearest, a quarter in their favour.
 */
export function zoomed(depth: number, by: number, gripped = false): { depth: number; aim: number } {
  const was = Math.round(depth), next = clamp(depth + by, 0, NEAREST);
  if (gripped) return { depth: next, aim: clamp(Math.round(next + Math.sign(by) * 0.25), 0, NEAREST) };
  return { depth: next, aim: clamp(by > 0 ? Math.ceil(next - 0.12) : Math.floor(next + 0.12), Math.max(0, was - 1), Math.min(NEAREST, was + 1)) };
}
/** Where a part of the outer or the inner page lies between them, and how much of each page is seen. */
export type Pass = {
  far: (x: number, y: number) => [number, number];
  near: (x: number, y: number) => [number, number];
  /** How much wider the outer and the inner page's lengths are drawn. */
  farWide: number;
  nearWide: number;
  /** What the outer page's parts are seen at, what the inner's; `share` moves what stands on both. */
  out: number;
  into: number;
  share: number;
};
/**
 * The window closes in from the whole page (`w` x `h`) onto `on`, the place on the outer page the inner one grows out
 * of, evenly to the eye. Words keep their size and only travel.
 */
export function passing(low: number, t: number, on: Rect, w: number, h: number): Pass {
  const seenW = w ** (1 - t) * on.w ** t, seenH = h ** (1 - t) * on.h ** t, sx = w / seenW, sy = h / seenH;
  const x = on.w === w ? 0 : (on.x * (w - seenW)) / (w - on.w), y = on.h === h ? 0 : (on.y * (h - seenH)) / (h - on.h);
  return {
    far: (px, py) => [(px - x) * sx, (py - y) * sy],
    near: (px, py) => [(on.x + (px * on.w) / w - x) * sx, (on.y + (py * on.h) / h - y) * sy],
    farWide: sx,
    nearWide: (on.w * sx) / w,
    out: 1 - ease(t / 0.75),
    into: ease(low ? (t - 0.5) / 0.5 : (t - 0.1) / 0.75),
    share: ease(t),
  };
}
