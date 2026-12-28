// The five inks of the pen tool and the marker (src/lib/ink/inks.ts): how wide each is and in which shade, and that ink
// from before is drawn as it always was.
// node --experimental-strip-types --test tests/pens.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { INKS, PENS } from "../src/lib/ink/inks.ts";
import { Trace, rows, svgPath } from "../src/lib/ink/nibs.ts";
import { Recording, STRIDE } from "../src/lib/ink/samples.ts";
import { SETTLES, shadeOf } from "../src/lib/ink/fresh.ts";
import { caught, straightened } from "../src/lib/ink/shapes.ts";
import { word } from "./inkStrokes.js";

const record = (samples) => {
  const recording = new Recording();
  for (const [t, x, y, p, tx = 0, ty = 0] of samples) recording.push(x, y, p, tx, ty, t);
  return recording.samples;
};
/** A straight line `long` px in the direction `way` (degrees), pressed `p` hard, the pen leaning by (tx, ty). */
const line = (p, { way = 0, tx = 0, ty = 0, long = 120, n = 60 } = {}) => record(Array.from({ length: n }, (_, i) => {
  const along = (long * i) / (n - 1), a = (way * Math.PI) / 180;
  return [i * 8, along * Math.cos(a), along * Math.sin(a), p + (i % 2) * 0.001, tx, ty];
}));
const dabs = (nib, samples, width = 3) => new Trace(nib, width, 1).update(samples, true).dabs;
const width = (nib, samples, at = 0.5, size = 3) => { const all = dabs(nib, samples, size); return 2 * all[Math.round((rows(all) - 1) * at) * 4 + 2]; };
const close = (a, b, slack = 0.05) => assert.ok(Math.abs(a - b) <= slack, `${a} is not ${b}`);

test("the pen has exactly four inks, the even line first", () => {
  assert.deepEqual(PENS.map((nib) => INKS[nib].name), ["Even line", "Fountain pen", "Brush", "Fresh ink"]);
});

test("ink from before is drawn exactly as it was", () => {
  // Taken from the engine as it was before these inks (e859966b), pressed and with a mouse.
  const were = {
    fountain: "fd8381a5a11e0c523e88bf43e8986538fe222ec6ddb8fc7bb9891e53105d6b1d",
    ball: "f84a7d73602fecf4dde1de7d10bad85b4d25ba9d4b9e9765036bd215c4f90fb6",
    pencil: "c328aced8b185ad4a39df2319c8afdc7f4b2bcdb85387b20ec9962105cb66d5c",
    marker: "3ee1c0e08c60d4aecc1b52dfe28c0d3e24b5c28c380fd170f56d866f7fc252df",
  };
  for (const [nib, was] of Object.entries(were)) {
    const all = createHash("sha256");
    for (let seed = 1; seed <= 12; seed++) for (const mouse of [false, true]) {
      const samples = record(word(0, 0, { letters: 5, size: 12 + seed * 4, seed }).map(([t, x, y, p, tx, ty]) => [t, x, y, mouse ? 0.5 : p, tx, ty]));
      all.update(svgPath(new Trace(nib, 1 + seed * 0.7, 1).update(samples, true).dabs));
    }
    assert.equal(all.digest("hex"), was, nib);
  }
});

test("the even line has one width, whatever he presses and however he leans, from its first point to its last", () => {
  for (const p of [0.05, 0.5, 1]) for (const tx of [0, 60]) for (const at of [0, 0.5, 1]) close(width("even", line(p, { tx }), at), 2.7, 1e-5);
  close(width("even", record(Array.from({ length: 40 }, (_, i) => [i * 8, i * 9, 0, 0.5]))), 2.7, 1e-5);
});

test("the fountain pen is thin along its nib and full across it, and the nib stands across the way the pen leans", () => {
  // Upright: the nib's edge goes up to the right.
  const along = width("broad", line(0.5, { way: -45 })), across = width("broad", line(0.5, { way: 45 }));
  close(along, 2 * 0.55 * 0.925); close(across, 2 * 3.05 * 0.925, 0.08);
  // Leaning straight to the right the edge is upright: down is thin, sideways is full.
  assert.ok(width("broad", line(0.5, { way: 90, tx: 40 })) < 1.2 && width("broad", line(0.5, { way: 0, tx: 40 })) > 5.4);
  // To the left it is the same edge.
  close(width("broad", line(0.5, { way: 0, tx: -40 })), width("broad", line(0.5, { way: 0, tx: 40 })));
  assert.ok(width("broad", line(1, { way: 45 })) > width("broad", line(0.1, { way: 45 })) * 1.8, "pressing gives no more ink");
});

test("the brush goes from a hair to a finger, and every stroke ends in a point", () => {
  assert.ok(width("brush", line(0.08)) < 0.9 && width("brush", line(1)) > 12.5);
  for (const at of [0, 1]) assert.ok(width("brush", line(0.9), at) < width("brush", line(0.9)) * 0.15, `it does not run out at ${at}`);
  const dot = dabs("brush", record([[0, 5, 5, 0.6]]));
  assert.ok(dot[2] > 1.5, "a dot has no body");
  // With a mouse a dot is one of middling pressure, not the hardest.
  assert.ok(dabs("brush", record([[0, 5, 5, 0.5]]))[2] < 2.2);
  // A tap trembles by a pixel or two: still a dot.
  assert.ok(Math.max(...Array.from({ length: 3 }, (_, i) => dabs("brush", record([[0, 5, 5, 0.6], [8, 6, 5, 0.61], [16, 6.5, 5.5, 0.6]]))[i * 4 + 2])) > 1.2);
});

test("the ends run out the same while it is written and after", () => {
  for (const nib of ["broad", "brush", "fresh"]) {
    const samples = record(word(0, 0, { letters: 5, seed: 9, size: 40 })), step = new Trace(nib, 4, 1);
    for (let n = 1; n <= samples.length / STRIDE; n += 3) step.update(samples.subarray(0, n * STRIDE));
    assert.deepEqual(step.update(samples, true).dabs, dabs(nib, samples, 4));
  }
});

test("fresh ink is the brightest, and settles into a soft grey over a minute", () => {
  assert.equal(SETTLES, 60_000);
  assert.equal(shadeOf("#f4f1fa", "#000000", 0), "#fbf9fd");
  assert.equal(shadeOf("#f4f1fa", "#000000", 1), "#929196");
  const steps = [0, 0.25, 0.5, 0.75, 1].map((age) => parseInt(shadeOf("#88b8ef", "#000000", age).slice(1, 3), 16));
  assert.deepEqual([...steps].sort((a, b) => b - a), steps);
  // On light paper the freshest is the darkest.
  assert.ok(parseInt(shadeOf("#404040", "#ffffff", 0).slice(1), 16) < 0x404040 && parseInt(shadeOf("#404040", "#ffffff", 1).slice(1), 16) > 0x404040);
  close(width("fresh", line(0.5)), 2 * (0.8 + 0.55));
});

test("the marker is a broad band with flat ends that pulls itself straight along a nearly straight line", () => {
  assert.equal(INKS.band.alpha, 0.38);
  const flat = svgPath(dabs("band", line(0.5), 17), 0, 0, true), xs = [...flat.matchAll(/-?[\d.]+ -?[\d.]+/g)].map((pair) => +pair[0].split(" ")[0]);
  assert.ok(Math.min(...xs) >= -0.01 && Math.max(...xs) <= 120.01, "its ends stand out");
  const shaky = record(Array.from({ length: 50 }, (_, i) => [i * 8, i * 6, 100 + i * 0.2 + Math.sin(i / 3) * 3, 0.4, 20, 20]));
  const pulled = straightened(shaky, 1);
  assert.equal(pulled.length, 2 * STRIDE);
  assert.equal(pulled[1], pulled[STRIDE + 1], "nearly level is not level");
  close(pulled[0], 0); close(pulled[STRIDE], 49 * 6); assert.equal(pulled[STRIDE + 5], 49 * 8);
  const slanted = straightened(line(0.4, { way: 30 }), 1);
  close(Math.atan2(slanted[STRIDE + 1], slanted[STRIDE]), Math.PI / 6, 1e-4);
  assert.equal(straightened(record(Array.from({ length: 50 }, (_, i) => [i * 8, i * 6, 40 * Math.sin(i / 8), 0.4])), 1), null, "a wave was pulled straight");
  assert.equal(straightened(line(0.4, { long: 20 }), 1), null);
});

test("on the engineering pad what is drawn clean catches on the squares", () => {
  const at = (shape) => caught(shape, [100, 100], 26).at.map(([x, y]) => [Math.round((x + 100) * 100) / 100, Math.round((y + 100) * 100) / 100]);
  // 104 and 130 are lines; a level line stays level.
  assert.deepEqual(at({ kind: "line", at: [[1, 6], [83, 6]] }), [[104, 104], [182, 104]]);
  assert.deepEqual(at({ kind: "arrow", at: [[3, 5], [55, -46]] }), [[104, 104], [156, 52]]);
  assert.deepEqual(at({ kind: "rectangle", at: [[0, 0], [80, 0], [80, 55], [0, 55]] }), [[104, 104], [182, 104], [182, 156], [104, 156]]);
  assert.deepEqual(at({ kind: "triangle", at: [[0, 0], [80, 3], [2, 50]] }), [[104, 104], [182, 104], [104, 156]]);
  assert.deepEqual(at({ kind: "ellipse", at: [[1, 1], [54, 1], [1, 54]] }), [[104, 104], [156, 104], [104, 156]]);
  // Too far from any crossing, it stays where it was drawn.
  assert.deepEqual(at({ kind: "line", at: [[17, 17], [70, 43]] }), [[117, 117], [170, 143]]);
});
