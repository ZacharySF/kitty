// The one sheet of an exam (src/lib/exam/formulas.ts, src/lib/ink/letter.ts): which formulas are on it, once, under his headings.
// node --experimental-strip-types --test tests/examFormulas.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { anyFormula, formulasOf, isEquation } from "../src/lib/exam/formulas.ts";
import { EXAM, onLetter } from "../src/lib/ink/letter.ts";
import { bounds } from "../src/lib/notesCanvas.ts";
import { line, write } from "./handwriting.js";

const read = (elements, text, latex = null) => ({ id: 1, strokes: elements.map((e) => e.id), text, latex });
const page = (id, elements, lines = []) => ({ id, title: `Page ${id}`, at: id * 1000, elements: elements.flat(), slides: [], lines, rewritten: [], asked: {} });
const boxed = (elements, id = `b${elements[0].id}`) => { const { x, y, w, h } = bounds(elements); return { id, kind: "box", layer: "default", x: x - 16, y: y - 16, w: w + 32, h: h + 32, color: "#beafea", fill: "none", width: 2.2, at: elements.at(-1).at }; };
const ids = (piece) => piece.elements.map((e) => e.id).sort();
const same = (piece, elements) => assert.deepEqual(ids(piece), elements.map((e) => e.id).sort());

test("an equation has two sides and a letter", () => {
  for (const [latex, is] of [["F=ma", true], ["\\frac{a}{b}=c", true], ["y=2x+1", true], ["y = \\frac{x}{2}", true], ["a=\\frac{F}{m}=4.50\\,m/s^{2}", true], ["m = 4.20\\,\\mathrm{kg}", false], ["R = 0.0821", false], ["g=9.81\\,m/s^{2}", false], ["v_{0} = 3.0 \\times 10^{8}", false], ["T=22^{\\circ}C", false], ["M_{1}=6.0\\mathrm{M},V_{1}=25\\mathrm{m}\\mathrm{L}", false], ["f(x,y)=x+y", true], ["= J", false], ["3+4=7", false], ["x+1", false], ["x=", false], ["\\frac{1}{2}=0.5", false], ["\\Delta=3\\lambda", true]]) assert.equal(isEquation(latex), is, latex);
});
test("boxed ones and the equations that were read, in the order of the pages and down each; other lines are none", () => {
  const a = write("F=ma", 100, 300, 40), b = write("x+1", 100, 500, 40), c = write("y=x+9", 100, 700, 40), d = write("P=2b", 100, 300, 40);
  const pages = [page(1, [a, b, [boxed(b)], c], [read(a, "F=ma", "F=ma"), read(b, "x+1", "x+1"), read(c, "y=x+9", "y=x+9")]), page(2, [d], [read(d, "P=2b")])];
  const found = formulasOf(pages).filter((one) => !one.head);
  assert.equal(found.length, 3);
  [a, b, c].forEach((elements, i) => same(found[i], elements));
  assert.equal(anyFormula(pages), true);
  assert.equal(anyFormula([pages[1]]), false, "words are no formula");
});
test("those beside each other come from left to right, however crooked they stand", () => {
  const right = write("y=x+9", 600, 290, 40), left = write("F=ma", 100, 304, 40), below = write("P=2b", 100, 420, 40);
  const found = formulasOf([page(1, [right, left, below], [read(right, "", "y=x+9"), read(left, "", "F=ma"), read(below, "", "P=2b")])]);
  [left, right, below].forEach((elements, i) => same(found[i], elements));
});
test("without Handwriting only the boxed ones are there", () => {
  const a = write("F=ma", 100, 300, 40), b = write("y=x+9", 100, 600, 40), found = formulasOf([page(1, [a, [boxed(a)], b])]);
  assert.equal(found.filter((one) => !one.head).length, 1);
  same(found.at(-1), a);
});
test("the same formula twice is there once: the later one", () => {
  const first = write("F=ma", 100, 300, 40), other = write("y=x+9", 100, 500, 40), again = write("F=ma", 300, 300, 50);
  const pages = [page(1, [first, other, [boxed(first)]], [read(first, "F=ma", "F = m a"), read(other, "", "y=x+9")]), page(2, [again], [read(again, "F=ma", "F=\\,ma")])];
  const found = formulasOf(pages).filter((one) => !one.head);
  assert.deepEqual(found.map((one) => one.page.id), [1, 2]);
  same(found[0], other);
  same(found[1], again);
});
test("a heading comes once, before the first formula under it: the page's first short line, or one with a line under it", () => {
  const top = write("late cases", 100, 120, 40), a = write("F=ma", 100, 300, 40), words = write("some more words here and there and more of them", 100, 420, 40), b = write("y=x+9", 100, 560, 40);
  const next = write("the rest", 100, 760, 40), rule = line([95, 780], [next.end, 783]), c = write("P=2b", 100, 900, 40);
  const lines = [read(top, "late cases"), read(a, "", "F=ma"), read(words, "some more words here and there and more of them"), read(b, "", "y=x+9"), read(next, "the rest"), read(c, "", "P=2b")];
  const found = formulasOf([page(1, [top, a, words, b, next, [rule], c], lines)]);
  assert.deepEqual(found.map((one) => one.head), [true, false, false, true, false]);
  same(found[0], top);
  same(found[3], [...next, rule]);
  // The same without anything read.
  assert.deepEqual(formulasOf([page(1, [top, a, [boxed(a)], words, b, [boxed(b)], next, [rule], c, [boxed(c)]])]).map((one) => one.head), [true, false, false, true, false]);
});
test("on letter paper a heading stands closer to what it heads than to what was before, and never last in a column", () => {
  const sizes = Array.from({ length: 40 }, (_, i) => ({ w: 300 + ((i * 97) % 300), h: 60, head: i % 5 === 0 })), places = onLetter(sizes, EXAM);
  assert.equal(places.length, 40);
  sizes.forEach(({ head }, i) => { if (head) assert.equal(places[i + 1].x, places[i].x, `heading ${i} is alone at the foot`); });
  const few = onLetter(sizes.slice(0, 10), EXAM), gap = (i) => few[i].y - few[i - 1].y - 60 * few[i - 1].scale;
  assert.ok(gap(5) > gap(6) + 10);
  assert.equal(few[0].y, 54);
  assert.ok(few.some(({ scale }) => scale > 0.5) && few.every(({ scale }) => scale <= 0.68));
});
