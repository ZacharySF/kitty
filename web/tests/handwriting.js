// Made-up handwriting for the tests that ask what stands on a page: signs drawn by hand here, as a hurried hand would,
// each a few strokes. Units: the line is y = 0, small letters reach up to -1, tall ones to -1.7, tails down to 0.7.
import { random } from "./inkStrokes.js";
import { inkElement } from "../src/lib/notesCanvas.ts";

const SIGNS = {
  a: [[[0.8, -0.8], [0.4, -1], [0, -0.5], [0.35, 0], [0.75, -0.4], [0.8, -1], [0.88, 0]]],
  b: [[[0, -1.7], [0, 0], [0.1, -0.7], [0.5, -1], [0.8, -0.5], [0.4, 0], [0, -0.1]]],
  c: [[[0.7, -0.85], [0.35, -1], [0, -0.5], [0.35, 0], [0.72, -0.15]]],
  d: [[[0.75, -0.8], [0.4, -1], [0, -0.5], [0.35, 0], [0.75, -0.4], [0.8, -1.7], [0.82, 0]]],
  e: [[[0.05, -0.5], [0.7, -0.55], [0.4, -1], [0, -0.5], [0.35, 0], [0.75, -0.15]]],
  f: [[[0.6, -1.5], [0.35, -1.7], [0.25, -1.2], [0.22, 0]], [[0, -0.95], [0.5, -0.98]]],
  g: [[[0.75, -0.8], [0.4, -1], [0, -0.5], [0.35, -0.1], [0.75, -0.5], [0.8, 0.4], [0.4, 0.7], [0.05, 0.5]]],
  h: [[[0, -1.7], [0, 0], [0.1, -0.6], [0.4, -1], [0.7, -0.6], [0.72, 0]]],
  i: [[[0.1, -1], [0.1, 0]], [[0.1, -1.4], [0.12, -1.38]]],
  k: [[[0, -1.7], [0, 0]], [[0.65, -1], [0.05, -0.5], [0.7, 0]]],
  l: [[[0.1, -1.7], [0.08, -0.2], [0.25, 0]]],
  m: [[[0, -1], [0, 0], [0.1, -0.7], [0.35, -1], [0.5, -0.6], [0.5, 0], [0.6, -0.7], [0.85, -1], [1, -0.6], [1.02, 0]]],
  n: [[[0, -1], [0, 0], [0.1, -0.7], [0.4, -1], [0.7, -0.6], [0.72, 0]]],
  o: [[[0.4, -1], [0, -0.5], [0.4, 0], [0.8, -0.5], [0.4, -1]]],
  r: [[[0, -1], [0, 0], [0.1, -0.7], [0.5, -1]]],
  s: [[[0.65, -0.9], [0.3, -1], [0.1, -0.7], [0.6, -0.35], [0.4, 0], [0, -0.1]]],
  t: [[[0.3, -1.6], [0.3, -0.2], [0.55, 0]], [[0, -1.05], [0.65, -1.08]]],
  u: [[[0, -1], [0.05, -0.2], [0.35, 0], [0.7, -0.3], [0.72, -1], [0.78, 0]]],
  v: [[[0, -1], [0.35, 0], [0.7, -1]]],
  w: [[[0, -1], [0.25, 0], [0.5, -0.8], [0.75, 0], [1, -1]]],
  x: [[[0, -1], [0.7, 0]], [[0.7, -1], [0, 0]]],
  y: [[[0, -1], [0.35, -0.2]], [[0.75, -1], [0.1, 0.7]]],
  A: [[[0, 0], [0.5, -1.7], [1, 0]], [[0.2, -0.6], [0.8, -0.62]]],
  C: [[[1, -1.4], [0.5, -1.7], [0, -0.85], [0.5, 0], [1, -0.3]]],
  E: [[[0, -1.7], [0, 0]], [[0, -1.68], [0.8, -1.7]], [[0, -0.9], [0.65, -0.92]], [[0, 0], [0.85, -0.03]]],
  F: [[[0, -1.7], [0, 0]], [[0, -1.68], [0.85, -1.72]], [[0, -0.9], [0.65, -0.93]]],
  G: [[[1, -1.4], [0.5, -1.7], [0, -0.85], [0.5, 0], [1, -0.4], [0.95, -0.8], [0.55, -0.8]]],
  H: [[[0, -1.7], [0, 0]], [[0.9, -1.7], [0.9, 0]], [[0, -0.85], [0.9, -0.88]]],
  L: [[[0, -1.7], [0, 0], [0.8, 0]]],
  M: [[[0, 0], [0.15, -1.7], [0.6, -0.5], [1.05, -1.7], [1.2, 0]]],
  P: [[[0, -1.7], [0, 0]], [[0, -1.65], [0.6, -1.7], [0.85, -1.25], [0.5, -0.8], [0, -0.8]]],
  R: [[[0, -1.7], [0, 0]], [[0, -1.65], [0.6, -1.7], [0.85, -1.25], [0.5, -0.8], [0.05, -0.8], [0.9, 0]]],
  S: [[[0.85, -1.5], [0.4, -1.7], [0.1, -1.25], [0.8, -0.5], [0.45, 0], [0, -0.2]]],
  T: [[[0.5, -1.7], [0.5, 0]], [[0, -1.68], [1, -1.72]]],
  U: [[[0, -1.7], [0.05, -0.4], [0.45, 0], [0.9, -0.4], [0.9, -1.7]]],
  Y: [[[0, -1.7], [0.45, -0.85], [0.9, -1.7]], [[0.45, -0.85], [0.45, 0]]],
  0: [[[0.4, -1.6], [0, -0.8], [0.4, 0], [0.8, -0.8], [0.4, -1.6]]],
  1: [[[0.1, -1.3], [0.3, -1.6], [0.3, 0]]],
  2: [[[0.05, -1.3], [0.4, -1.6], [0.75, -1.2], [0, 0], [0.85, -0.02]]],
  3: [[[0, -1.5], [0.5, -1.6], [0.65, -1.15], [0.25, -0.85], [0.75, -0.45], [0.4, 0], [0, -0.15]]],
  4: [[[0.5, -1.6], [0, -0.55], [0.85, -0.58]], [[0.6, -0.9], [0.6, 0]]],
  5: [[[0.1, -1.6], [0.05, -0.9], [0.5, -1], [0.75, -0.5], [0.4, 0], [0, -0.1]], [[0.1, -1.6], [0.75, -1.65]]],
  6: [[[0.65, -1.6], [0.1, -0.7], [0.3, 0], [0.75, -0.4], [0.4, -0.8], [0.1, -0.5]]],
  9: [[[0.7, -1.3], [0.35, -1.6], [0.05, -1.15], [0.4, -0.85], [0.7, -1.3], [0.6, 0]]],
  "=": [[[0, -0.8], [0.8, -0.84]], [[0, -0.4], [0.8, -0.44]]],
  "+": [[[0, -0.6], [0.85, -0.62]], [[0.42, -1.02], [0.44, -0.18]]],
  "-": [[[0, -0.6], [0.7, -0.63]]],
  "(": [[[0.35, -1.9], [0.05, -0.9], [0.35, 0.25]]],
  ")": [[[0, -1.9], [0.3, -0.9], [0, 0.25]]],
  "[": [[[0.35, -1.9], [0, -1.9], [0, 0.3], [0.35, 0.3]]],
  "]": [[[0, -1.9], [0.35, -1.9], [0.35, 0.3], [0, 0.3]]],
  "S∑": [[[1.3, -2], [0, -2.05], [0.7, -0.85], [0, 0.3], [1.35, 0.28]]],
  "∫": [[[1, -2.2], [0.75, -2.6], [0.5, -0.9], [0.25, 0.9], [0, 0.55]]],
  ".": [[[0, -0.02], [0.03, 0]]],
  ",": [[[0.05, -0.05], [0, 0.3]]],
};

let clock = 1_798_400_000_000;
/** A line through `corners` as a pen gives it: a sample every 7 ms or so, slower where it bends, never quite still. */
export function byHand(corners, { seed = 1, shake = 0.35, round = true, step = 4 } = {}) {
  const next = random(seed), at = (i, u) => {
    const [a, b, c, d] = [corners[Math.max(0, i - 1)], corners[i], corners[i + 1], corners[Math.min(corners.length - 1, i + 2)]];
    return [0, 1].map((k) => (round ? 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3) : b[k] + (c[k] - b[k]) * u));
  };
  const points = [];
  for (let i = 0; i + 1 < corners.length; i++) {
    const n = Math.max(2, Math.ceil(Math.hypot(corners[i + 1][0] - corners[i][0], corners[i + 1][1] - corners[i][1]) / step));
    for (let j = i ? 1 : 0; j <= n; j++) { const [x, y] = at(i, j / n); points.push([x + (next() - 0.5) * shake, y + (next() - 0.5) * shake]); }
  }
  return points;
}
/** A stroke as the page holds it. */
export function stroke(points, extra = {}) {
  const at = (clock += 180), samples = Float32Array.from(points.flatMap(([x, y], i) => [x, y, 0.4 + (i % 2) / 200, 0, 0, i * 7]));
  clock += points.length * 7;
  return inkElement({ id: `s${at}`, kind: "pen", nib: "even", layer: "default", color: "#f4f1fa", fill: "none", width: 3, at, ...extra }, [0, 0, 1], samples, 1);
}
/** The strokes of `text` on the line `y` from `x` on, small letters `size` high; `end` is where the pen would go on. */
export function write(text, x, y, size = 24, { seed = 7, tilt = 0, grow = 0, gap = 0.3, uneven = 0, extra = {} } = {}) {
  const out = [], next = random(seed), left = x, c = Math.cos(tilt), s = Math.sin(tilt);
  for (const sign of text) {
    if (sign === " ") { x += size * 0.8; continue; }
    const strokes = SIGNS[sign === "Σ" ? "S∑" : sign];
    if (!strokes) throw new Error(`no sign ${sign}`);
    const own = size * (1 + grow * ((x - left) / 600)) * (1 + (next() - 0.5) * uneven);
    for (const corners of strokes) out.push(stroke(byHand(corners.map(([u, v]) => {
      const px = x + u * own - left, py = v * own;
      return [left + px * c - py * s, y + px * s + py * c];
    }), { seed: Math.ceil(next() * 1e6), round: corners.length > 3 }), extra));
    x += (Math.max(...strokes.flat().map((p) => p[0])) + gap) * own;
  }
  return Object.assign(out, { end: x });
}
/** Straight lines from corner to corner, in one stroke. */
export const line = (...corners) => stroke(byHand(corners, { round: false, seed: corners.length * 31 + corners[0][0] }));
/** A box in one stroke whose sides do not quite meet. */
export const box = (l, t, r, b, { seed = 3, off = 4 } = {}) => {
  const next = random(seed), n = () => (next() - 0.5) * 2 * off;
  return stroke(byHand([[l + 3 + n(), t + n()], [r + n(), t + n()], [r + n(), b + n()], [l + n(), b + n()], [l + n(), t - 2 + n()]], { round: false, seed, shake: 0.8 }));
};
/** `over` above `under` with a bar between, its middle on the line of `y`; `end` as of `write`. */
export function fraction(over, under, x, y, size = 24, options = {}) {
  const a = write(over, 0, 0, size, options).end, b = write(under, 0, 0, size, options).end, wide = Math.max(a, b) + size * 0.4;
  return Object.assign([
    ...write(over, x + (wide - a) / 2, y - size * 1.05, size, options),
    line([x, y - size * 0.6], [x + wide, y - size * 0.64]),
    ...write(under, x + (wide - b) / 2, y + size * 1.55, size, options),
  ], { end: x + wide + size * 0.3 });
}
