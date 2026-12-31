import type { Bounds } from "../notesCanvas.ts";

/** A page is at most so much higher than its column is wide, and never drawn larger than this. */
const HIGH = 1.3, LARGEST = 0.3;
/** Pages of any size as small pictures beside each other in a field `w` by `h`: three in a row, more where they would not fit. */
export function smallPages(pages: readonly Bounds[], w: number, h: number, gap: number): { x: number; y: number; scale: number }[] {
  for (let columns = 3; ; columns++) {
    const wide = (w - gap * (columns - 1)) / columns, scales = pages.map((page) => Math.min(LARGEST, wide / Math.max(1, page.w), (HIGH * wide) / Math.max(1, page.h)));
    let y = 0;
    const out: { x: number; y: number; scale: number }[] = [];
    for (let i = 0; i < pages.length; i += columns) {
      const row = scales.slice(i, i + columns);
      row.forEach((scale, j) => out.push({ x: j * (wide + gap), y, scale }));
      y += Math.max(...row.map((scale, j) => scale * pages[i + j].h)) + gap;
    }
    if (y - gap <= h || columns > 30) return out;
  }
}
