// What Rika writes in his hand: from signs he has written twice alike in words and formulas that were read, and from nothing else.
// node --experimental-strip-types --test tests/handLetters.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { write } from "./handwriting.js";
import { inHand, scriptOf } from "../src/lib/ink/letters.ts";
import { STRIDE, boundsOf } from "../src/lib/ink/samples.ts";

let seed = 3;
const words = (text, size = 30, options = {}) => ({ text, latex: null, elements: write(text, 100, 200, size, { seed: (seed += 5), uneven: 0.05, ...options }) });
const formula = (latex, text = latex) => ({ text, latex, elements: write(text, 100, 200, 40, { seed: (seed += 5) }) });
const has = (script) => [...script.signs.keys()].sort().join("");

test("a letter is his once he wrote it twice alike, in words of any size", async () => {
  const script = await scriptOf([words("late case"), words("tea stall", 48), words("some mail", 22)]);
  assert.equal(has(script), "aelmst", "o, i and c stand there once");
  for (const [tex, all] of script.signs) for (const { strokes, w } of all) {
    const room = strokes.map(boundsOf), top = Math.min(...room.map(({ y }) => y)), foot = Math.max(...room.map(({ y, h }) => y + h));
    assert.ok(Math.abs(foot) < 0.25 && w > 0.1 && w < 1.6, `${tex} stands on its line: ${foot}`);
    assert.ok("lt".includes(tex) ? top < -1.2 : Math.abs(top + 1) < 0.35, `${tex} is as high as its kind: ${top}`);
  }
  assert.ok(script.gap > 0.1 && script.gap < 0.5, `${script.gap}`);
});

test("what was read wrongly gives no letter: its strokes do not look alike", async () => {
  // The same strokes, read as other words.
  const wrong = (written, read) => ({ ...words(written), text: read });
  const script = await scriptOf([wrong("some", "cats"), wrong("tell", "caps"), wrong("mail", "path")]);
  assert.equal(script.signs.size, 0, has(script));
  assert.equal(inHand(script, [{ text: "cat" }], 17), null);
});

test("a formula gives its signs as they stand in the line, and what Rika wrote gives none", async () => {
  const script = await scriptOf([formula("F=2x"), formula("x+2=F")]);
  assert.equal(has(script), "2=Fx");
  const hers = [formula("F=2x"), formula("x+2=F")].map((one) => ({ ...one, elements: one.elements.map((e) => ({ ...e, by: "rika" })) }));
  assert.equal((await scriptOf(hers)).signs.size, 0);
});

test("a line is written with his letters, no two of a kind quite alike, on his spacing, one stroke after the other", async () => {
  const script = await scriptOf([words("late case"), words("tea stall"), words("some mail case")]), line = inHand(script, [{ text: "tall steel" }], 17);
  const starts = line.strokes.map(({ samples }) => samples[0]);
  assert.ok(line.strokes.length >= 9 && line.w > 60 && line.w < 200, `${line.w}`);
  assert.ok(starts.at(-1) > starts[0]);
  assert.ok(line.strokes.every(({ from, to }, i) => to > from && (!i || from > line.strokes[i - 1].to)));
  const shape = ({ samples }) => Array.from(samples.filter((_, i) => i % STRIDE === 1)).map((y) => y.toFixed(2)).join();
  const [one, other] = line.strokes.filter(({ samples }) => boundsOf(samples).h > 24 && boundsOf(samples).w < 8);
  assert.notEqual(shape(one), shape(other), "the two l are copies");
  assert.ok(line.top > 24 && line.bottom < 12, JSON.stringify([line.top, line.bottom]));
});

test("where one sign is missing nothing is written, and no other letter stands in for it", async () => {
  const script = await scriptOf([words("late case"), words("tea stall"), words("some mail case"), formula("F=2x"), formula("x+2=F")]);
  assert.ok(inHand(script, [{ text: "late" }], 17));
  for (const text of ["late b", "late.", "late 7", "\u00e9tat"]) assert.equal(inHand(script, [{ text }], 17), null, text);
  assert.ok(inHand(script, [{ text: "Seal" }], 17), "the first letter of a sentence may be small");
  assert.equal(inHand(script, [{ text: "S" }], 17), null, "one that stands for something may not");
  assert.ok(inHand(script, [{ tex: "x=2" }, { text: "less" }], 17));
  assert.equal(inHand(script, [{ tex: "\\sqrt{2}" }], 17), null);
});

test("a fraction has his bar, as long as what stands over and under it", async () => {
  const minus = (latex) => ({ ...formula(latex.replace("-", "-")), latex }), script = await scriptOf([minus("2-x"), minus("x-2"), minus("2-x")]);
  assert.equal(has(script), "-2x");
  const over = inHand(script, [{ tex: "\\frac{22x}{2}" }], 30), bars = over.strokes.filter(({ samples }) => { const { w, h } = boundsOf(samples); return w > 5 * h; });
  assert.equal(bars.length, 1);
  assert.ok(boundsOf(bars[0].samples).w > 60);
});
