/**
 * How a sign is written, small enough to be kept: points along its strokes, on a grid as wide as the sign. Two signs are near
 * when each one's line runs where the other's does; in which order or direction they were drawn makes no difference.
 */
import { lengthOf, markOf, type Mark } from "./marks.ts";
import type { XY } from "./shapes.ts";

const POINTS = 40, GRID = 63, CODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The sign as text: a letter for x and one for y of each point. */
export function shapeOf(strokes: readonly Pick<Mark, "line">[]): string {
  const lines = strokes.map(({ line }) => line).filter((line) => line.length), all = lines.reduce((sum, line) => sum + lengthOf(line), 0);
  if (!lines.length) return "";
  const box = markOf(lines.flat()), side = Math.max(box.w, box.h, 1e-6), step = all / POINTS;
  const at = ([x, y]: XY) => CODE[Math.round(((x - box.cx) / side + 0.5) * GRID)] + CODE[Math.round(((y - box.cy) / side + 0.5) * GRID)];
  let text = "";
  for (const line of lines) {
    text += at(line[0]);
    let left = step;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]], way = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (; step > 0 && left <= way; left += step) text += at([a[0] + ((b[0] - a[0]) * left) / way, a[1] + ((b[1] - a[1]) * left) / way]);
      left -= way;
    }
  }
  return text;
}
const pointsIn = (shape: string): XY[] => Array.from({ length: shape.length >> 1 }, (_, i) => [CODE.indexOf(shape[i * 2]) / GRID, CODE.indexOf(shape[i * 2 + 1]) / GRID]);
/** How far two signs are from being written alike, in parts of their size: 0 the same line. */
export function apart(one: string, other: string): number {
  const [a, b] = [pointsIn(one), pointsIn(other)];
  if (!a.length || !b.length) return 1;
  const to = (from: XY[], on: XY[]) => Math.sqrt(from.reduce((sum, p) => sum + Math.min(...on.map((q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2)), 0) / from.length);
  return Math.max(to(a, b), to(b, a));
}

/** A sign he settled: how it was written, between which two it was open, and which it is. */
export type Settled = { shape: string; choices: string[]; chosen: string };
/** Closer than this it is the same sign of the same hand. */
export const NEAR = 0.075;
/** Which of the two a sign is, if he settled one like it before; null where nothing he settled is clearly near. */
export function knownAs(shape: string, choices: readonly string[], settled: readonly Settled[]): string | null {
  const open = [...choices].sort().join("\n"), near = settled.filter((one) => [...one.choices].sort().join("\n") === open).map((one) => ({ chosen: one.chosen, far: apart(shape, one.shape) })).sort((a, b) => a.far - b.far);
  if (!near.length || near[0].far > NEAR) return null;
  // One that he took for the other sign is as near: it says nothing.
  const against = near.find((one) => one.chosen !== near[0].chosen);
  return against && against.far < near[0].far * 1.5 ? null : near[0].chosen;
}
