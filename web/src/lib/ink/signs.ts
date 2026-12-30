/** How many signs strokes make, without reading them: a word in one stroke has as many as fit into it. */
import { heightOf, type Mark } from "./marks.ts";

/** A sign is about so wide, as a part of its height. */
const WIDE = 1.1;
export function signsIn(marks: readonly Mark[], tall = heightOf(marks)): number {
  let signs = 0;
  const rows: Mark[][] = [];
  for (const mark of [...marks].sort((a, b) => a.cy - b.cy)) { const row = rows.at(-1); if (row && mark.cy < row[0].cy + 1.2 * tall) row.push(mark); else rows.push([mark]); }
  for (const row of rows) {
    let l = -Infinity, r = -Infinity;
    const end = () => { if (r > l) signs += Math.max(1, Math.round((r - l) / (WIDE * tall))); };
    for (const mark of row.sort((a, b) => a.l - b.l)) {
      // The two strokes of an x lie on each other, two letters only touch.
      if (mark.l < r - 0.2 * tall) r = Math.max(r, mark.r);
      else { end(); [l, r] = [mark.l, Math.max(mark.r, mark.l + 1e-3)]; }
    }
    end();
  }
  return signs;
}
