/** A class's formulas on one sheet of letter paper: in columns, all in one scale where they fit, never larger than half their size. */
export type Size = { w: number; h: number };
export type Place = { x: number; y: number; scale: number };

/** Letter paper in pixels, 96 an inch. */
export const LETTER: Size = { w: 816, h: 1056 };
/** Left free all round, room for the class's name, and what stands between two columns and two formulas. */
const EDGE = 54, HEAD = 40, BESIDE = 34, BELOW = 26;
const LARGEST = 0.5, COLUMNS = 6;

/** Where each formula goes when none is larger than `most`, or null when they do not fit. */
function laid(sizes: readonly Size[], columns: number, most: number): Place[] | null {
  const wide = (LETTER.w - 2 * EDGE - (columns - 1) * BESIDE) / columns, top = EDGE + HEAD, end = LETTER.h - EDGE, below = BELOW * Math.min(1, most / 0.3);
  let column = 0, y = top;
  const out: Place[] = [];
  for (const { w, h } of sizes) {
    const scale = Math.min(most, wide / Math.max(1, w), (end - top) / Math.max(1, h));
    if (y > top && y + h * scale > end) { column++; y = top; }
    if (column === columns) return null;
    out.push({ x: EDGE + column * (wide + BESIDE), y, scale });
    y += h * scale + below;
  }
  return out;
}
/** Every formula's corner and scale, in order down the first column and on in the next. */
export function onLetter(sizes: readonly Size[]): Place[] {
  let best: Place[] = [], score = 0;
  for (let columns = 1; columns <= COLUMNS; columns++) {
    let low = 0.001, high = LARGEST, found = laid(sizes, columns, high);
    if (!found) for (let i = 0; i < 24; i++) { const middle = (low + high) / 2, tried = laid(sizes, columns, middle); if (tried) { found = tried; low = middle; } else high = middle; }
    // The columns in which they can be read best: what counts is the smallest of them, then all together.
    const own = found && found.length ? Math.min(...found.map((place) => place.scale)) + found.reduce((all, place) => all + place.scale, 0) / found.length / 10 : 0;
    if (own > score * 1.02) { best = found!; score = own; }
  }
  return best;
}
