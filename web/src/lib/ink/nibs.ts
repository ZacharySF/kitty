/**
 * What a nib leaves of a stroke's samples: a row of dabs (where, how broad, how dark), and around them the outline that is
 * filled. A dab in the middle of the stroke is the mean of its neighbours on both sides, so the hand's tremble goes; the
 * newest one has none after it and stands where the pen is, so nothing lags.
 */
import { INKS, LEVELS, type Ink, type Nib } from "./inks.ts";
import { PRESSURE, STRIDE, TILT_X, TILT_Y, TIME, countOf, type Samples } from "./samples.ts";

/** x, y, radius, level. */
export type Dabs = number[];
export const ROW = 4;

/** Neighbours looked at on each side; a dab with this many after it no longer changes, and the curve needs two more. */
const REACH = 12;
export const UNSETTLED = REACH + 2;

/** Whether the pressure never changes: a mouse, or a device that has none. */
export function steady(samples: Samples): boolean {
  for (let i = PRESSURE + STRIDE; i < samples.length; i += STRIDE) if (samples[i] !== samples[PRESSURE]) return false;
  return true;
}
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
/** How far the pen leans from upright, in degrees. */
export const lean = (tiltX: number, tiltY: number) =>
  (Math.atan(Math.hypot(Math.tan((clamp(tiltX, -85, 85) * Math.PI) / 180), Math.tan((clamp(tiltY, -85, 85) * Math.PI) / 180))) * 180) / Math.PI;

/** How the edge of a broad nib stands: across the way the pen leans, or a writer's eighth of a turn where it is upright. */
function edgeOf(tiltX: number, tiltY: number): number {
  const [x, y] = [tiltX, tiltY].map((tilt) => Math.tan((clamp(tilt, -85, 85) * Math.PI) / 180)), leans = clamp((Math.hypot(tiltX, tiltY) - 4) / 8);
  // An edge has no front: half a turn is the same edge, so what is mixed is twice the angle.
  const twice = 2 * Math.atan2(y, x) - Math.PI;
  return Math.atan2(leans * Math.sin(twice) - (1 - leans), leans * Math.cos(twice)) / 2;
}

/** The dab of sample `i`. `fine` is a screen pixel at the zoom it was written at: tremble is about that large. */
function dab(samples: Samples, i: number, nib: Nib, width: number, fine: number, even: boolean): [x: number, y: number, r: number, level: number] {
  const count = countOf(samples), at = i * STRIDE, reach = Math.min(i, count - 1 - i, REACH);
  const x0 = samples[at], y0 = samples[at + 1];
  let x = x0, y = y0, all = 1, p = samples[at + PRESSURE], tx = samples[at + TILT_X], ty = samples[at + TILT_Y], some = 1;
  for (let j = 1; j <= reach; j++) {
    const a = at - j * STRIDE, b = at + j * STRIDE;
    const far = (Math.hypot(samples[a] - x0, samples[a + 1] - y0) + Math.hypot(samples[b] - x0, samples[b + 1] - y0)) / 2 / (1.3 * fine);
    const near = far < 2.5 ? Math.exp((-far * far) / 2) : 0, close = j < 7 ? Math.exp((-j * j) / 12) : 0;
    if (!near && !close) break;
    x += near * (samples[a] + samples[b]); y += near * (samples[a + 1] + samples[b + 1]); all += 2 * near;
    p += close * (samples[a + PRESSURE] + samples[b + PRESSURE]);
    tx += close * (samples[a + TILT_X] + samples[b + TILT_X]);
    ty += close * (samples[a + TILT_Y] + samples[b + TILT_Y]);
    some += 2 * close;
  }
  // Screen pixels a ms, over a few samples.
  const from = Math.max(0, i - 3) * STRIDE, to = Math.min(count - 1, i + 3) * STRIDE;
  let way = 0;
  for (let k = from; k < to; k += STRIDE) way += Math.hypot(samples[k + STRIDE] - samples[k], samples[k + STRIDE + 1] - samples[k + 1]);
  const speed = way / fine / Math.max(1, samples[to + TIME] - samples[from + TIME]);
  // Which way it goes, over about three pixels however far apart the samples are.
  let a = at, b = at;
  for (let j = 1; j < 4 && Math.hypot(samples[b] - samples[a], samples[b + 1] - samples[a + 1]) < 3 * fine; j++) { a = Math.max(0, i - j) * STRIDE; b = Math.min(count - 1, i + j) * STRIDE; }
  const ink = INKS[nib], here = { hard: even ? ink.loose(speed, i) : p / some, speed, lean: lean(tx / some, ty / some), way: Math.atan2(samples[b + 1] - samples[a + 1], samples[b] - samples[a]), edge: edgeOf(tx / some, ty / some) };
  const r = (width / 2) * ink.wide(here), level = ink.dark ? Math.round((LEVELS - 1) * clamp(ink.dark(here))) : LEVELS - 1;
  return [x / all, y / all, Math.max(r, width * 0.04), level];
}

/**
 * The dabs of a stroke as it is written: those that can no longer change are kept, so each picture only works out the last
 * few. `finished` once the pen has lifted.
 */
export class Trace {
  readonly dabs: Dabs = [];
  /** How far along the line each row is; of inks whose ends run out, `dabs` has them whole until it is finished (`runOut`). */
  readonly ways: number[] = [];
  /** How many rows of `dabs` will not change any more. */
  settled = 0;
  #kept = 0; #way = 0; #even = true; #last: number[][] = [];
  readonly nib: Nib; readonly width: number; readonly fine: number;
  constructor(nib: Nib, width: number, fine: number) { this.nib = nib; this.width = width; this.fine = fine; }

  update(samples: Samples, finished = false) {
    const count = countOf(samples), even = this.#even && steady(samples);
    if (even !== this.#even) { this.#even = even; this.settled = this.#kept = this.#way = 0; this.#last = []; }
    this.dabs.length = this.settled * ROW;
    this.ways.length = this.settled;
    const { taper: runs = 0, ends } = INKS[this.nib], taper = even ? runs * this.width : 0;
    let way = this.#way, last = this.#last;
    const own = (i: number) => dab(samples, i, this.nib, this.width, this.fine, even);
    let next = this.#kept < count ? own(this.#kept) : null;
    for (let i = this.#kept; i < count; i++) {
      const here = next!, before = last[last.length - 1];
      next = i + 1 < count ? own(i + 1) : null;
      if (before) {
        const gap = Math.hypot(here[0] - before[0], here[1] - before[1]);
        const pieces = this.#pieces(last[last.length - 2] ?? before, before, here, next ?? here, gap);
        for (let k = 1; k < pieces; k++) this.#lay(between(last[last.length - 2] ?? before, before, here, next ?? here, k / pieces), way + (gap * k) / pieces, taper);
        way += gap;
      }
      this.#lay(here, way, taper);
      last = [before ?? here, here];
      if (i + UNSETTLED < count) { this.#kept = i + 1; this.#way = way; this.#last = last; this.settled = this.dabs.length / ROW; }
    }
    if (finished && taper) this.#thin(way, taper);
    if (finished && ends) runOut(this.dabs, this.ways, way, ends, this.width);
    return this;
  }
  #lay([x, y, r, level]: number[], way: number, taper: number) {
    this.ways.push(way);
    this.dabs.push(x, y, taper ? r * (0.12 + 0.88 * clamp(way / taper) * (2 - clamp(way / taper))) : r, level);
  }
  /** A bend is followed by a curve through its neighbours; a straight way needs nothing between. */
  #pieces(a: number[], b: number[], c: number[], d: number[], gap: number) {
    const turn = (p: number[], q: number[], s: number[]) => Math.abs(Math.atan2((q[0] - p[0]) * (s[1] - q[1]) - (q[1] - p[1]) * (s[0] - q[0]), (q[0] - p[0]) * (s[0] - q[0]) + (q[1] - p[1]) * (s[1] - q[1])));
    const bends = Math.max(1, Math.min(8, Math.ceil(gap / (3 * this.fine)), Math.ceil(Math.max(turn(a, b, c), turn(b, c, d)) / 0.14)));
    // Where an end runs out there must be something between to run out.
    return INKS[this.nib].ends ? Math.max(bends, Math.min(24, Math.ceil(gap / (4 * this.fine)))) : bends;
  }
  /** The other end, once it is known where it is. */
  #thin(total: number, taper: number) {
    const { dabs } = this, room = Math.min(taper, total / 2);
    if (room < this.width * 0.5) { for (let i = 2; i < dabs.length; i += ROW) dabs[i] = Math.max(dabs[i], this.width * 0.45); return; }
    let left = 0;
    for (let i = dabs.length - ROW; i >= 0 && left < room; i -= ROW) {
      dabs[i + 2] *= 0.12 + 0.88 * (1 - (1 - left / room) ** 3);
      if (i) left += Math.hypot(dabs[i] - dabs[i - ROW], dabs[i + 1] - dabs[i - ROW + 1]);
    }
  }
}
/** Both ends of a line of `total` run out. A short one is all ends: it keeps the more of its body the more it is a dot. */
export function runOut(dabs: Dabs, ways: readonly number[], total: number, { over, least }: NonNullable<Ink["ends"]>, width: number) {
  const body = Math.max(least, 1 - total / (1.5 * width));
  for (let i = 0; i < ways.length; i++) dabs[i * ROW + 2] *= body + (1 - body) * clamp(Math.min(ways[i], total - ways[i]) / (over * width));
}
/** The curve from b to c that also heeds a and d, at t. */
function between(a: number[], b: number[], c: number[], d: number[], t: number): number[] {
  const t2 = t * t, t3 = t2 * t;
  const on = (i: number) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t3);
  return [on(0), on(1), b[2] + (c[2] - b[2]) * t, b[3]];
}

/** What an outline is drawn into: a Path2D, or the text of an SVG path. */
export type Sink = { moveTo(x: number, y: number): void; quadraticCurveTo(cx: number, cy: number, x: number, y: number): void; closePath(): void };

/**
 * The outline around dabs `from` to `to` (rows, both included) in closed shapes that all turn the same way, so where they or
 * the stroke cross nothing cancels. Each has round ends; a hairpin starts a new one, which leaves a round corner. `flat`:
 * which of the stroke's own two ends are cut off straight.
 */
export type Flat = { start: boolean; end: boolean };
export function outline(dabs: Dabs, from: number, to: number, sink: Sink, flat?: Flat) {
  let start = from;
  for (let i = from + 1; i < to; i++) {
    const [ax, ay, bx, by] = [dabs[i * ROW] - dabs[(i - 1) * ROW], dabs[i * ROW + 1] - dabs[(i - 1) * ROW + 1], dabs[(i + 1) * ROW] - dabs[i * ROW], dabs[(i + 1) * ROW + 1] - dabs[i * ROW + 1]];
    if (ax * bx + ay * by < 0.35 * Math.hypot(ax, ay) * Math.hypot(bx, by)) { piece(dabs, start, i, sink, !!flat?.start && start === from, false); start = i; }
  }
  piece(dabs, start, to, sink, !!flat?.start && start === from, !!flat?.end);
}
function piece(dabs: Dabs, from: number, to: number, sink: Sink, flatStart: boolean, flatEnd: boolean) {
  // Nothing to cut across in a dot.
  if (from === to) flatStart = flatEnd = false;
  const points: number[] = [], right: number[] = [];
  let dx = 1, dy = 0, first: [number, number] | null = null;
  for (let i = from; i <= to; i++) {
    const at = i * ROW, square = i === from ? flatStart : i === to && flatEnd;
    let a = Math.max(from, i - 1) * ROW, b = Math.min(to, i + 1) * ROW;
    // Cut across the way it goes there, not across the hand's first tremble.
    if (square) while (Math.hypot(dabs[b] - dabs[a], dabs[b + 1] - dabs[a + 1]) < dabs[at + 2] && (i === from ? b < to * ROW : a > from * ROW)) { if (i === from) b += ROW; else a -= ROW; }
    const wx = dabs[b] - dabs[a], wy = dabs[b + 1] - dabs[a + 1], length = Math.hypot(wx, wy);
    if (length > 1e-6) { dx = wx / length; dy = wy / length; first ??= [dx, dy]; }
    const x = dabs[at], y = dabs[at + 1], r = dabs[at + 2];
    for (const [side, s] of [[points, 1], [right, -1]] as const) {
      const px = x - dy * r * s, py = y + dx * r * s, n = side.length;
      // On the inside of a tight bend the edge would run back over itself.
      if (n && i < to && (px - side[n - 2]) * dx + (py - side[n - 1]) * dy <= 0) continue;
      side.push(px, py);
      // Twice, so the curves through the middles come to the corner.
      if (square) side.push(px, py);
    }
  }
  const cap = (row: number, ux: number, uy: number) => {
    const at = row * ROW, r = dabs[at + 2];
    for (let k = 1; k < 6; k++) {
      const a = (Math.PI * k) / 6, c = Math.cos(a), s = Math.sin(a);
      points.push(dabs[at] + (-uy * c + ux * s) * r, dabs[at + 1] + (ux * c + uy * s) * r);
    }
  };
  if (!flatEnd) cap(to, dx, dy);
  for (let i = right.length - 2; i >= 0; i -= 2) points.push(right[i], right[i + 1]);
  if (!flatStart) cap(from, -(first ?? [1, 0])[0], -(first ?? [1, 0])[1]);
  const n = points.length;
  sink.moveTo((points[n - 2] + points[0]) / 2, (points[n - 1] + points[1]) / 2);
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    sink.quadraticCurveTo(points[i], points[i + 1], (points[i] + points[j]) / 2, (points[i + 1] + points[j + 1]) / 2);
  }
  sink.closePath();
}

/** Rows `from` to `to`, a call for each stretch of one darkness (they share the dab where they meet). */
export function eachLevel(dabs: Dabs, from: number, to: number, run: (level: number, from: number, to: number) => void) {
  let start = from;
  for (let i = from + 1; i <= to; i++) {
    if (dabs[i * ROW + 3] === dabs[start * ROW + 3]) continue;
    run(dabs[start * ROW + 3], start, i);
    start = i;
  }
  if (from <= to) run(dabs[start * ROW + 3], start, to);
}
export const rows = (dabs: Dabs) => dabs.length / ROW;

/** The outline as the text of an SVG path, moved by (dx, dy); `flat`: its ends are cut off straight. */
export function svgPath(dabs: Dabs, dx = 0, dy = 0, flat = false): string {
  let text = "";
  const n = (value: number) => Math.round(value * 100) / 100;
  outline(dabs, 0, rows(dabs) - 1, {
    moveTo: (x, y) => { text += `M${n(x + dx)} ${n(y + dy)}`; },
    quadraticCurveTo: (a, b, x, y) => { text += `Q${n(a + dx)} ${n(b + dy)} ${n(x + dx)} ${n(y + dy)}`; },
    closePath: () => { text += "Z"; },
  }, { start: flat, end: flat });
  return text;
}
