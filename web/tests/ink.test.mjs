// The ink engine (src/lib/ink): what is saved of a stroke, what a nib makes of it, where the pen will be.
// node --experimental-strip-types --test tests/ink.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Recording, STRIDE, boundsOf, countOf, moved, pack, scaleFor, unpack } from "../src/lib/ink/samples.ts";
import { Trace, UNSETTLED, eachLevel, lean, outline, rows, svgPath } from "../src/lib/ink/nibs.ts";
import { PenNear, pressOf } from "../src/lib/ink/press.ts";
import { predicted } from "../src/lib/ink/predict.ts";
import { page, word } from "./inkStrokes.js";

const record = (samples, dx = 0, dy = 0) => {
  const recording = new Recording();
  for (const [t, x, y, p, tx, ty] of samples) recording.push(x - dx, y - dy, p, tx, ty, t);
  return recording.samples;
};
const trace = (samples, nib = "fountain", width = 3, finished = true) => new Trace(nib, width, 1).update(samples, finished);
/** Whether a point is inside the filled outline: how often the closed curves go round it (nonzero, as a canvas fills). */
function windings(dabs, points) {
  const edges = [];
  let start, at;
  const curve = (cx, cy, x, y) => { const [x0, y0] = at; for (let k = 1; k <= 6; k++) { const t = k / 6, u = 1 - t, q = [u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y]; edges.push([...at, ...q]); at = q; } };
  outline(dabs, 0, rows(dabs) - 1, { moveTo: (x, y) => { start = at = [x, y]; }, quadraticCurveTo: curve, closePath: () => { edges.push([...at, ...start]); } });
  return points.map(([x, y]) => edges.reduce((n, [ax, ay, bx, by]) => {
    if (ay <= y === by <= y) return n;
    return ax + ((y - ay) / (by - ay)) * (bx - ax) > x ? n + (by > ay ? 1 : -1) : n;
  }, 0));
}

test("a saved stroke comes back whole: a hundredth of a pixel, the pressure, the tilt and the time", () => {
  for (const rate of [133, 240]) {
    const given = record(word(0, 0, { letters: 7, rate, seed: 5 })), text = pack(given, scaleFor(1)), { samples, scale } = unpack(text);
    assert.equal(scale, 100);
    assert.equal(countOf(samples), countOf(given));
    for (let i = 0; i < given.length; i += STRIDE) {
      for (const [at, most] of [[0, 0.0051], [1, 0.0051], [2, 0.0006], [3, 0.51], [4, 0.51], [5, 0.51]])
        assert.ok(Math.abs(samples[i + at] - given[i + at]) <= most, `sample ${i / STRIDE}, number ${at}: ${samples[i + at]} is not ${given[i + at]}`);
    }
    assert.ok(text.length < countOf(given) * 11, `${(text.length / countOf(given)).toFixed(1)} bytes a sample`);
  }
  const far = record([[0, 900000.25, -900000.5, 0, 0, 0], [3, 900001, -900000.5, 1, -80, 80]], 900000, -900000);
  assert.deepEqual([...unpack(pack(far, 100)).samples].map((v) => Math.round(v * 100) / 100), [0.25, -0.5, 0, 0, 0, 0, 1, -0.5, 1, -80, 80, 3]);
});

test("a text that is no stroke gives none", () => {
  assert.equal(countOf(unpack(btoa("\x09nonsense")).samples), 0);
});

test("bounds and moving keep pressure and time", () => {
  const samples = record([[0, 2, 3, 0.4, 1, 2], [8, 10, -5, 0.6, 1, 2]]);
  assert.deepEqual(boundsOf(samples), { x: 2, y: -5, w: 8, h: 8 });
  assert.deepEqual([...moved(samples, -2, 5, 2, 0.5)].map((v) => Math.round(v * 10) / 10), [0, 4, 0.4, 1, 2, 0, 16, 0, 0.6, 1, 2, 8]);
});

test("the ink ends where the pen is, while the line behind it is smoothed", () => {
  const shaky = Array.from({ length: 60 }, (_, i) => [i * 7.5, i * 0.5, i % 2 ? 0.35 : -0.35, 0.4 + (i % 3) * 0.01, 0, 0]);
  const { dabs } = trace(record(shaky), "ball", 3, false), n = rows(dabs);
  assert.ok(Math.hypot(dabs[(n - 1) * 4] - 29.5, dabs[(n - 1) * 4 + 1] - 0.35) < 1e-5, "the newest dab is not under the pen");
  for (let i = 15; i < n - 15; i++) assert.ok(Math.abs(dabs[i * 4 + 1]) < 0.06, `the tremble stayed at dab ${i}: ${dabs[i * 4 + 1]}`);
});

test("smoothing never rounds off a quick corner", () => {
  const corner = [...Array.from({ length: 12 }, (_, i) => [i * 7.5, i * 6, 0, 0.5, 0, 0]), ...Array.from({ length: 12 }, (_, i) => [(12 + i) * 7.5, 66, 6 + i * 6, 0.52, 0, 0])];
  const { dabs } = trace(record(corner));
  const nearest = Math.min(...Array.from({ length: rows(dabs) }, (_, i) => Math.hypot(dabs[i * 4] - 66, dabs[i * 4 + 1])));
  assert.ok(nearest < 0.5, `the corner was cut by ${nearest}`);
});

test("written bit by bit it is the same as all at once, and what is settled stays", () => {
  for (const nib of ["fountain", "pencil"]) {
    const samples = record(word(0, 0, { letters: 5, seed: 9 })), step = new Trace(nib, 4, 1);
    let kept = [];
    for (let n = 1; n <= countOf(samples); n += 3) {
      step.update(samples.subarray(0, n * STRIDE));
      assert.deepEqual(step.dabs.slice(0, kept.length), kept);
      kept = step.dabs.slice(0, step.settled * 4);
    }
    step.update(samples, true);
    assert.deepEqual(step.dabs, trace(samples, nib, 4).dabs);
    assert.ok(step.settled > 0 && UNSETTLED < 20);
  }
});

test("a fountain pen follows the pressure, a ballpoint hardly, a pencil on its side is broad and faint", () => {
  const line = (p, tx = 0) => record(Array.from({ length: 40 }, (_, i) => [i * 8, i * 2, 0, p + (i % 2) * 0.001, tx, 0]));
  const middle = (nib, p, tx) => { const { dabs } = trace(line(p, tx), nib, 4); const at = (rows(dabs) >> 1) * 4; return { r: dabs[at + 2], level: dabs[at + 3] }; };
  assert.ok(middle("fountain", 0.9).r > middle("fountain", 0.15).r * 1.8);
  assert.ok(middle("ball", 0.9).r < middle("ball", 0.15).r * 1.5);
  assert.ok(Math.abs(middle("fountain", 0.5).r - 2) < 0.2, "half pressure is not the chosen width");
  const upright = middle("pencil", 0.5, 10), flat = middle("pencil", 0.5, 68);
  assert.ok(flat.r > upright.r * 4 && flat.level < upright.level, `${JSON.stringify([upright, flat])}`);
  assert.ok(Math.abs(lean(45, 0) - 45) < 1e-6);
});

test("without pressure the speed gives the width and both ends run out", () => {
  const { dabs } = trace(record(Array.from({ length: 80 }, (_, i) => [i * 8, i * 3, 0, 0.5, 0, 0]))), n = rows(dabs), r = (i) => dabs[i * 4 + 2];
  assert.ok(r(0) < r(n >> 1) * 0.4 && r(n - 1) < r(n >> 1) * 0.4);
  const dot = trace(record([[0, 5, 5, 0.5, 0, 0]])).dabs;
  assert.equal(rows(dot), 1);
  assert.ok(dot[2] > 1, "a dot has no body");
});

test("the outline has no hole anywhere under the pen, whatever it loops over", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { dabs } = trace(record(word(0, 0, { letters: 4, size: 9 + (seed % 5) * 6, seed })), seed % 2 ? "fountain" : "marker", 2 + (seed % 7) * 2.5);
    const points = Array.from({ length: rows(dabs) }, (_, i) => [dabs[i * 4], dabs[i * 4 + 1]]);
    windings(dabs, points).forEach((n, i) => assert.notEqual(n, 0, `seed ${seed}: a hole at dab ${i}`));
  }
  assert.match(svgPath(trace(record([[0, 1, 1, 0.5, 0, 0]])).dabs, 10, 0), /^M1\d.*Z$/);
});

test("a stretch of one darkness is one shape, and they meet", () => {
  const runs = [];
  eachLevel([0, 0, 1, 7, 1, 0, 1, 7, 2, 0, 1, 5, 3, 0, 1, 5], 0, 3, (...run) => runs.push(run));
  assert.deepEqual(runs, [[7, 0, 2], [5, 2, 3]]);
});

test("a page of 3,000 strokes is saved in under 2 MB", () => {
  const bytes = page(3000).reduce((all, samples) => all + pack(record(samples), 100).length, 0);
  assert.ok(bytes < 2 * 1024 * 1024, `${bytes} bytes`);
});

test("the guess ahead halves the distance to the pen and hardly ever overshoots", () => {
  for (const rate of [133, 240]) {
    let without = 0, off = 0, worst = 0, n = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const given = word(0, 0, { letters: 8, size: 34, rate, seed, noise: 0.15 }), samples = record(given), ahead = Math.round(16 / (1000 / rate));
      for (let i = 6; i + ahead < given.length; i++) {
        const guess = predicted(samples.subarray(0, i * STRIDE), 1, ahead * (1000 / rate)), here = given[i - 1], there = given[i - 1 + ahead];
        const gap = Math.hypot(there[1] - here[1], there[2] - here[2]), miss = guess ? Math.hypot(guess[0] - there[1], guess[1] - there[2]) : gap;
        without += gap; off += miss; n++;
        worst = Math.max(worst, miss - gap);
      }
    }
    assert.ok(off < without * 0.4, `${rate}/s: ${(off / n).toFixed(2)} px off, ${(without / n).toFixed(2)} without a guess`);
    assert.ok(worst < 1.5, `${rate}/s: a guess was ${worst.toFixed(1)} px worse than none`);
  }
  const still = record(Array.from({ length: 20 }, (_, i) => [i * 7.5, Math.min(i, 10) * 3, 0, 0.5, 0, 0]));
  assert.equal(predicted(still, 1), null, "a resting pen still runs ahead");
});

test("pen ends and buttons erase and pick up; a palm draws nothing while the pen is near", () => {
  const pen = (button, buttons) => ({ pointerType: "pen", button, buttons }), touch = { pointerType: "touch", button: 0, buttons: 1 }, mouse = { pointerType: "mouse", button: 0, buttons: 1 };
  assert.equal(pressOf(pen(0, 1), true), "tool");
  assert.equal(pressOf(pen(5, 32), false), "erase");
  assert.equal(pressOf(pen(-1, 32), false), "erase");
  assert.equal(pressOf(pen(2, 2), false), "lasso");
  assert.equal(pressOf(pen(1, 4), false), "erase");
  assert.equal(pressOf(touch, true), "ignore");
  assert.equal(pressOf(touch, false), "tool");
  assert.equal(pressOf(touch, false, true), "pan");
  assert.equal(pressOf(mouse, true, true), "tool");
  assert.equal(pressOf({ ...mouse, button: 1 }, false), "pan");
  const near = new PenNear();
  assert.equal(near.near, false);
  near.note({ pointerType: "touch", type: "pointerdown" });
  assert.equal(near.near, false);
  near.note({ pointerType: "pen", type: "pointermove" });
  assert.equal(near.near, true);
  near.note({ pointerType: "pen", type: "pointerleave" });
  assert.equal(near.near, true, "a palm leaves a little after the pen");
});
