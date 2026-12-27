// What the drawing tools make of ink (src/lib/ink): clean shapes, the precise eraser, striking out.
// node --experimental-strip-types --test tests/inkTools.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cut, scribble, strikes } from "../src/lib/ink/cut.ts";
import { drawn, pulled, shapeIn } from "../src/lib/ink/shapes.ts";
import { STRIDE, countOf } from "../src/lib/ink/samples.ts";
import { random, word } from "./inkStrokes.js";

/** A hand going through `points` at about 4 px a sample, trembling and a little off. */
function hand(points, { seed = 1, tremble = 1.5 } = {}) {
  const next = random(seed), rows = [];
  let wave = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) { wave = wave * 0.9 + (next() - 0.5) * tremble * 0.8; rows.push([a[0] + ((b[0] - a[0]) * k) / n + wave, a[1] + ((b[1] - a[1]) * k) / n + wave * 0.6, 0.4, 0, 0, rows.length * 8]); }
  }
  return Float32Array.from(rows.flat());
}
const round = (cx, cy, a, b, { from = -2, turns = 1.02, tilt = 0 } = {}) => Array.from({ length: 60 }, (_, i) => { const t = from + (i / 59) * turns * 2 * Math.PI, x = a * Math.cos(t), y = b * Math.sin(t); return [cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)]; });
const seeds = Array.from({ length: 12 }, (_, i) => i + 1);

test("a line, an arrow, a circle, a box and a triangle are known for what they are", () => {
  const drawings = {
    line: [[[0, 0], [300, 5]], [[0, 0], [40, 200]], [[200, 200], [0, 60]]],
    arrow: [[[0, 0], [220, 40], [185, 10], [220, 40], [180, 62]], [[300, 0], [100, 10], [135, -20], [100, 10], [138, 34]], [[0, 0], [10, 160], [-18, 130], [10, 160], [34, 128]]],
    rectangle: [[[0, 0], [200, 4], [203, 120], [2, 118], [1, 4]], [[50, 0], [0, 48], [80, 128], [130, 80], [52, 2]], [[0, 100], [0, 0], [90, 0], [92, 98], [4, 100]]],
    triangle: [[[0, 100], [80, 0], [160, 102], [4, 101]], [[0, 0], [200, 40], [40, 160], [2, 5]]],
    ellipse: [round(100, 100, 80, 80), round(100, 100, 130, 60), round(0, 0, 60, 110, { from: 1, turns: 0.97 }), round(0, 0, 120, 50, { tilt: 0.7 })],
  };
  for (const [kind, all] of Object.entries(drawings)) for (const [i, points] of all.entries()) for (const seed of seeds) {
    assert.equal(shapeIn(hand(points, { seed }), 1)?.kind, kind, `${kind} ${i}, hand ${seed}`);
  }
});

test("handwriting, a spiral and a tick stay as they were written", () => {
  for (const seed of seeds) {
    const letters = Float32Array.from(word(0, 0, { letters: 3 + (seed % 4), size: 60, seed }).flatMap(([t, x, y, p]) => [x, y, p, 0, 0, t]));
    assert.equal(shapeIn(letters, 1), null, `word ${seed}`);
  }
  assert.equal(shapeIn(hand(Array.from({ length: 100 }, (_, i) => [i * Math.cos(i / 6), i * Math.sin(i / 6)])), 1), null, "a spiral");
  assert.equal(shapeIn(hand([[0, 0], [30, 40], [110, -60]]), 1), null, "a tick");
  assert.equal(shapeIn(hand([[0, 0], [8, 3]]), 1), null, "a dot");
});

test("clean means level, round and square where the hand nearly was", () => {
  const line = shapeIn(hand([[0, 0], [300, 7]]), 1);
  assert.equal(line.at[0][1], line.at[1][1]);
  const circle = shapeIn(hand(round(0, 0, 84, 78)), 1), [c, p, q] = circle.at;
  assert.ok(Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - Math.hypot(q[0] - c[0], q[1] - c[1])) < 1e-6, "nearly a circle is no circle");
  const box = shapeIn(hand([[0, 0], [200, 6], [198, 120], [-3, 117], [0, 3]]), 1).at;
  assert.ok(Math.abs(box[0][1] - box[1][1]) < 1e-6 && Math.abs(box[1][0] - box[2][0]) < 1e-6, "nearly level is not level");
});

test("the resting pen pulls a line by its end and the others larger", () => {
  assert.deepEqual(pulled({ kind: "line", at: [[0, 0], [100, 50]] }, [100, 50], [150, 90]).at, [[0, 0], [150, 90]]);
  const twice = pulled({ kind: "ellipse", at: [[0, 0], [50, 0], [0, 30]] }, [50, 0], [100, 0]);
  assert.deepEqual(twice.at, [[0, 0], [100, 0], [0, 60]]);
});

test("a clean shape is a stroke like any other: it closes, and its pressure is not a mouse's", () => {
  const box = drawn({ kind: "rectangle", at: [[0, 0], [90, 0], [90, 60], [0, 60]] }, 0.4, 3, 1), n = countOf(box);
  assert.deepEqual([box[0], box[1]], [box[(n - 1) * STRIDE], box[(n - 1) * STRIDE + 1]]);
  assert.notEqual(box[2], box[STRIDE + 2]);
  const arrow = drawn({ kind: "arrow", at: [[0, 0], [70, 0]] }, 0.4, 3, 1);
  assert.equal(shapeIn(arrow, 1)?.kind, "arrow");
});

test("the precise eraser takes what is under it and leaves the rest, however sparse the samples", () => {
  const line = Float32Array.from([0, 0, 0.2, 0, 0, 0, 100, 0, 0.6, 0, 0, 100]);
  const [left, right] = cut(line, 50, 3, 5);
  assert.deepEqual([...left].map((v) => Math.round(v * 100) / 100), [0, 0, 0.2, 0, 0, 0, 46, 0, 0.38, 0, 0, 46]);
  assert.deepEqual([...right].map((v) => Math.round(v * 100) / 100), [54, 0, 0.42, 0, 0, 54, 100, 0, 0.6, 0, 0, 100]);
  assert.equal(cut(line, 50, 20, 5), null);
  assert.equal(cut(line, 0, 0, 10).length, 1);
  assert.deepEqual(cut(line, 50, 0, 80), []);
  assert.deepEqual(cut(Float32Array.from([5, 5, 0.5, 0, 0, 0]), 5, 5, 3), []);
  assert.equal(cut(Float32Array.from([5, 5, 0.5, 0, 0, 0]), 50, 5, 3), null);
  const letters = Float32Array.from(word(0, 0, { letters: 5, size: 50 }).flatMap(([t, x, y, p]) => [x, y, p, 0, 0, t])), pieces = cut(letters, 80, -20, 14);
  assert.ok(pieces.length >= 2);
  for (const piece of pieces) for (let i = 0; i < piece.length; i += STRIDE) assert.ok(Math.hypot(piece[i] - 80, piece[i + 1] + 20) > 13.99);
});

test("a scribble strikes out what it goes over; writing never does", () => {
  const zigzag = (n, w, h, step) => hand(Array.from({ length: n }, (_, i) => [i % 2 ? w : 0, i * step - h]), { tremble: 1 });
  assert.equal(scribble(zigzag(9, 90, 10, 4), 1), true);
  assert.equal(scribble(hand(Array.from({ length: 11 }, (_, i) => [i * 6, i % 2 ? 40 : 0])), 1), true, "up and down");
  for (const seed of seeds) assert.equal(scribble(Float32Array.from(word(0, 0, { letters: 2 + (seed % 5), size: 30, seed }).flatMap(([t, x, y, p]) => [x, y, p, 0, 0, t])), 1), false, `word ${seed}`);
  assert.equal(scribble(hand([[0, 0], [20, 40], [40, 0], [60, 40], [80, 0]]), 1), false, "a w");
  const under = [[10, 5, 1], [80, 20, 1]];
  assert.equal(strikes(zigzag(9, 90, 10, 4), under, 0, 0), true);
  assert.equal(strikes(zigzag(9, 90, 10, 4), under, 0, 200), false);
  const box = [[2, -12], [88, -12], [88, 30], [2, 30], [2, -11]];
  assert.equal(strikes(zigzag(9, 90, 10, 4), box, 0, 0), false, "a box that is hatched");
});
