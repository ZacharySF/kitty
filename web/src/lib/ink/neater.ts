/**
 * Only neater: the lines of what was written run level, signs of a kind get one height and stand on their line, and the
 * hand's tremble goes. Nothing is read and nothing becomes print. What belongs together moves as one piece: a fraction with
 * all of its parts, a matrix in its brackets, an exponent with its base, a limit with its sum. A drawing stays where it is.
 */
import { hold } from "./held.ts";
import { boxIn } from "./boxes.ts";
import { far, fractionAt, heightOf, isLevel, isRoot, isStraight, lineOnPage, markOf, median, type Mark } from "./marks.ts";
import { STRIDE, type Samples } from "./samples.ts";
import type { XY } from "./shapes.ts";
import { finishStroke, inkElement, isStroke, type CanvasElement } from "../notesCanvas.ts";

/** Where a point goes: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];
const through = ([a, b, c, d, e, f]: Matrix, x: number, y: number): XY => [a * x + c * y + e, b * x + d * y + f];
/** First `p`, then `q`. */
const then = (p: Matrix, q: Matrix): Matrix => [q[0] * p[0] + q[2] * p[1], q[1] * p[0] + q[3] * p[1], q[0] * p[2] + q[2] * p[3], q[1] * p[2] + q[3] * p[3], q[0] * p[4] + q[2] * p[5] + q[4], q[1] * p[4] + q[3] * p[5] + q[5]];
/** `part` (0…1) of the way there. */
export const partly = (m: Matrix, part: number): Matrix => m.map((value, i) => SAME[i] + (value - SAME[i]) * part) as unknown as Matrix;

export type Stroke = Mark & { id: string };
/** One sign, or several strokes that keep their places to each other. */
type Unit = Mark & { of: Stroke[]; whole: boolean };
const unitOf = (of: Stroke[], whole = false): Unit => ({ ...markOf(of.flatMap((mark) => mark.line)), of, whole });

/** A sign this far from the height of its kind is another kind. */
const ALIKE = 1.25;

/** What is no writing: big shapes, axes, long lines and arrows, and whatever stands within them. */
function drawings(marks: Stroke[], tall: number): Set<Stroke> {
  const out = new Set<Stroke>(), rooms: Mark[] = [];
  // A tall letter among small ones is no shape.
  tall = Math.max(tall, 0.6 * median(marks.map((mark) => mark.h), 0.85));
  for (const mark of marks) {
    if (isRoot(mark, tall)) continue;
    const long = Math.max(mark.w, mark.h), level = isLevel(mark);
    if (long > 2 * tall && boxIn([mark.line], 0.1)) { out.add(mark); continue; }
    const broad = mark.h > 3 * tall && mark.w > 2 * tall, line = isStraight(mark) && !level && long > 3.4 * tall && mark.w > 0.4 * mark.h;
    // A closed curve larger than any sign: a circle around something, a body in a sketch.
    const ring = mark.h > 2.4 * tall && mark.w > 1.6 * tall && far(mark.line[0], mark.line[mark.line.length - 1]) < 0.25 * long;
    if (broad || line || ring) { out.add(mark); rooms.push(mark); }
  }
  // Axes: a long level line that a long upright one meets.
  for (const level of marks) if (isLevel(level) && level.w > 4 * tall) for (const post of marks) {
    if (post === level || post.h < 3 * tall || post.w > 0.4 * post.h || !isStraight(post) || post.cx < level.l - 0.4 * tall || post.cx > level.r + 0.4 * tall || post.t > level.b || post.b < level.t) continue;
    out.add(level); out.add(post); rooms.push(markOf([...level.line, ...post.line]));
  }
  const edge = 0.3 * tall;
  if (rooms.length) for (const mark of marks) if (rooms.some((room) => mark.cx > room.l - edge && mark.cx < room.r + edge && mark.cy > room.t - edge && mark.cy < room.b + edge)) out.add(mark);
  return out;
}

/** Fractions with their parts and brackets with their rows, each as one piece; everything else a stroke by itself. */
function pieces(marks: Stroke[], tall: number): Unit[] {
  const group = new Map<Stroke, Stroke>(marks.map((mark) => [mark, mark]));
  const top = (mark: Stroke): Stroke => { let at = mark; while (group.get(at) !== at) at = group.get(at)!; return at; };
  const tie = (all: Stroke[]) => { for (const mark of all) group.set(top(mark), top(all[0])); };
  for (const bar of marks) { const parts = fractionAt(bar, marks, tall); if (parts) tie([bar, ...parts]); }
  for (const root of marks) if (isRoot(root, tall)) tie([root, ...marks.filter((mark) => mark.cx > root.l && mark.cx < root.r + 0.1 * tall && mark.cy > root.t - 0.6 * tall && mark.cy < root.b + 0.3 * tall)]);
  const posts = marks.filter((mark) => mark.h > 1.9 * tall && mark.w < 0.5 * mark.h).sort((a, b) => a.l - b.l);
  posts.forEach((left, i) => {
    const right = posts.slice(i + 1).find((post) => post.l > left.r && Math.min(left.b, post.b) - Math.max(left.t, post.t) > 0.7 * Math.min(left.h, post.h));
    const between = right ? marks.filter((mark) => mark.cx > left.cx && mark.cx < right.cx && mark.cy > left.t && mark.cy < left.b && mark !== left && mark !== right) : [];
    // More than one row in them: they are no brackets around a part of the line.
    if (right && between.length && rows(between, heightOf(between)) > 1) tie([left, right, ...between]);
  });
  const found = new Map<Stroke, Stroke[]>();
  for (const mark of marks) { const key = top(mark), all = found.get(key); if (all) all.push(mark); else found.set(key, [mark]); }
  return [...found.values()].map((of) => unitOf(of, of.length > 1));
}
function rows(marks: Mark[], tall: number): number {
  let count = 0, end = -Infinity;
  for (const { t, b } of [...marks].filter((mark) => mark.h > 0.3 * tall).sort((p, q) => p.t - q.t)) { if (t > end) count++; end = Math.max(end, b); }
  return count;
}

type Line = { units: Unit[]; t: number; b: number };
/** Lines of writing. A piece belongs to the line at whose height it stands, as that is right beside it: a line may climb. */
function linesOf(units: Unit[], tall: number): Line[] {
  const lines: Line[] = [];
  const reach = (a: Mark, b: Mark) => Math.max(0, a.l - b.r, b.l - a.r);
  for (const unit of units) {
    let best: Line | null = null, most = 0;
    for (const line of lines) {
      if (unit.t > line.b + tall || unit.b < line.t - tall) continue;
      const near = line.units.map((other) => ({ other, gap: reach(unit, other) })).filter(({ gap }) => gap < 4 * tall).sort((a, b) => a.gap - b.gap).slice(0, 3).map(({ other }) => other);
      if (!near.length) continue;
      const signs = near.filter((other) => other.h > 0.4 * tall), beside = signs.length ? signs : near, t = Math.min(...beside.map((other) => other.t)), b = Math.max(...beside.map((other) => other.b));
      const small = unit.h < 0.45 * tall, shared = (Math.min(b, unit.b) - Math.max(t, unit.t)) / Math.max(1, Math.min(b - t, unit.h));
      const fits = small ? (unit.cy > t - 0.45 * tall && unit.cy < b + 0.35 * tall ? 1 - Math.abs(unit.cy - (t + b) / 2) / (4 * tall) : 0) : shared > 0.3 ? shared : 0;
      if (fits > most) { most = fits; best = line; }
    }
    if (!best) { lines.push({ units: [unit], t: unit.t, b: unit.b }); continue; }
    best.units.push(unit);
    best.t = Math.min(best.t, unit.t);
    best.b = Math.max(best.b, unit.b);
  }
  return lines;
}
/** Strokes over one another are one sign: the dot of an i, the bars of an E, the two of an equals sign. */
function signsOf(units: Unit[], tall: number): Unit[] {
  const out: Unit[] = [];
  for (const unit of [...units].sort((a, b) => a.l - b.l)) {
    const last = out[out.length - 1], shared = last ? Math.min(last.r, unit.r) - Math.max(last.l, unit.l) : -1;
    if (last && !last.whole && !unit.whole && shared > 0.35 * Math.min(last.w, unit.w) - 1 && Math.max(last.r, unit.r) - Math.min(last.l, unit.l) < 3 * tall) out[out.length - 1] = unitOf([...last.of, ...unit.of]);
    else out.push(unit);
  }
  return out;
}
/**
 * How a line leans, in radians: the way in which most feet stand on one line, near to it. A tail that hangs or a sign that
 * stands high has no say, and a few signs do not make a steep line: it is level unless that is clearly better.
 */
function leanOf(feet: XY[], bars: Mark[], tall: number): number {
  const [mx, my] = [median(feet.map((p) => p[0])), median(feet.map((p) => p[1]))], near = 0.18 * tall;
  // The bars of fractions, equals signs and the like lean as the line does, more or less.
  const leans = bars.map(({ line: [a], line }) => { const z = line[line.length - 1]; return Math.atan((z[1] - a[1]) / (z[0] - a[0] || 1)); });
  const agree = (lean: number) => {
    const at = feet.map(([x, y]) => y - my - Math.tan(lean) * (x - mx));
    return Math.max(...at.map((foot) => at.reduce((all, other) => all + 1 / (1 + ((other - foot) / near) ** 2), 0))) + 0.5 * leans.reduce((all, own) => all + 1 / (1 + ((own - lean) / 0.05) ** 2), 0);
  };
  let best = 0, most = agree(0) + 0.5;
  for (let i = -26; i <= 26; i++) { const lean = i / 100, found = agree(lean) - (2 + 16 / feet.length) * Math.abs(lean); if (found > most) { most = found; best = lean; } }
  if (!best) return 0;
  for (const step of [0.005, 0.0025, 0.00125]) for (const lean of [best - step, best + step]) if (agree(lean) > agree(best)) best = lean;
  return best;
}

/** How far the heights are from the one or two that a hand writes in, small letters and tall ones. */
function spread(logs: number[]): number {
  const all = [...logs].sort((a, b) => a - b), sums = [0];
  for (const value of all) sums.push(sums[sums.length - 1] + value);
  const off = (from: number, to: number) => { const middle = (from + to) >> 1; return all[middle] * (middle - from) - (sums[middle] - sums[from]) + (sums[to] - sums[middle]) - all[middle] * (to - middle); };
  let least = off(0, all.length);
  for (let i = 2; i < all.length - 1; i++) if (all[i] - all[i - 1] > 0.1) least = Math.min(least, off(0, i) + off(i, all.length));
  return least;
}
/** How much the writing grows over the line (as a logarithm), where that explains its heights far better than a careless hand does. */
function growthOf(signs: { x: number; h: number }[], left: number, wide: number): number {
  if (signs.length < 6) return 0;
  const by = (growth: number) => spread(signs.map(({ x, h }) => Math.log(h) - growth * ((x - left) / wide - 0.5))), flat = by(0);
  let best = 0, least = flat;
  for (let growth = -0.8; growth <= 0.801; growth += 0.04) { const cost = by(growth); if (cost < least) { least = cost; best = growth; } }
  return Math.abs(best) > 0.12 && least < 0.6 * flat ? best : 0;
}

/** How a line is levelled and evened: for each of its pieces the way its points go; null for what is no line. */
function evened(units: Unit[], tall: number): Map<Stroke, Matrix> | null {
  const signs = signsOf(units, tall), whole = markOf(signs.flatMap((sign) => sign.line));
  if (signs.length < 3 || whole.w < 1.6 * tall) return null;
  const plain = signs.filter((sign) => !sign.whole && sign.h > 0.5 * tall && sign.h < 3.6 * tall), feet = plain.map((sign): XY => [sign.cx, sign.b]);
  if (plain.length < 2) return null;
  // 1. Its feet go onto a level line.
  const span = Math.max(...feet.map((p) => p[0])) - Math.min(...feet.map((p) => p[0])), angle = span > 3 * tall ? leanOf(feet, units.flatMap((unit) => unit.of).filter((mark) => mark.w > 0.4 * tall && isLevel(mark)), tall) : 0;
  const [c, s] = [Math.cos(-angle), Math.sin(-angle)], [px, py] = [whole.cx, whole.cy];
  const turn: Matrix = Math.abs(angle) < 0.004 ? SAME : [c, s, -s, c, px - c * px + s * py, py - s * px - c * py];
  const turned = signs.map((sign) => ({ sign, ...markOf(sign.line.map(([x, y]) => through(turn, x, y))) }));
  const large = turned.filter(({ sign }) => plain.includes(sign)), foot = median(large.map((one) => one.b));
  const stands = (one: Mark) => Math.abs(one.b - foot) < 0.24 * tall, standing = large.filter(stands);
  if (standing.length < 2) return new Map(units.flatMap((unit) => unit.of.map((mark): [Stroke, Matrix] => [mark, turn])));
  // 2. Where the writing grew or shrank along the line, it comes back to its middle size.
  const left = Math.min(...turned.map((one) => one.l)), wide = Math.max(...turned.map((one) => one.r)) - left, grows = growthOf(standing.map((one) => ({ x: one.cx, h: one.h })), left, wide);
  const by = (x: number) => Math.exp(-grows * ((x - left) / wide - 0.5));
  // 3. Small letters get one height, and tall ones.
  const heights = standing.map((one) => one.h * by(one.cx)).sort((a, b) => a - b);
  let gap = 0, between = 0;
  for (let i = 1; i < heights.length; i++) if (heights[i] / heights[i - 1] > gap) { gap = heights[i] / heights[i - 1]; between = Math.sqrt(heights[i] * heights[i - 1]); }
  const kinds = gap > 1.2 ? [median(heights.filter((h) => h < between)), median(heights.filter((h) => h >= between))] : [median(heights)];
  const own = (h: number) => { const kind = kinds.reduce((a, b) => (Math.abs(Math.log(b / h)) < Math.abs(Math.log(a / h)) ? b : a)), k = kind / h; return k < ALIKE && k > 1 / ALIKE ? k : 1; };
  // Never broader than it was: something may stand to its right.
  const steps = 64, sum = Array.from({ length: steps + 1 }, () => 0);
  for (let i = 1; i <= steps; i++) sum[i] = sum[i - 1] + (by(left + (wide * (i - 0.5)) / steps) * wide) / steps;
  const shrink = Math.min(1, wide / sum[steps]), across = (x: number) => { const at = Math.max(0, Math.min(steps, ((x - left) / Math.max(1, wide)) * steps)), i = Math.min(steps - 1, Math.floor(at)); return left + (sum[i] + (sum[i + 1] - sum[i]) * (at - i)) * shrink; };
  const ways = new Map<Stroke, Matrix>(), put = (sign: Unit, way: Matrix) => { for (const mark of sign.of) ways.set(mark, then(turn, way)); };
  let base: { way: Matrix; one: Mark } | null = null;
  turned.forEach((one, i) => {
    const { sign } = one;
    // 4. An exponent or an index goes with the sign it hangs on.
    const hangs = !sign.whole && sign.h < 0.85 * tall && base && one.l - base.one.r < 0.9 * tall && (one.b < foot - 0.5 * tall || one.t > foot - 0.3 * tall);
    if (hangs) return put(sign, base!.way);
    const sits = standing.includes(one), k = by(one.cx) * shrink * (sits ? own(one.h * by(one.cx)) : 1);
    let down = foot - one.b;
    if (!sits) {
      // What does not stand on the line goes as far as its neighbours that do.
      const beside = [turned.slice(0, i).reverse(), turned.slice(i + 1)].flatMap((side) => side.filter((other) => standing.includes(other)).slice(0, 1));
      down = beside.length ? beside.reduce((all, other) => all + foot - other.b, 0) / beside.length : 0;
    }
    const x = across(one.cx), way: Matrix = [k, 0, 0, k, x - k * one.cx, foot - k * foot + down * k];
    put(sign, way);
    if (!sign.whole && sign.h > 0.5 * tall) base = { way, one };
  });
  return ways;
}

/** Looked at again once it is evened: what is even by then stays, so that a second time changes nothing. */
const TIMES = 4;
/** Where every stroke goes, by its id. `elements` in the order they were written; what stays as it is, is not among them. */
export function neaten(elements: readonly CanvasElement[]): Map<string, Matrix> {
  const out = new Map<string, Matrix>();
  let marks = elements.filter((e) => e.kind === "pen" && !e.by).map((e): Stroke => ({ ...markOf(lineOnPage(e)), id: e.id }));
  const before = new Map(marks.map((mark) => [mark.id, mark]));
  for (let time = 0; time < TIMES && marks.length; time++) {
    const ways = once(marks);
    let most = 0;
    marks = marks.map((mark) => {
      const way = ways.get(mark.id);
      if (!way) return mark;
      out.set(mark.id, then(out.get(mark.id) ?? SAME, way));
      const next = { ...markOf(mark.line.map(([x, y]) => through(way, x, y))), id: mark.id };
      most = Math.max(most, Math.abs(next.l - mark.l), Math.abs(next.t - mark.t), Math.abs(next.r - mark.r), Math.abs(next.b - mark.b));
      return next;
    });
    if (most < 0.5) break;
  }
  // A marker's band goes with the words it lies behind.
  for (const band of elements) {
    if (band.kind !== "highlighter") continue;
    const under = [...out].flatMap(([id, way]) => { const { cx, cy, h } = before.get(id)!; return cx > band.x && cx < band.x + band.w && Math.abs(cy - band.y - band.h / 2) < Math.max(band.width, h) ? [{ x: through(way, cx, cy)[0] - cx, y: through(way, cx, cy)[1] - cy }] : []; });
    if (under.length) out.set(band.id, [1, 0, 0, 1, median(under.map((by) => by.x)), median(under.map((by) => by.y))]);
  }
  return out;
}
type Block = Line & { room: Mark; size: number; ways: Map<Stroke, Matrix>; on?: Block };
/** The lines of what was written, each with its own size; `on`: a short row that belongs to another line's sign. */
function blocksOf(written: Stroke[], tall: number): Block[] {
  const blocks = linesOf(pieces(written, tall), tall).map((line): Block => { const room = markOf(line.units.flatMap((unit) => unit.line)); return { ...line, room, size: heightOf(line.units.flatMap((unit) => unit.of)), ways: new Map() }; });
  // A short row right over or under a large sign belongs to it: the limits of a sum, what is written small under a word.
  for (const small of blocks) {
    let near = 0.8 * tall;
    for (const block of blocks) {
      if (block === small || block.on || block.units.length < small.units.length || block.room.w < 1.3 * small.room.w) continue;
      for (const unit of block.units) {
        const gap = Math.max(small.room.t - unit.b, unit.t - small.room.b);
        if (gap < near && (unit.h > 1.35 * small.size || small.units.length < 3) && small.room.cx > unit.l - 0.9 * tall && small.room.cx < unit.r + 0.9 * tall) { near = gap; small.on = block; }
      }
    }
  }
  return blocks;
}
/** The lines of writing, each by its strokes: a sum with its limits is one, a drawing is none. A row as long and high as a line is one of its own, however near. */
export function writtenLines(all: Stroke[]): Stroke[][] {
  const tall = heightOf(all), still = drawings(all, tall), blocks = blocksOf(all.filter((mark) => !still.has(mark)), tall);
  for (const block of blocks) if (block.on && block.units.length > 6 && block.size > 0.75 * block.on.size) block.on = undefined;
  return blocks.filter((block) => !block.on).map((block) => [block, ...blocks.filter((other) => other.on === block)].flatMap(({ units }) => units.flatMap((unit) => unit.of)));
}
function once(all: Stroke[]): Map<string, Matrix> {
  const out = new Map<string, Matrix>();
  const tall = heightOf(all), still = drawings(all, tall), written = all.filter((mark) => !still.has(mark));
  if (!written.length) return out;
  const blocks = blocksOf(written, tall);
  for (const block of blocks) if (!block.on) block.ways = evened(block.units, block.size > 0.5 * tall ? Math.max(block.size, 0.6 * tall) : tall) ?? new Map();
  for (const block of blocks) if (block.on) {
    const host = block.on.units.reduce((a, b) => (apart(b, block.room) < apart(a, block.room) ? b : a)), way = block.on.ways.get(host.of[0]);
    if (way) for (const unit of block.units) for (const mark of unit.of) block.ways.set(mark, way);
  }
  // Lines that begin nearly under one another begin under one another.
  const placed = blocks.filter((block) => !block.on && block.ways.size > 2).map((block) => ({ block, left: Math.min(...[...block.ways].map(([mark, way]) => markOf(mark.line.map(([x, y]) => through(way, x, y))).l)) })).sort((a, b) => a.left - b.left);
  let edge = -Infinity, before: Block | null = null;
  for (const { block, left } of placed) {
    const by = before && left - edge < 0.9 * tall ? edge - left : 0;
    if (!by) { edge = left; before = block; continue; }
    for (const part of [block, ...blocks.filter((other) => other.on === block)]) for (const [mark, way] of part.ways) part.ways.set(mark, then(way, [1, 0, 0, 1, by, 0]));
  }
  // What is no line of writing keeps its place, and only loses its tremble.
  for (const { units, ways } of blocks) for (const mark of units.flatMap((unit) => unit.of)) out.set(mark.id, ways.get(mark) ?? SAME);
  return out;
}
const apart = (a: Mark, b: Mark) => Math.max(0, a.l - b.r, b.l - a.r) + Math.max(0, a.t - b.b, b.t - a.b);

/** The hand's tremble leaves the line, its corners and loops stay: each point goes to the middle of those a little before and after it, never far. `tall`: how high the hand writes. */
export function calmed(samples: Samples, tall: number): Samples {
  const count = samples.length / STRIDE, out = samples.slice(), reach = 0.1 * tall, most = 0.03 * tall;
  if (count < 5) return out;
  const way = new Float32Array(count);
  for (let i = 1; i < count; i++) way[i] = way[i - 1] + Math.hypot(samples[i * STRIDE] - samples[(i - 1) * STRIDE], samples[i * STRIDE + 1] - samples[(i - 1) * STRIDE + 1]);
  for (let i = 1; i < count - 1; i++) {
    // As far to either side, so an end is not drawn in.
    const room = Math.min(reach, way[i], way[count - 1] - way[i]);
    let x = 0, y = 0, all = 0;
    for (const step of [-1, 1]) for (let j = i; j >= 0 && j < count && Math.abs(way[j] - way[i]) <= room; j += step) { const weight = (1 - Math.abs(way[j] - way[i]) / (room + 1e-6)) * (j === i ? 0.5 : 1); x += samples[j * STRIDE] * weight; y += samples[j * STRIDE + 1] * weight; all += weight; }
    if (!all) continue;
    const dx = x / all - samples[i * STRIDE], dy = y / all - samples[i * STRIDE + 1], d = Math.hypot(dx, dy), k = d > most ? most / d : 1;
    out[i * STRIDE] += dx * k;
    out[i * STRIDE + 1] += dy * k;
  }
  return out;
}

/** The stroke `part` (0…1) of the way to where it is neater. */
export function neatened(e: CanvasElement, way: Matrix, tall: number, part = 1): CanvasElement {
  const m = partly(way, part), { id, x, y, points, ink, w: _w, h: _h, ...rest } = e;
  if (!ink) return finishStroke({ ...e, x: 0, y: 0, points: (points ?? []).map(([px, py, press]) => [...through(m, px + x, py + y), press]) });
  const { samples, scale } = hold(ink), calm = e.kind === "pen" ? calmed(samples, tall) : samples, out = samples.slice();
  for (let i = 0; i < out.length; i += STRIDE) [out[i], out[i + 1]] = through(m, x + samples[i] + (calm[i] - samples[i]) * part, y + samples[i + 1] + (calm[i + 1] - samples[i + 1]) * part);
  const [ox, oy] = [out[0], out[1]];
  for (let i = 0; i < out.length; i += STRIDE) { out[i] -= ox; out[i + 1] -= oy; }
  return inkElement({ id, ...rest }, [ox, oy, 1], out, scale / 100);
}
/** All of them neater at once. */
export function neat(elements: readonly CanvasElement[], ways: Map<string, Matrix>): Map<string, CanvasElement> {
  const tall = heightOf(elements.filter((e) => e.kind === "pen").map((e) => markOf(lineOnPage(e))));
  return new Map(elements.filter(isStroke).flatMap((e) => { const way = ways.get(e.id); return way ? [[e.id, neatened(e, way, tall)] as const] : []; }));
}
