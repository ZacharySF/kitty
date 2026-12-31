/** A class's formulas on one sheet of letter paper: in columns, all in one scale where they fit, never larger than half their size. */
export type Size = { w: number; h: number; /** It heads what follows. */ head?: boolean };
export type Place = { x: number; y: number; scale: number };

/** Letter paper in pixels, 96 an inch. */
export const LETTER: Size = { w: 816, h: 1056 };
/** Left free all round, room for the class's name, and what stands between two columns and two formulas. */
const EDGE = 54, HEAD = 40, BESIDE = 34, BELOW = 26;
const LARGEST = 0.5, COLUMNS = 6;
/** Another sheet than a class's: how large it is at most, what stands between two, and the room for a name. */
export type Setting = { most: number; below: number; head: number };
/** The one sheet of an exam: as large as his hand reads well at an arm's length, and nothing on it that he did not write. */
export const EXAM: Setting = { most: 0.68, below: 16, head: 0 };
const CLASS: Setting = { most: LARGEST, below: BELOW, head: HEAD };

/** Where each formula goes when none is larger than `most`, or null when they do not fit. */
function laid(sizes: readonly Size[], columns: number, most: number, setting: Setting): Place[] | null {
  const wide = (LETTER.w - 2 * EDGE - (columns - 1) * BESIDE) / columns, top = EDGE + setting.head, end = LETTER.h - EDGE, below = setting.below * Math.min(1, most / 0.3);
  const scaleOf = ({ w, h }: Size) => Math.min(most, wide / Math.max(1, w), (end - top) / Math.max(1, h));
  let column = 0, y = top;
  const out: Place[] = [];
  for (const [i, size] of sizes.entries()) {
    const { h, head } = size, scale = scaleOf(size), next = head ? sizes[i + 1] : undefined;
    // Over a heading there is more room than under it, and it goes on with what it heads.
    if (head && y > top) y += 1.4 * below;
    if (y > top && y + h * scale + (next ? below + next.h * scaleOf(next) : 0) > end) { column++; y = top; }
    if (column === columns) return null;
    out.push({ x: EDGE + column * (wide + BESIDE), y, scale });
    y += h * scale + below;
  }
  return out;
}
/** Every formula's corner and scale, in order down the first column and on in the next. */
export function onLetter(sizes: readonly Size[], setting: Setting = CLASS): Place[] {
  let best: Place[] = [], score = 0;
  for (let columns = 1; columns <= COLUMNS; columns++) {
    let low = 0.001, high = setting.most, found = laid(sizes, columns, high, setting);
    if (!found) for (let i = 0; i < 24; i++) { const middle = (low + high) / 2, tried = laid(sizes, columns, middle, setting); if (tried) { found = tried; low = middle; } else high = middle; }
    // The columns in which they can be read best: what counts is the smallest of them, then all together.
    const own = found && found.length ? Math.min(...found.map((place) => place.scale)) + found.reduce((all, place) => all + place.scale, 0) / found.length / 10 : 0;
    if (own > score * 1.02) { best = found!; score = own; }
  }
  return best;
}
