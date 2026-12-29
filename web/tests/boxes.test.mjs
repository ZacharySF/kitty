// A box around a formula and every other rectangle (src/lib/ink/boxes.ts), with signs drawn for this.
// node --experimental-strip-types --test tests/boxes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { boxIn, boxed, held, verdict } from "../src/lib/ink/boxes.ts";
import { bounds, emptyDocument, hit, lassoSelection, pointsOf } from "../src/lib/notesCanvas.ts";
import { box, byHand, fraction, line, stroke, write } from "./handwriting.js";

const lines = (...strokes) => strokes.map((e) => pointsOf(e).map(([x, y]) => [x + e.x, y + e.y]));
/** A box drawn by hand around `items`, `room` away. */
const around = (items, room = 16, options) => { const { x, y, w, h } = bounds(items); return box(x - room, y - room, x + w + room, y + h + room, options); };
const says = (items, frame = around(items), rest = []) => {
  const found = boxIn(lines(frame), 1);
  assert.ok(found, "the frame is no box");
  const inside = held(found, items);
  return verdict(found, inside, [...rest, ...items.filter((e) => !inside.includes(e))]);
};
const joined = (...parts) => parts.flat();

test("a box is found however askew it is drawn, and stands straight", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const found = boxIn(lines(box(100, 100, 700, 180, { seed, off: 7 })), 1);
    assert.ok(found, `seed ${seed}`);
    for (const [is, was] of [[found.x, 100], [found.y, 100], [found.x + found.w, 700], [found.y + found.h, 180]]) assert.ok(Math.abs(is - was) < 9, `seed ${seed}: ${is} for ${was}`);
  }
  // In two strokes and in four, past its corners.
  assert.ok(boxIn(lines(line([100, 100], [100, 220], [400, 222]), line([98, 101], [404, 98], [401, 226])), 1));
  assert.ok(boxIn(lines(line([100, 92], [101, 220]), line([92, 100], [404, 98]), line([401, 95], [399, 226]), line([95, 220], [410, 219])), 1));
});

test("a loop, an open corner, a word and a small sign are no box", () => {
  const loop = Array.from({ length: 60 }, (_, i) => [300 + 200 * Math.cos(i / 9), 200 + 70 * Math.sin(i / 9)]);
  assert.equal(boxIn(lines(stroke(loop)), 1), null);
  assert.equal(boxIn(lines(line([100, 100], [100, 220], [400, 222])), 1), null);
  assert.equal(boxIn(lines(line([100, 100], [400, 100], [400, 220], [100, 222])), 1), null, "one side is missing");
  assert.equal(boxIn(lines(box(100, 100, 130, 130)), 1), null);
  assert.equal(boxIn(lines(line([100, 100], [400, 220], [400, 100], [100, 220], [100, 100])), 1), null, "an hourglass");
  assert.equal(boxIn(lines(...write("0", 100, 220, 60)), 1), null);
});

const formulas = {
  "F = ma": () => write("F=ma", 100, 300, 40),
  "E = mc²": () => { const e = write("E=mc", 100, 300, 34); return joined(e, write("2", e.end, 282, 16)); },
  "v = u + at": () => write("v=u+at", 100, 300, 28),
  "y = x² + 3x - 4": () => { const a = write("y=x", 100, 300, 26), b = write("2", a.end, 284, 13); return joined(a, b, write("+3x-4", b.end, 300, 26)); },
  "a fraction alone": () => fraction("a+b", "2", 100, 300, 30),
  "I = V / R": () => { const a = write("I=".replace("I", "1"), 100, 300, 30); return joined(a, fraction("V".replace("V", "U"), "R", a.end, 300, 30)); },
  "a sum of fractions": () => { const a = write("1+x+", 100, 300, 30), b = fraction("x", "2", a.end, 300, 30); return joined(a, b, write("+", b.end, 300, 30), fraction("x", "6", b.end + 46, 300, 30)); },
  "an integral": () => { const a = write("∫", 100, 300, 34), b = fraction("sin(x)", "x", a.end + 14, 300, 26); return joined(a, b, write("dx", b.end, 300, 30)); },
  "a root": () => joined([line([100, 280], [112, 304], [130, 240], [300, 238])], write("a", 140, 300, 26), write("b", 200, 300, 26), write("c", 250, 300, 26)),
  "x = a root": () => { const a = write("x=", 100, 300, 26); return joined(a, [line([a.end, 280], [a.end + 12, 304], [a.end + 30, 246], [a.end + 160, 244])], write("a+b", a.end + 40, 300, 24)); },
  "two lines of it": () => joined(write("x+y=5", 100, 300, 26), write("x-y=1", 100, 356, 26)),
  "a matrix": () => { const a = write("A=", 100, 300, 30); return joined(a, [line([a.end + 12, 220], [a.end, 222], [a.end, 340], [a.end + 12, 340])], write("1", a.end + 26, 262, 18), write("2", a.end + 76, 262, 18), write("3", a.end + 26, 300, 18), write("4", a.end + 76, 300, 18), write("5", a.end + 26, 336, 18), write("6", a.end + 76, 336, 18), [line([a.end + 100, 220], [a.end + 112, 221], [a.end + 112, 340], [a.end + 100, 340])]); },
};
for (const [name, make] of Object.entries(formulas)) test(`it is a formula: ${name}`, () => {
  assert.equal(says(make()), "formula");
  assert.equal(says(make(), around(make(), 26, { seed: 9, off: 8 })), "formula", "in a careless box");
  // As small as he writes on a full page.
  const small = make().map((e) => ({ ...e }));
  assert.equal(says(small, around(small, 9, { seed: 5, off: 2 })), "formula", "in a tight box");
});

const others = {
  "a block with an m in it": () => { const m = write("m", 190, 160, 24); return says(m, box(120, 100, 280, 200)); },
  "a block with its forces": () => { const m = write("m=5", 150, 160, 24); return says(m, box(120, 100, 280, 200), [line([200, 98], [201, 20]), line([200, 202], [200, 290])]); },
  "a block and an arrow that starts in it": () => { const m = write("m=5", 150, 160, 24); return says(m, box(120, 100, 280, 200), [line([262, 130], [380, 131])]); },
  "a frame in a circuit": () => { const r = write("R=2", 160, 160, 22); return says(r, box(120, 100, 280, 200), [line([20, 150], [119, 150]), line([282, 151], [400, 149])]); },
  "a table with its lines": () => says(joined(write("x", 130, 140, 18), write("y", 230, 140, 18), [line([102, 160], [298, 161]), line([200, 102], [201, 238])], write("1", 130, 210, 18), write("4", 230, 210, 18)), box(100, 100, 300, 240)),
  "a table before its lines": () => says(["12 34", "56 23", "14 65"].flatMap((row, i) => [...write(row.split(" ")[0], 120, 140 + i * 48, 18), ...write(row.split(" ")[1], 260, 140 + i * 48, 18)])),
  "a word": () => says(write("EHAM", 100, 200, 30)),
  "a word in small letters": () => says(write("little test", 100, 200, 30)),
  "a title, underlined": () => says(joined(write("Lab notes", 100, 200, 26), [line([98, 212], [330, 213])], write("review the units", 100, 262, 26))),
  "a graph": () => says([line([120, 110], [120, 240]), line([110, 230], [320, 231]), stroke(byHand([[122, 228], [180, 200], [230, 150], [310, 112]])), ...write("y=x", 240, 220, 14)]),
  "a frame with something small in its corner": () => says(write("a=2", 110, 130, 14), box(100, 100, 420, 300)),
  "nothing": () => says([], box(100, 100, 300, 200)),
  "half a page": () => says(Array.from({ length: 9 }, (_, i) => write("a=b+c", 100, 100 + i * 60, 24)).flat()),
};
for (const [name, ask] of Object.entries(others)) test(`it is none: ${name}`, () => { const said = ask(); assert.notEqual(said, "formula"); });

test("only what was there before the box counts, and only the last strokes draw one", () => {
  const formula = write("F=ma", 100, 300, 40), frame = around(formula);
  const found = boxed([...formula, frame], 1);
  assert.deepEqual(found.drawn, [frame]);
  assert.equal(boxed([frame, ...formula], 1), null, "the box came first");
  assert.equal(boxed([...formula, frame, ...write("x", 700, 300, 40)], 1), null);
  assert.equal(boxed(formula, 1), null);
  // In four strokes, one after the other.
  const { x, y, w, h } = bounds(formula), four = [line([x - 20, y - 20], [x - 19, y + h + 20]), line([x - 24, y - 19], [x + w + 22, y - 22]), line([x + w + 20, y - 25], [x + w + 18, y + h + 21]), line([x - 22, y + h + 19], [x + w + 26, y + h + 20])];
  assert.deepEqual(boxed([...formula, ...four], 1).drawn, four);
});

test("a second frame around the same formula is an ornament", () => {
  const formula = write("F=ma", 100, 300, 40), first = boxed([...formula, around(formula)], 1).box;
  const kept = { id: "b", kind: "box", layer: "default", ...first, color: "#beafea", fill: "none", width: 2 };
  assert.equal(boxed([...formula, kept, around(formula, 30)], 1), null);
});

test("a box is picked, erased and looped by its lines, not by what lies in it", () => {
  const e = { id: "b", kind: "box", layer: "default", x: 100, y: 100, w: 200, h: 80, color: "#beafea", fill: "none", width: 2.2 }, doc = { ...emptyDocument(), elements: [e] };
  assert.equal(hit(e, [200, 140, 1], 5, []), false);
  assert.equal(hit(e, [200, 102, 1], 5, []), true);
  assert.deepEqual(lassoSelection(doc, [[150, 90, 1], [310, 90, 1], [310, 190, 1], [150, 190, 1]]), [], "a loop around half of it");
  assert.deepEqual(lassoSelection(doc, [[90, 90, 1], [310, 90, 1], [310, 190, 1], [90, 190, 1]]), ["b"]);
});
