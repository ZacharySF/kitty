/**
 * What a hand meant to draw: a line, an arrow, an ellipse, a rectangle or a triangle, drawn clean. Asked when the pen rests
 * at the end of a stroke; what is none of these stays as it was written.
 */
import { STRIDE, countOf, type Samples } from "./samples.ts";

export type XY = [x: number, y: number];
export type ShapeKind = "line" | "arrow" | "ellipse" | "rectangle" | "triangle";
/** The points it goes through: corners, or for an ellipse its centre and the ends of its two half axes. */
export type Clean = { kind: ShapeKind; at: XY[] };

const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toLine = (p: XY, a: XY, b: XY) => { const d = far(a, b); return d ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / d : far(p, a); };
const toSegment = (p: XY, a: XY, b: XY) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = dx * dx + dy * dy, t = d ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const lengthOf = (line: XY[]) => line.reduce((all, p, i) => all + (i ? far(line[i - 1], p) : 0), 0);

/** `n` points evenly along the line. */
function even(line: XY[], n: number): XY[] {
  const step = lengthOf(line) / (n - 1), out: XY[] = [line[0]];
  let left = step;
  for (let i = 1; i < line.length; i++) {
    let a = line[i - 1];
    const b = line[i];
    let d = far(a, b);
    while (d >= left && out.length < n - 1) {
      a = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d];
      out.push(a);
      d = far(a, b);
      left = step;
    }
    left -= d;
  }
  out.push(line[line.length - 1]);
  return out;
}
/** The corners of a line: the points it cannot do without, within `slack`. */
function corners(line: XY[], slack: number): number[] {
  const keep = new Set([0, line.length - 1]), spans: [number, number][] = [[0, line.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    let at = -1, most = slack;
    for (let i = a + 1; i < b; i++) { const d = toSegment(line[i], line[a], line[b]); if (d > most) { most = d; at = i; } }
    if (at > 0) { keep.add(at); spans.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b);
}
/** Level or upright when it nearly is. */
function straighten(a: XY, b: XY): XY {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), quarter = Math.PI / 2, near = Math.round(angle / quarter) * quarter;
  if (Math.abs(angle - near) > 0.06) return b;
  return Math.abs(Math.cos(near)) > 0.5 ? [b[0], a[1]] : [a[0], b[1]];
}
const middle = (points: XY[]): XY => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];

/** `fine`: a screen pixel in the units of the samples. */
export function shapeIn(samples: Samples, fine: number): Clean | null {
  const raw: XY[] = Array.from({ length: countOf(samples) }, (_, i) => [samples[i * STRIDE], samples[i * STRIDE + 1]]);
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]), size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (raw.length < 4 || size < 24 * fine) return null;
  const line = even(raw, 96), long = lengthOf(line), [first, last] = [line[0], line[line.length - 1]], chord = far(first, last);
  if (chord > 0.9 * long && Math.max(...line.map((p) => toLine(p, first, last))) < 0.07 * chord) return { kind: "line", at: [first, straighten(first, last)] };
  if (chord > 0.22 * long || chord > 0.45 * size) return arrowIn(line, size);
  return roundOrCornered(line, size);
}
/** One stroke: the shaft, then its head on either side of the tip. */
function arrowIn(line: XY[], size: number): Clean | null {
  const at = corners(line, 0.045 * size).map((i) => line[i]), [tail, tip] = at;
  const shaft = far(tail, tip), head = at.slice(2);
  if (at.length < 4 || at.length > 6 || shaft < 0.6 * size || head.some((p) => far(p, tip) > 0.5 * shaft)) return null;
  // The barbs point back, one to each side.
  const [dx, dy] = [(tip[0] - tail[0]) / shaft, (tip[1] - tail[1]) / shaft], barbs = head.filter((p) => far(p, tip) > 0.07 * shaft);
  const sides = barbs.map((p) => ({ back: (p[0] - tip[0]) * dx + (p[1] - tip[1]) * dy, side: (p[0] - tip[0]) * -dy + (p[1] - tip[1]) * dx }));
  if (!barbs.length || sides.some(({ back }) => back > 0.05 * shaft) || !(sides.some(({ side }) => side > 0) && sides.some(({ side }) => side < 0))) return null;
  return { kind: "arrow", at: [tail, straighten(tail, tip)] };
}
function roundOrCornered(line: XY[], size: number): Clean | null {
  // An ellipse about its middle: along the axes the points spread in.
  const evenly = line.slice(0, -1), [cx, cy] = middle(evenly);
  let xx = 0, yy = 0, xy = 0;
  for (const [x, y] of evenly) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
  let turn = 0.5 * Math.atan2(2 * xy, xx - yy);
  const spread = Math.hypot(xx - yy, 2 * xy) / (xx + yy), upright = Math.round(turn / (Math.PI / 2)) * (Math.PI / 2);
  if (spread < 0.12 || Math.abs(turn - upright) < 0.16) turn = upright;
  const [c, s] = [Math.cos(turn), Math.sin(turn)], own = evenly.map(([x, y]): XY => [(x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c]);
  let a = (Math.max(...own.map((p) => p[0])) - Math.min(...own.map((p) => p[0]))) / 2, b = (Math.max(...own.map((p) => p[1])) - Math.min(...own.map((p) => p[1]))) / 2;
  if (Math.abs(a - b) < 0.13 * Math.max(a, b)) a = b = (a + b) / 2;
  const mx = (Math.max(...own.map((p) => p[0])) + Math.min(...own.map((p) => p[0]))) / 2, my = (Math.max(...own.map((p) => p[1])) + Math.min(...own.map((p) => p[1]))) / 2;
  const off = own.reduce((all, [x, y]) => all + Math.abs(Math.hypot((x - mx) / a, (y - my) / b) - 1), 0) / own.length;
  // Its corners, found from where it is farthest from its middle, so the start is none of its own.
  const start = evenly.reduce((best, p, i) => (far(p, [cx, cy]) > far(evenly[best], [cx, cy]) ? i : best), 0), ring = [...evenly.slice(start), ...evenly.slice(0, start + 1)];
  const at = corners(ring, 0.09 * size).slice(0, -1).map((i) => ring[i]);
  const cornered = at.length === 3 || at.length === 4 ? ring.reduce((all, p) => all + Math.min(...at.map((q, i) => toSegment(p, q, at[(i + 1) % at.length]))), 0) / ring.length / size : 1;
  // A round line lies off its corners' straight sides by far more than a hand trembles.
  if (at.length === 3 && cornered < 0.035) return { kind: "triangle", at };
  if (at.length === 4 && cornered < 0.035 && off > 0.055) return rectangle(at);
  if (off < 0.12) {
    const centre: XY = [cx + mx * c - my * s, cy + mx * s + my * c];
    return { kind: "ellipse", at: [centre, [centre[0] + a * c, centre[1] + a * s], [centre[0] - b * s, centre[1] + b * c]] };
  }
  return null;
}
function rectangle(at: XY[]): Clean | null {
  for (let i = 0; i < 4; i++) {
    const [p, q, r] = [at[(i + 3) % 4], at[i], at[(i + 1) % 4]], cos = ((p[0] - q[0]) * (r[0] - q[0]) + (p[1] - q[1]) * (r[1] - q[1])) / (far(p, q) * far(r, q));
    if (Math.abs(cos) > 0.36) return null;
  }
  const centre = middle(at);
  // The mean direction of its sides, a quarter turn apart.
  let sin = 0, cos = 0;
  for (let i = 0; i < 4; i++) { const [p, q] = [at[i], at[(i + 1) % 4]], angle = 4 * Math.atan2(q[1] - p[1], q[0] - p[0]), d = far(p, q); sin += d * Math.sin(angle); cos += d * Math.cos(angle); }
  let turn = Math.atan2(sin, cos) / 4;
  if (Math.abs(turn) < 0.14) turn = 0;
  const [c, s] = [Math.cos(turn), Math.sin(turn)], own = at.map(([x, y]): XY => [(x - centre[0]) * c + (y - centre[1]) * s, -(x - centre[0]) * s + (y - centre[1]) * c]);
  let w = own.reduce((all, p) => all + Math.abs(p[0]), 0) / 4, h = own.reduce((all, p) => all + Math.abs(p[1]), 0) / 4;
  if (Math.abs(w - h) < 0.08 * Math.max(w, h)) w = h = (w + h) / 2;
  return { kind: "rectangle", at: ([[-w, -h], [w, -h], [w, h], [-w, h]] as XY[]).map(([x, y]): XY => [centre[0] + x * c - y * s, centre[1] + x * s + y * c]) };
}

/** The shape after the pen that rests on it moved from `held` to `now`: a line follows with its end, the rest grows about its middle. */
export function pulled(shape: Clean, held: XY, now: XY): Clean {
  if (shape.kind === "line" || shape.kind === "arrow") return { ...shape, at: [shape.at[0], straighten(shape.at[0], [shape.at[1][0] + now[0] - held[0], shape.at[1][1] + now[1] - held[1]])] };
  const centre = shape.kind === "ellipse" ? shape.at[0] : middle(shape.at), k = Math.max(0.1, far(now, centre) / Math.max(1e-6, far(held, centre)));
  return { ...shape, at: shape.at.map(([x, y]): XY => [centre[0] + (x - centre[0]) * k, centre[1] + (y - centre[1]) * k]) };
}

/** How near a square's line what is drawn clean must come to catch on it, in the page's units. */
const CATCHES = 10;
/** The shape on the engineering pad: corners, centres and level lines go to the squares, `step` apart, that they nearly meet. `start`: where on the page its points are counted from. */
export function caught(shape: Clean, start: XY, step: number): Clean {
  const to = (value: number, axis: 0 | 1) => { const near = Math.round((value + start[axis]) / step) * step; return Math.abs(near - value - start[axis]) < CATCHES ? near - start[axis] : value; };
  // Both or neither: a corner that caught on one line only would lean.
  const corner = (p: XY): XY => { const near = p.map((value, axis) => Math.round((value + start[axis]) / step) * step - start[axis]) as XY; return far(p, near) < CATCHES ? near : p; };
  const { kind, at } = shape;
  if (kind === "line" || kind === "arrow") {
    const [a, b] = at, level = a[1] === b[1], upright = a[0] === b[0];
    const next: XY[] = level || upright ? at.map((p): XY => [to(p[0], 0), to(p[1], 1)]) : at.map(corner);
    return far(next[0], next[1]) ? { kind, at: next } : shape;
  }
  if (kind === "ellipse") {
    const centre = corner(at[0]), half = (p: XY): XY => { const d = far(p, at[0]), whole = Math.max(step / 2, (Math.round((2 * d) / step) * step) / 2), k = Math.abs(whole - d) < CATCHES / 2 ? whole / d : 1; return [centre[0] + (p[0] - at[0][0]) * k, centre[1] + (p[1] - at[0][1]) * k]; };
    return { kind, at: [centre, half(at[1]), half(at[2])] };
  }
  // A box that stands level keeps its right angles whichever sides catch; a turned one stays.
  const next = kind === "triangle" ? at.map(corner) : at[0][1] === at[1][1] ? at.map((p): XY => [to(p[0], 0), to(p[1], 1)]) : at;
  return next.every((p, i) => far(p, next[(i + 1) % next.length]) > 0) ? { kind, at: next } : shape;
}

/** A nearly straight stroke of the marker from its first to its last sample, level where it nearly is; null where it is not straight. */
export function straightened(samples: Samples, fine: number): Samples | null {
  const count = countOf(samples), last = samples.length - STRIDE, a: XY = [samples[0], samples[1]], b: XY = [samples[last], samples[last + 1]], d = far(a, b);
  if (d < 36 * fine) return null;
  let way = 0, sum = a[1];
  for (let i = STRIDE; i < samples.length; i += STRIDE) {
    const p: XY = [samples[i], samples[i + 1]];
    way += Math.hypot(p[0] - samples[i - STRIDE], p[1] - samples[i - STRIDE + 1]);
    sum += p[1];
    if (toLine(p, a, b) > Math.max(6 * fine, d * 0.08)) return null;
  }
  if (way > d * 1.15) return null;
  const out = Float32Array.from([...samples.subarray(0, STRIDE), ...samples.subarray(last)]);
  if (Math.abs(b[1] - a[1]) < d * 0.09) out[1] = out[STRIDE + 1] = sum / count;
  return out;
}
/** `samples` on their way onto the line from the first to the last of `line`: 0 where they were written, 1 on it. */
export function towards(samples: Samples, line: Samples, part: number): Samples {
  const out = samples.slice(), n = Math.max(1, countOf(samples) - 1);
  for (let i = 0; i <= n; i++) for (const axis of [0, 1]) {
    const at = i * STRIDE + axis, there = line[axis] + ((line[STRIDE + axis] - line[axis]) * i) / n;
    out[at] += (there - out[at]) * part;
  }
  return out;
}

/**
 * The shape as a pen would have drawn it, `press` hard all along. `width`: the line's, for the size of an arrow's head, which
 * is at `least` so many px. The pressure trembles by less than can be seen: one that never changes is taken for a mouse, whose lines run out at both ends.
 */
export function drawn(shape: Clean, press: number, width: number, fine: number, least = 14): Samples {
  const line: XY[] = [];
  const to = (a: XY, b: XY) => { const n = Math.max(1, Math.ceil(far(a, b) / (6 * fine))); for (let i = 0; i <= n; i++) line.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); };
  const { at } = shape;
  if (shape.kind === "ellipse") {
    const [centre, p, q] = at, n = Math.max(40, Math.min(240, Math.ceil((far(centre, p) + far(centre, q)) / (1.5 * fine))));
    for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI, [c, s] = [Math.cos(a), Math.sin(a)]; line.push([centre[0] + (p[0] - centre[0]) * c + (q[0] - centre[0]) * s, centre[1] + (p[1] - centre[1]) * c + (q[1] - centre[1]) * s]); }
  } else if (shape.kind === "line") to(at[0], at[1]);
  else if (shape.kind === "arrow") {
    const [tail, tip] = at, angle = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]), head = Math.min(far(tail, tip) * 0.4, Math.max(least * fine, width * 4.5));
    const barb = (turn: number): XY => [tip[0] - head * Math.cos(angle + turn), tip[1] - head * Math.sin(angle + turn)];
    to(tail, tip);
    to(tip, barb(0.5));
    to(barb(0.5), tip);
    to(tip, barb(-0.5));
  } else for (let i = 0; i < at.length; i++) to(at[i], at[(i + 1) % at.length]);
  return Float32Array.from(line.flatMap(([x, y], i) => [x, y, press + (i % 2) / 512, 0, 0, i * 12]));
}
