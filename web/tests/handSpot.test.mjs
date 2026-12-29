// What of a page he asks about: which loops ask and which are circles, what lies under a point, where the answer stands, and
// how a clean copy is laid out. Strokes only; no page and no model.
// node --experimental-strip-types --test tests/handSpot.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { byHand, box, fraction, line, stroke, write } from "./handwriting.js";
import { copyOf, inOrder, onLetterPaper, setFor } from "../src/lib/ink/copy.ts";
import { parsed } from "../src/lib/ink/formula.ts";
import { closes, loopedAt, nameOf, placeFor, pointedAt, spotOf } from "../src/lib/ink/spot.ts";
import { bounds } from "../src/lib/notesCanvas.ts";

const roomOf = (elements) => { const { x, y, w, h } = bounds(elements); return { l: x, t: y, r: x + w, b: y + h }; };
const shown = (elements, text, latex = null, unsure = []) => ({ line: { id: 1, strokes: elements.map(({ id }) => id), text, latex, unsure }, strokes: elements, room: roomOf(elements) });
/** A loop as a hand draws it, `by` px around these. */
const around = (elements, by = 14, part = 1.04) => {
  const { l, t, r, b } = roomOf(elements), [cx, cy, rx, ry] = [(l + r) / 2, (t + b) / 2, (r - l) / 2 + by, (b - t) / 2 + by];
  return Array.from({ length: 60 }, (_, i) => { const a = -2.3 + (i / 59) * Math.PI * 2 * part, wide = (v) => Math.sign(v) * Math.abs(v) ** 0.7; return [cx + wide(Math.cos(a)) * rx * (1 + i / 3000), cy + wide(Math.sin(a)) * ry * (1 + i / 3000)]; });
};
const ids = (some) => some.map(({ id }) => id).sort();

test("a loop around writing asks about that writing; a circle that is a drawing asks nothing", () => {
  const formula = write("F=ma", 200, 300, 50), other = write("some words", 200, 500, 40), page = [...formula, ...other], read = [shown(formula, "F=ma", "F=ma")];
  const spot = loopedAt(around(formula), page, read, 1);
  assert.deepEqual([ids(spot.elements), spot.reading, spot.formula.tex], [ids(formula), "F=ma", "F=ma"]);
  assert.ok(loopedAt(around(other), page, read, 1), "not read yet, it can be asked about all the same");
  const five = write("5", 700, 300, 40), dot = write(".", 900, 300, 60);
  for (const [name, loop, elements] of [["nothing in it", around(write("some", 900, 600, 40)), page], ["one sign circled", around(five), five], ["an orbit", around(formula, 260), formula], ["a dot in a wheel", around(dot, 60), dot],
    ["open", around(formula, 14, 0.7), page], ["a line", [[100, 300], [300, 302], [600, 304]], page], ["a box", byHand([[186, 200], [430, 200], [430, 330], [186, 330], [186, 202]], { round: false }), page]]) assert.equal(loopedAt(loop, elements, read, 1), null, name);
  assert.ok(closes(around(formula), 1) && !closes(around(formula, 14, 0.7), 1));
});

test("what Rika wrote is asked about by nobody and is in no question", () => {
  const his = write("F=ma", 200, 300, 50), hers = write("weight", 200, 300, 50).map((e) => ({ ...e, by: "rika" }));
  assert.deepEqual(ids(loopedAt(around(his), [...his, ...hers], [], 1).elements), ids(his));
  assert.equal(loopedAt(around(hers), hers, [], 1), null);
  assert.equal(pointedAt([230, 280], hers, [], [], 1), null);
});

test("a loop around a part of a formula asks about that part", () => {
  const y = write("y=", 200, 300, 50), rest = write("x+2", y.end, 300, 50), all = [...y, ...rest], spot = loopedAt(around(rest, 10), all, [shown(all, "y=x+2", "y=x+2")], 1);
  assert.equal(spot.formula.tex, "x+2");
  assert.equal(spotOf(all, [shown(all, "y=x+2", "y=x+2", [{ at: 2, to: 3, choices: ["x", "\\times"], strokes: [] }])]).formula.unsure.length, 1);
});

test("under a point lies the formula, the word, the drawing, the text or the part of a slide", () => {
  const formula = write("F=ma", 200, 200, 50), late = write("late", 200, 400, 40), rest = write("cases", late.end + 34, 400, 40), words = [...late, ...rest];
  const sketch = [line([800, 200], [1000, 200], [1000, 330], [800, 330], [800, 200]), line([860, 330], [860, 380])], text = { id: "t", kind: "text", layer: "default", x: 800, y: 500, w: 200, h: 60, text: "typed", color: "#ffffff", fill: "none", width: 1 };
  const page = [...formula, ...words, ...sketch, text], read = [shown(formula, "F=ma", "F=ma"), shown(words, "late cases")], slide = { file: "f", page: 2, x: 0, y: 900, w: 900, h: 600 };
  const at = (x, y) => pointedAt([x, y], page, read, [slide], 1);
  assert.equal(at(260, 170).reading, "F=ma");
  assert.deepEqual([at(roomOf(rest).l + 30, 385).reading, ids(at(roomOf(rest).l + 30, 385).elements)], ["cases\nin the line: late cases", ids(rest)]);
  assert.deepEqual(ids(at(900, 260).elements), ids(sketch), "in the middle of a drawing it is the drawing");
  assert.equal(at(850, 520).reading, "typed");
  const part = at(450, 1200);
  assert.deepEqual([part.elements.length, part.slide.of.page, part.slide.part], [0, 2, { x: 220, y: 1050, w: 460, h: 300 }]);
  assert.deepEqual(at(10, 910).slide.part, { x: 0, y: 900, w: 240, h: 160 }, "never past the slide");
  assert.equal(at(1300, 700), null);
});

test("the same ink is the same question wherever it stands; changed, it is another", () => {
  const formula = write("F=ma", 200, 300, 50), name = (elements) => nameOf(spotOf(elements, [])), moved = formula.map((e) => ({ ...e, id: `${e.id}x`, x: e.x + 400.5, y: e.y - 33 }));
  assert.match(name(formula), /^[0-9a-f]{16}$/);
  assert.equal(name(moved), name(formula));
  assert.notEqual(name(formula.slice(1)), name(formula));
  assert.notEqual(name(moved.map((e, i) => (i ? e : { ...e, x: e.x + 30 }))), name(formula));
});

test("the answer stands to the right, and where his writing is in the way, where the least of it is", () => {
  const asked = { l: 100, t: 100, r: 500, b: 200 }, size = { w: 270, h: 60 }, stage = { w: 1536, h: 830 }, at = (others, own = asked) => placeFor(own, size, stage, others, 26);
  assert.deepEqual(at([]), { side: "right", x: 526, y: 150 });
  assert.equal(at([{ l: 520, t: 100, r: 900, b: 200 }]).side, "under");
  assert.equal(at([{ l: 590, t: 210, r: 1500, b: 400 }], { l: 600, t: 100, r: 1500, b: 200 }).side, "left");
  const low = at([], { l: 100, t: 780, r: 500, b: 820 });
  assert.ok(low.y + size.h / 2 <= 830 - 76, "not under the bar");
});

test("a clean copy has every line that was read in his order, waits with an open sign, and keeps his drawings", () => {
  const first = write("some words", 100, 100, 30), left = write("F=ma", 100, 220, 30), right = write("x=2", 500, 214, 30), open = write("x=9", 100, 340, 30), sketch = line([600, 400], [700, 420], [650, 480]), hers = write("weight", 700, 100, 20).map((e) => ({ ...e, by: "rika" }));
  const read = [shown(right, "x=2", "x=2"), shown(open, "x=9", "x=9", [{ at: 2, to: 3, choices: ["9", "q"], strokes: [] }]), shown(left, "F=ma", "F=ma"), shown(first, "some wrods")], page = [...first, ...left, ...right, ...open, sketch, ...hers];
  const copy = copyOf(page, read, true);
  assert.deepEqual(copy.lines.map(({ words }) => words), ["some wrods", "F=ma", "x=2"], "as he wrote it, also where it is wrong");
  assert.deepEqual(ids(copy.drawn), [sketch.id], "neither the open line nor what Rika wrote stands there as a drawing");
  assert.deepEqual(copyOf([...page, ...write("new", 100, 600, 30)], read, false).drawn, [], "what is still to be read waits");
  const [words] = copy.lines;
  assert.ok(Math.abs(words.foot - 100) < 3, `it stands on his line: ${words.foot}`);
  assert.equal(copyOf(fraction("a+b", "2", 100, 300), [], true).lines.length, 0);
  assert.equal(copyOf(fraction("a+b", "2", 100, 300), [shown(fraction("a+b", "2", 100, 300), "x", "\\frac{a+b}{2}")], true).lines[0].foot, null, "a fraction stands about its middle");
});

test("lines side by side go from left to right, whichever is a little higher", () => {
  const at = (l, t, name) => ({ l, t, b: t + 40, name });
  assert.deepEqual(inOrder([at(500, 98, "b"), at(100, 200, "c"), at(100, 104, "a"), at(520, 215, "d")]).map(({ name }) => name), ["a", "b", "c", "d"]);
});

test("on letter paper nothing is cut in two, nothing is lost, and the print is no larger than print", () => {
  const row = (i) => ({ id: `${i}`, words: `line ${i}`, tex: null, l: 50, r: 850, t: i * 90, b: i * 90 + 40, foot: i * 90 + 30 }), sketch = box(100, 940, 500, 1300), size = 30;
  const { pages, size: print } = onLetterPaper({ lines: Array.from({ length: 40 }, (_, i) => row(i)).filter(({ t }) => t < 900 || t > 1310), drawn: [sketch], size });
  assert.ok(print <= 13 && print >= 8, `${print}`);
  assert.ok(pages.length > 1);
  assert.equal(pages.flatMap(({ lines }) => lines).length, 40 - 5);
  assert.equal(pages.filter(({ drawn }) => drawn).length, 1);
  for (const { lines, drawn } of pages) {
    for (const { l, y } of lines) assert.ok(l >= 60 - 0.01 && y > 60 && y < 732, `${l} ${y}`);
    if (drawn) assert.ok(drawn.y >= 60 - 0.01 && drawn.y + drawn.h <= 732.01);
    const ys = lines.map(({ y }) => y);
    assert.deepEqual(ys, [...ys].sort((a, b) => a - b));
  }
  assert.deepEqual(onLetterPaper({ lines: [], drawn: [], size }).pages, []);
});

test("a formula goes to the printer as its signs, brackets with what they hold", () => {
  const set = (tex) => setFor(parsed(tex).parts, (sign) => ({ s: sign.trim() }));
  assert.deepEqual(set("\\sin(x)^2"), [{ up: "sin" }, { base: [{ open: "(", close: ")", body: [{ s: "x" }] }], sub: [], sup: [{ s: "2" }] }]);
  assert.deepEqual(set("\\frac{a}{b}+\\sqrt{2}"), [{ top: [{ s: "a" }], bottom: [{ s: "b" }] }, { s: "+" }, { root: [{ s: "2" }], index: [] }]);
  assert.deepEqual(set("\\binom{n}{k}"), [{ open: "(", close: ")", body: [{ rows: [[[{ s: "n" }]], [[{ s: "k" }]]] }] }]);
  assert.deepEqual(set("(a"), [{ s: "(" }, { s: "a" }], "one that is never closed stays a sign");
  assert.deepEqual(set("|x|"), [{ s: "|" }, { s: "x" }, { s: "|" }]);
  assert.deepEqual(set("\\dot{m}"), [{ mark: "\\dot", body: [{ s: "m" }] }]);
});
