// What he corrected (src/lib/exam/corrections.ts, src/lib/ink/rewrites.ts): what counts as a second thought and what does not.
// node --experimental-strip-types --test tests/examCorrected.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { correctionsOf } from "../src/lib/exam/corrections.ts";
import { Rewrites } from "../src/lib/ink/rewrites.ts";
import { bounds, cutStroke } from "../src/lib/notesCanvas.ts";
import { fraction, line, stroke, write } from "./handwriting.js";

const page = (id, elements, rewritten = []) => ({ id, title: `Page ${id}`, at: id, elements: elements.flat(), slides: [], lines: [], rewritten, asked: {} });
const ids = (elements) => elements.map((e) => e.id).sort();
const later = (elements, ms) => Object.assign(elements.map((e) => ({ ...e, at: e.at + ms })), { end: elements.end });
/** One stroke to and fro over a room, as one strikes out some lines. */
const zigzag = ({ x, y, w, h }, turns = 9) => stroke(Array.from({ length: turns * 16 + 1 }, (_, i) => [x - 8 + ((w + 16) * i) / (turns * 16), y + h / 2 - (h / 2 + 6) * Math.cos((i / 16) * Math.PI)]));
const strike = (elements) => { const { x, y, w, h } = bounds(elements); return line([x - 6, y + h * 0.55], [x + w + 6, y + h * 0.52]); };
const one = (elements, rewritten) => { const found = correctionsOf([page(1, elements, rewritten)]); assert.equal(found.length, 1, `${found.length} found`); return found[0]; };
const none = (elements, rewritten, why) => assert.equal(correctionsOf([page(1, elements, rewritten)]).length, 0, why);

test("words with a line through them, and what he wrote under them right after", () => {
  const before = write("some more words", 100, 100, 30), wrong = write("late cases", 100, 200, 30), rule = strike(wrong), right = write("the same", 100, 280, 30), after = write("and on it goes", 100, 700, 30);
  const { struck, instead } = one([before, wrong, [rule], right, after]);
  assert.deepEqual(ids(struck.elements), ids([...wrong, rule]));
  assert.deepEqual(ids(instead.elements), ids(right));
});
test("or beside them on the same line, but not the whole line that goes on", () => {
  const start = write("it is", 100, 200, 30), wrong = write("cases", start.end + 30, 200, 30), rule = strike(wrong), right = write("a mass", wrong.end + 30, 200, 30);
  const { struck, instead } = one([start, wrong, [rule], right]);
  assert.deepEqual(ids(struck.elements), ids([...wrong, rule]));
  assert.deepEqual(ids(instead.elements), ids(right));
});
test("two lines under a zigzag, and the lines that take their place", () => {
  const wrong = [...write("n=0.0091", 100, 200, 30), ...write("m=0.91 so 44", 100, 270, 30)], over = zigzag(bounds(wrong)), right = [...write("n=0.0155", 100, 380, 30), ...write("m=1.55", 100, 450, 30)];
  const { struck, instead } = one([wrong, [over], right]);
  assert.deepEqual(ids(struck.elements), ids([...wrong, over]));
  assert.deepEqual(ids(instead.elements), ids(right));
});
test("a line through each of two lines is one correction", () => {
  const first = write("late cases", 100, 200, 30), second = write("some words", 100, 270, 30), rules = [strike(first), strike(second)], right = write("the same", 100, 360, 30);
  const { struck } = one([first, second, rules, right]);
  assert.deepEqual(ids(struck.elements), ids([...first, ...second, ...rules]));
});
test("a letter that hangs below the others goes with them, the next line does not", () => {
  const wrong = write("the mass goes on", 100, 200, 30), next = write("late cases", 100, 252, 30), { x, w } = bounds(wrong), tops = wrong.map((e) => e.y).sort((a, b) => a - b), rule = line([x - 6, tops.at(-1) + 6], [x + w + 6, tops.at(-1) + 6]), right = write("the same", 100, 330, 30);
  const { struck } = one([wrong, next, [rule], right]);
  assert.deepEqual(ids(struck.elements), ids([...wrong, rule]));
});
test("a slip of a letter or two is no correction", () => {
  const word = write("some", 100, 200, 40), slip = write("ma", word.end + 20, 200, 40);
  none([word, slip, [strike(slip)], write("me", slip.end + 20, 200, 40)]);
});
test("a line under words, the bar of a fraction, an equals sign, a t, an axis through nothing: none of them strikes anything out", () => {
  const words = write("late cases", 100, 200, 30), { x, y, w, h } = bounds(words);
  none([words, [line([x - 5, y + h + 8], [x + w + 5, y + h + 9])], write("the same", 100, 300, 30)], undefined, "underlined");
  none([fraction("a+b+c", "d+e", 100, 200, 30), write("the same", 100, 340, 30)], undefined, "a fraction");
  none([write("t=t+t", 100, 200, 30), write("the test", 100, 300, 30)], undefined, "signs with bars");
  none([write("late cases", 100, 200, 30), [line([100, 260], [500, 262])], write("the same", 100, 330, 30)], undefined, "a line between two");
});
test("what was struck out and never written anew is none, nor what he wrote long after or elsewhere", () => {
  const wrong = write("late cases", 100, 200, 30), rule = strike(wrong);
  none([wrong, [rule]], undefined, "nothing came after");
  none([wrong, [rule], later(write("the same", 100, 280, 30), 5 * 60_000)], undefined, "five minutes later");
  none([wrong, [rule], write("the same", 900, 700, 30)], undefined, "elsewhere on the page");
});
test("words written over each other in one stroke are no scribble", () => {
  const first = write("late cases", 100, 200, 30), again = write("late cases", 102, 201, 30);
  none([first, again, write("the same", 100, 300, 30)]);
});

const erase = (elements, at) => [{ at, strokes: elements }];
test("what he erased and wrote again in the same place within two minutes", () => {
  const other = write("some words", 100, 400, 30), wrong = write("U=9.21", 100, 200, 30), at = wrong.at(-1).at + 3000, right = later(write("U=-62.5", 100, 200, 30), 4000);
  const { struck, instead } = one([other, right], erase([...wrong], at));
  assert.deepEqual(ids(struck.elements), ids([...wrong]));
  assert.deepEqual(ids(instead.elements), ids(right));
  none([other, later(right, 130_000)], erase([...wrong], at), "more than two minutes later");
  none([other], erase([...wrong], at), "it stayed empty");
  none([...wrong, ...right], erase([...wrong], at), "an Undo brought it back");
  const slip = write("U=9", 100, 200, 30).slice(-1);
  none([right], erase(slip, at), "one sign");
});
test("the largest comes first, of all pages", () => {
  const pair = (y, wrong, right) => { const a = write(wrong, 100, y, 30); return [a, [strike(a)], write(right, 100, y + 80, 30)].flat(); };
  const small = page(1, pair(200, "cases", "a mass")), large = page(2, pair(200, "some more late cases and words", "the same on the other side"));
  assert.deepEqual(correctionsOf([small, large]).map((one) => one.page.id), [2, 1]);
});

const doc = (elements) => ({ version: 1, grid: false, snap: false, layers: [], elements });
test("while he writes: what the eraser took is kept once he writes there again, and only then", () => {
  const kept = [], rewrites = new Rewrites((at, strokes) => kept.push({ at, ids: ids(strokes) })), wrong = write("cases", 100, 200, 30), rest = write("some words", 100, 400, 30), here = write("a mass", 100, 200, 30);
  rewrites.took(doc([...wrong, ...rest]), doc([...wrong.slice(2), ...rest]), 1000);
  rewrites.took(doc([...wrong.slice(2), ...rest]), doc(rest), 1900);
  rewrites.wrote(write("elsewhere", 600, 600, 30)[0], 2500);
  assert.equal(kept.length, 0);
  for (const e of here) rewrites.wrote(e, 5000);
  assert.deepEqual(kept, [{ at: 1900, ids: ids(wrong) }], "once, as one");
  rewrites.took(doc(rest), doc([]), 10_000);
  rewrites.wrote(rest[0], 10_000 + 120_001);
  assert.equal(kept.length, 1, "after two minutes it is forgotten");
});
test("a stroke that lost only its end is not gone, one sign is a slip, and Rika's ink is none of his", () => {
  const kept = [], rewrites = new Rewrites((at, strokes) => kept.push(strokes)), wrong = [line([100, 200], [300, 202]), ...write("cases", 320, 200, 30)], first = wrong[0];
  const left = cutStroke(first, [298, 202, 1], 5);
  rewrites.took(doc(wrong), doc([...left, ...wrong.slice(1)]), 1000);
  rewrites.wrote(first, 2000);
  rewrites.took(doc(wrong), doc(wrong.slice(1)), 3000);
  rewrites.wrote(first, 4000);
  const hers = wrong.map((e) => ({ ...e, by: "rika" }));
  rewrites.took(doc(hers), doc([]), 200_000);
  rewrites.wrote(first, 201_000);
  assert.equal(kept.length, 0);
});
