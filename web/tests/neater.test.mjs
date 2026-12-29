// Only neater (src/lib/ink/neater.ts): lines run level, letters keep one height, formulas and drawings stay what they are.
// node --experimental-strip-types --test tests/neater.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { calmed, neaten, neat } from "../src/lib/ink/neater.ts";
import { bounds, pointsOf } from "../src/lib/notesCanvas.ts";
import { STRIDE } from "../src/lib/ink/samples.ts";
import { fraction, line, stroke, write } from "./handwriting.js";

const tidy = (items) => { const made = neat(items, neaten(items)); return items.map((e) => made.get(e.id) ?? e); };
const feet = (items) => items.map((e) => e.y + e.h);
const spread = (values) => Math.max(...values) - Math.min(...values);
/** The furthest any point of them went. */
const moved = (before, after) => Math.max(...before.flatMap((e, i) => pointsOf(e).map(([x, y], k) => { const [u, v] = pointsOf(after[i])[k]; return Math.hypot(x + e.x - u - after[i].x, y + e.y - v - after[i].y); })));
const mid = (e) => [e.x + e.w / 2, e.y + e.h / 2];

test("a line that climbs runs level, and its letters stand on it", () => {
  for (const tilt of [-0.12, -0.06, 0.05, 0.1]) {
    const words = write("some cases more seen", 100, 300, 30, { tilt }), after = tidy(words);
    assert.ok(spread(feet(words)) > 15);
    assert.ok(spread(feet(after)) < 4, `${tilt}: ${spread(feet(after))}`);
    // It turned about its middle.
    assert.ok(Math.abs(bounds(after).y - bounds(words).y - (bounds(words).h - bounds(after).h) / 2) < 8);
  }
});

test("letters of a kind get one height, tall ones stay tall, and writing that grew along the line comes back to one size", () => {
  const uneven = write("name one more scene seems", 100, 300, 30, { uneven: 0.3, seed: 4 }), even = tidy(uneven), high = (items) => items.map((e) => e.h);
  assert.ok(spread(high(uneven)) > 6);
  assert.ok(spread(high(even)) < 0.45 * spread(high(uneven)), `${spread(high(even))} of ${spread(high(uneven))}`);
  const mixed = write("hello ball held label", 100, 300, 30, { uneven: 0.16, seed: 5 }), after = tidy(mixed), tall = after.filter((e) => e.h > 40), small = after.filter((e) => e.h <= 40);
  assert.ok(tall.length > 8 && small.length > 5 && Math.min(...tall.map((e) => e.h)) > 1.4 * Math.max(...small.map((e) => e.h)));
  const growing = write("more and more and more and", 100, 300, 28, { grow: 0.6 }), one = tidy(growing), n = growing.filter((e) => e.h > 20 && e.h < 45);
  const ratio = (items) => { const own = items.filter((e) => n.some((other) => other.id === e.id)); return own.slice(-4).reduce((all, e) => all + e.h, 0) / own.slice(0, 4).reduce((all, e) => all + e.h, 0); };
  assert.ok(ratio(growing) > 1.25 && ratio(one) < 1.1, `${ratio(growing)} became ${ratio(one)}`);
  assert.ok(bounds(one).w <= bounds(growing).w + 6, "it runs into what stands to its right");
});

const formulas = {
  "an exponent": () => { const e = write("E=mc", 100, 300, 34, { tilt: -0.05 }); return [...e, ...write("2", e.end, 270, 16)]; },
  "a fraction": () => { const a = write("y=x+", 100, 300, 30); return [...a, ...fraction("a+b", "2", a.end, 300, 26)]; },
  "a root": () => { const a = write("c=", 100, 300, 28); return [...a, line([a.end, 285], [a.end + 12, 306], [a.end + 30, 246], [a.end + 150, 244]), ...write("a+b", a.end + 38, 300, 24)]; },
  "a matrix": () => { const a = write("A=", 100, 300, 30), l = a.end; return [...a, line([l + 12, 220], [l, 222], [l, 340], [l + 12, 340]), ...["12", "34", "56"].flatMap((row, i) => [...write(row[0], l + 26, 262 + i * 36, 18), ...write(row[1], l + 76, 262 + i * 36, 18)]), line([l + 100, 220], [l + 112, 221], [l + 112, 340], [l + 100, 340])]; },
  "a sum with its limits": () => { const s = write("Σ", 120, 300, 34); return [...s, ...write("n=1", 112, 345, 13), ...write("x+2", s.end + 10, 300, 28)]; },
};
for (const [name, make] of Object.entries(formulas)) test(`${name} survives: every part keeps its place to the others`, () => {
  const before = make(), after = tidy(before), { h } = bounds(before);
  for (let i = 0; i < before.length; i++) for (let j = 0; j < i; j++) {
    const [a, b, c, d] = [mid(before[i]), mid(before[j]), mid(after[i]), mid(after[j])];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 110) continue;
    // What stood over stands over, by about as much; what was beside is beside.
    assert.ok(Math.abs(a[1] - b[1] - c[1] + d[1]) < 0.13 * h + 4, `${i} and ${j}: ${(a[1] - b[1]).toFixed(1)} became ${(c[1] - d[1]).toFixed(1)}`);
    if (Math.abs(a[0] - b[0]) > 8) assert.equal(Math.sign(a[0] - b[0]), Math.sign(c[0] - d[0]));
  }
});

test("lines close to one another stay lines, in their order, and begin under one another", () => {
  const lines = [["some notes on it", -0.03, 104], ["more of the same", 0.03, 96], ["and one at the end", -0.02, 110]].map(([text, tilt, x], i) => write(text, x, 300 + i * 56, 24, { tilt })), after = tidy(lines.flat());
  let from = 0;
  const rows = lines.map((items) => bounds(after.slice(from, (from += items.length))));
  assert.ok(spread(rows.map((row) => row.x)) < 1.5, rows.map((row) => row.x).join());
  rows.slice(1).forEach((row, i) => assert.ok(row.y + row.h / 2 > rows[i].y + rows[i].h / 2 + 40));
});

test("a drawing beside the text stays where it is, with its labels, and so does a dot", () => {
  const words = write("the block moves", 100, 300, 26, { tilt: -0.06 });
  const sketch = [stroke(Array.from({ length: 70 }, (_, i) => [760 + 90 * Math.cos(i / 11), 300 + 85 * Math.sin(i / 11)])), ...write("m", 745, 310, 24), line([850, 300], [990, 180]), line([660, 420], [980, 422]), line([680, 440], [682, 180])];
  const after = tidy([...words, ...sketch]).slice(words.length);
  assert.ok(moved(sketch, after) < 1, `${moved(sketch, after)}`);
  assert.equal(neaten([]).size, 0);
  assert.ok(moved(write(".", 100, 100, 20), tidy(write(".", 100, 100, 20))) < 0.5);
});

test("neater is neater once: again changes nothing that can be seen, and nothing goes far", () => {
  const pages = [write("lines of it that run on", 100, 300, 28, { tilt: 0.08, grow: 0.3, uneven: 0.2 }), ...Object.values(formulas).map((make) => make())];
  for (const page of pages) {
    const once = tidy(page), twice = tidy(once);
    assert.ok(moved(once, twice) < 2, `${moved(once, twice)} the second time`);
    assert.ok(moved(page, once) < 70, `${moved(page, once)}`);
  }
});

test("the tremble goes, the shape stays, and time and pressure are as they were", () => {
  const n = 160, clean = (i) => [i * 1.2, 40 * Math.sin(i / 25)], shaky = Float32Array.from(Array.from({ length: n }, (_, i) => { const [x, y] = clean(i); return [x + 0.5 * Math.sin(i * 1.9), y + 0.6 * Math.cos(i * 2.3), 0.4, 0, 0, i * 7]; }).flat());
  const calm = calmed(shaky, 40), off = (samples) => Array.from({ length: n - 20 }, (_, i) => Math.abs(samples[(i + 10) * STRIDE + 1] - clean(i + 10)[1])).reduce((a, b) => a + b, 0) / (n - 20);
  assert.ok(off(calm) < 0.7 * off(shaky), `${off(calm)} of ${off(shaky)}`);
  for (let i = 0; i < n; i++) for (const k of [2, 5]) assert.equal(calm[i * STRIDE + k], shaky[i * STRIDE + k]);
  assert.deepEqual([...calm.slice(0, 2)], [...shaky.slice(0, 2)]);
  // A corner stays a corner.
  const corner = calmed(Float32Array.from(Array.from({ length: 41 }, (_, i) => (i <= 20 ? [i * 2, 0, 0.5, 0, 0, i] : [40, (i - 20) * 2, 0.5, 0, 0, i])).flat()), 40);
  assert.ok(Math.hypot(corner[20 * STRIDE] - 40, corner[20 * STRIDE + 1]) < 1.3);
});

test("what was written stays the same stroke: its time, its pen, its colour; a marker goes with its words", () => {
  const words = write("mark all of this", 100, 300, 28, { tilt: -0.07 }), band = { ...stroke([[100, 290], [560, 262]]), id: "band", kind: "highlighter", nib: "band", width: 17 }, all = [...words, band], after = tidy(all);
  words.forEach((e, i) => assert.deepEqual([after[i].id, after[i].at, after[i].nib, after[i].color, after[i].width], [e.id, e.at, e.nib, e.color, e.width]));
  assert.ok(Math.abs(mid(after.at(-1))[1] - mid(band)[1]) < 12);
});
