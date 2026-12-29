/** Strokes as marks on the page: the line of each and the room it takes. What a box holds and what is a line of writing is told from these. */
import { pointsOf, type CanvasElement } from "../notesCanvas.ts";
import type { XY } from "./shapes.ts";

export type Room = { l: number; t: number; r: number; b: number };
export type Mark = Room & { line: XY[]; w: number; h: number; cx: number; cy: number };

/** The value a `part` of them (0…1) stay under: the middle one, unless it says otherwise. */
export const median = (values: number[], part = 0.5) => { const all = [...values].sort((a, b) => a - b); return all.length ? all[Math.floor((all.length - 1) * part)] : 0; };
export const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = (line: XY[]) => line.reduce((all, p, i) => all + (i ? far(line[i - 1], p) : 0), 0);
export const lineOnPage = (e: CanvasElement): XY[] => pointsOf(e).map(([x, y]) => [x + e.x, y + e.y]);
export function markOf(line: XY[]): Mark {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of line) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); }
  return { line, l, t, r, b, w: r - l, h: b - t, cx: (l + r) / 2, cy: (t + b) / 2 };
}
/** How high a sign of this hand is: bars, dots and brackets do not count. */
export function heightOf(marks: readonly Pick<Mark, "w" | "h" | "t" | "b">[]): number {
  if (!marks.length) return 0;
  const signs = marks.filter((mark) => mark.h > 0.35 * mark.w).map((mark) => mark.h), dot = 0.25 * median(signs, 0.8);
  return median(signs.filter((high) => high > dot), 0.4) || Math.max(...marks.map((mark) => mark.b)) - Math.min(...marks.map((mark) => mark.t));
}

const straight = (mark: Mark) => far(mark.line[0], mark.line[mark.line.length - 1]) > 0.93 * lengthOf(mark.line);
export const isStraight = straight;
export const isLevel = (mark: Mark) => mark.w > 3.2 * mark.h && mark.w > 0 && straight(mark);
export const isUpright = (mark: Mark) => mark.h > 3.2 * mark.w && straight(mark);
/** Down, up, and a long level line over what follows. */
export function isRoot({ line, l, t, w, h }: Mark, tall: number): boolean {
  if (w < 1.2 * tall || h < 0.5 * tall) return false;
  const low = line.reduce((best, p, i) => (p[1] > line[best][1] ? i : best), 0), roof = line.filter(([x, y], i) => i > low && y < t + 0.3 * h && x > l + 0.4 * w);
  return line[low][0] < l + 0.45 * w && roof.length > 0 && Math.max(...roof.map((p) => p[0])) > l + 0.95 * w && line.slice(low).every(([x, y]) => x < l + 0.5 * w || y < t + 0.35 * h);
}
/** Whether a line of words stands there: many signs, or three that follow one another past the bar's right end. */
function goesOn<M extends Mark>(bar: Mark, row: M[], tall: number): boolean {
  if (row.filter((mark) => mark.cx > bar.l && mark.cx < bar.r).length > 9) return true;
  let end = bar.r, signs = 0;
  for (const mark of row.filter((mark) => mark.r > bar.r).sort((a, b) => a.l - b.l)) { if (mark.l > end + 0.9 * tall) break; if (mark.l > bar.r) signs++; end = Math.max(end, mark.r); }
  return signs >= 3;
}
/** What stands over and under a level bar, if it is the bar of a fraction and no underline; null if it is none. */
export function fractionAt<M extends Mark>(bar: M, marks: readonly M[], tall: number): M[] | null {
  if (bar.w < 0.5 * tall || !isLevel(bar)) return null;
  if (goesOn(bar, marks.filter((mark) => mark.t > bar.cy + 0.1 * tall && mark.t < bar.cy + 1.4 * tall), tall) || goesOn(bar, marks.filter((mark) => mark.b < bar.cy - 0.1 * tall && mark.b > bar.cy - 1.4 * tall), tall)) return null;
  const along = marks.filter((mark) => mark !== bar && mark.cx > bar.l - 0.2 * tall && mark.cx < bar.r + 0.2 * tall);
  const over = along.filter((mark) => mark.b < bar.cy + 0.25 * tall && mark.b > bar.cy - 1.6 * tall), under = along.filter((mark) => mark.t > bar.cy - 0.25 * tall && mark.t < bar.cy + 1.6 * tall);
  const centred = (group: M[]) => {
    const signs = group.filter((mark) => mark.h > 0.3 * tall);
    if (!signs.length) return false;
    const all = markOf(signs.flatMap((mark) => mark.line));
    return all.w < 1.15 * bar.w + 0.3 * tall && Math.abs(all.cx - bar.cx) < 0.38 * bar.w + 0.1 * tall;
  };
  // What stands well away from it on either side belongs to another line: the bar is the top of an F.
  const near = Math.min(...over.map((mark) => bar.cy - mark.b)) < 1.3 * tall && Math.min(...under.map((mark) => mark.t - bar.cy)) < 1.3 * tall;
  return near && centred(over) && centred(under) ? [...over, ...under] : null;
}
