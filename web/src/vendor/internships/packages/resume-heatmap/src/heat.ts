import type { Layout } from "./layout.ts";
import type { Scan } from "./simulate.ts";

/** Grid cell size in points. */
export const CELL = 4;
/** Where fewer recruiters than this looked, a spot counts as skipped and gets no colour. */
export const SKIPPED = 0.2;
/** Spread of the time spent on one fixation. */
const SX = 15, SY = 7;
/** What one fixation takes in: about 4 letters to the left and 15 to the right (Rayner 1998), on one line. */
const LEFT = 18, RIGHT = 65, ABOVE = 5, EDGE = 10;

export interface Heat {
  width: number; height: number;
  /** Mean seconds of looking per recruiter, spread around each fixation. */
  dwell: Float32Array;
  /** Share of recruiters who took this spot in. */
  seen: Float32Array;
  /** Dwell that maps to full red. */
  peak: number;
}

export function emptyHeat(layout: Layout): Heat {
  const last = layout.pages.at(-1)!;
  const width = Math.ceil(Math.max(...layout.pages.map((p) => p.width)) / CELL) + 1;
  const height = Math.ceil((last.top + last.height) / CELL) + 1;
  return { width, height, dwell: new Float32Array(width * height), seen: new Float32Array(width * height), peak: 1 };
}

const fade = (over: number) => Math.min(1, Math.max(0, 1 - over / EDGE));

/** Calls `each` with every cell near a fixation, its share of the dwell, and how far it was taken in (0 to 1). */
function stamp({ width, height }: Heat, { x, y }: { x: number; y: number }, each: (cell: number, dwell: number, seen: number) => void) {
  const x0 = Math.max(0, Math.ceil((x - SX * 2.5) / CELL)), x1 = Math.min(width - 1, Math.floor((x + RIGHT + EDGE) / CELL));
  const y0 = Math.max(0, Math.ceil((y - SY * 2.5) / CELL)), y1 = Math.min(height - 1, Math.floor((y + SY * 2.5) / CELL));
  // Both falloffs are a product of one part per axis, so the costly maths runs per row and column, not per cell.
  const across: [number, number][] = [];
  for (let i = x0; i <= x1; i++) {
    const dx = i * CELL - x;
    across.push([Math.exp(-((dx / SX) ** 2) / 2), fade(dx < 0 ? -dx - LEFT : dx - RIGHT)]);
  }
  for (let j = y0; j <= y1; j++) {
    const dy = j * CELL - y, dwell = Math.exp(-((dy / SY) ** 2) / 2), seen = fade(Math.abs(dy) - ABOVE);
    for (let i = x0; i <= x1; i++) each(j * width + i, dwell * across[i - x0][0], seen * across[i - x0][1]);
  }
}

export function heatmap(layout: Layout, scans: Scan[]): Heat {
  const heat = emptyHeat(layout), n = scans.length;
  const owner = new Int32Array(heat.dwell.length).fill(-1), most = new Float32Array(heat.dwell.length);
  scans.forEach((scan, run) => {
    for (const f of scan) stamp(heat, f, (c, dwell, seen) => {
      heat.dwell[c] += (dwell * f.duration) / n;
      if (owner[c] !== run) { owner[c] = run; most[c] = 0; }
      if (seen > most[c]) { heat.seen[c] += (seen - most[c]) / n; most[c] = seen; }
    });
  });
  const hot = heat.dwell.filter((_, i) => heat.seen[i] >= SKIPPED).sort();
  heat.peak = hot[Math.floor(hot.length * 0.97)] || Math.max(...heat.dwell) || 1;
  return heat;
}

/** Adds one fixation of a single scan. */
export function addFixation(heat: Heat, at: { x: number; y: number }, seconds: number) {
  stamp(heat, at, (c, dwell, seen) => {
    heat.dwell[c] += dwell * seconds;
    heat.seen[c] = Math.max(heat.seen[c], seen);
  });
}

/** 1 on text, fading to 0 in blank space, so colour follows the lines. */
export function textMask(layout: Layout): Float32Array {
  const { width, height, seen: mask } = emptyHeat(layout);
  for (const { words } of layout.lines) words.forEach((w, n) => {
    const after = words[n + 1], gap = after ? after.x - w.x - w.w : Infinity;
    const x0 = w.x, x1 = w.x + w.w + (gap < w.h * 3 ? gap : 0), mid = w.y + w.h / 2;
    for (let j = Math.max(0, Math.floor((w.y - EDGE) / CELL)); j <= Math.min(height - 1, (w.y + w.h + EDGE) / CELL); j++)
      for (let i = Math.max(0, Math.floor((x0 - EDGE * 2) / CELL)); i <= Math.min(width - 1, (x1 + EDGE * 2) / CELL); i++) {
        const x = i * CELL, dx = Math.max(x0 - x, x - x1, 0) / 2, dy = Math.max(Math.abs(j * CELL - mid) - w.h / 2, 0);
        const c = j * width + i;
        mask[c] = Math.max(mask[c], fade(Math.hypot(dx, dy)));
      }
  });
  return mask;
}

/** Share of recruiters who took in the spot at x, y. */
export function seenAt(heat: Heat, x: number, y: number): number {
  return heat.seen[Math.round(y / CELL) * heat.width + Math.round(x / CELL)] ?? 0;
}

/** Share of recruiters who look at each line, and each section's share of all looking time. */
export function summarise(layout: Layout, scans: Scan[]) {
  const lines = layout.lines.map(() => 0), sections = layout.sections.map(() => ({ share: 0, seen: 0 }));
  let time = 0;
  for (const scan of scans) {
    for (const l of new Set(scan.map((f) => f.line))) lines[l] += 1 / scans.length;
    for (const s of new Set(scan.map((f) => layout.lines[f.line].section))) sections[s].seen += 1 / scans.length;
    for (const f of scan) { sections[layout.lines[f.line].section].share += f.duration; time += f.duration; }
  }
  for (const s of sections) s.share /= time || 1;
  return { lines, sections };
}

const BLUE = [38, 96, 255], VIOLET = [168, 48, 220], RED = [255, 36, 44];

/** RGBA pixels, one per cell: blue for a glance through red for the longest look, clear where skipped. */
export function colours(heat: Heat, mask: Float32Array, faint: number, strong: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(heat.dwell.length * 4);
  heat.dwell.forEach((v, i) => {
    const t = Math.min(1, v / heat.peak);
    const [from, to, u] = t < 0.5 ? [BLUE, VIOLET, t * 2] : [VIOLET, RED, t * 2 - 1];
    for (let c = 0; c < 3; c++) out[i * 4 + c] = from[c] + (to[c] - from[c]) * u;
    // Fades in just above the skipped threshold, so no colour really means skipped.
    const shown = Math.min(1, Math.max(0, (heat.seen[i] - SKIPPED) / 0.12)) * mask[i];
    out[i * 4 + 3] = 255 * shown * (faint + (strong - faint) * t);
  });
  return out;
}
