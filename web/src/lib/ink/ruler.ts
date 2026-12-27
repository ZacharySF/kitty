/** A ruler on the page: ink that begins at one of its two long edges runs along it. */
import type { XY } from "./shapes.ts";

/** Its middle on the screen and how far it is turned, in radians. */
export type Ruler = { x: number; y: number; turn: number };
export const BROAD = 60;
/** How near an edge a stroke must begin, in px. */
const REACH = 16;
export type Edge = { x: number; y: number; dx: number; dy: number; out: XY };

/** The edge a press at (x, y) is at, seen from outside; none for one that is on the ruler or away from it. */
export function edgeAt({ x: cx, y: cy, turn }: Ruler, x: number, y: number): Edge | null {
  const [dx, dy] = [Math.cos(turn), Math.sin(turn)], off = -(x - cx) * dy + (y - cy) * dx, side = off < 0 ? -1 : 1, away = Math.abs(off) - BROAD / 2;
  if (away < -4 || away > REACH) return null;
  const out: XY = [-dy * side, dx * side];
  return { x: cx + (out[0] * BROAD) / 2, y: cy + (out[1] * BROAD) / 2, dx, dy, out };
}
/** The point of the edge beside (x, y), half a line's width outside of it. */
export function along(edge: Edge, x: number, y: number, half: number): XY {
  const way = (x - edge.x) * edge.dx + (y - edge.y) * edge.dy;
  return [edge.x + way * edge.dx + edge.out[0] * half, edge.y + way * edge.dy + edge.out[1] * half];
}
/** Turned to `turn`, or to the nearest of the usual angles when it is within a degree and a half. */
export function settled(turn: number): number {
  const step = Math.PI / 12, near = Math.round(turn / step) * step;
  return Math.abs(turn - near) < 0.026 ? near : turn;
}
/** What it reads, 0 to 180. */
export const degrees = (turn: number) => ((Math.round((-turn * 180) / Math.PI) % 180) + 180) % 180;
