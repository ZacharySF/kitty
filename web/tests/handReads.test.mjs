// What is told from strokes and from two readings, without a page and without a reader: which lines there are and which are
// still unread, which strokes a word or a sign is, where two readings differ, what is settled, what a line lies under.
// node --experimental-strip-types --test tests/handReads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { fraction, line, stroke, write } from "./handwriting.js";
import { bounds } from "../src/lib/notesCanvas.ts";
import { doubts, parsed, printed, settled, spoken } from "../src/lib/ink/formula.ts";
import { entryIn, entryOver } from "../src/lib/ink/handDate.ts";
import { lookedFor, marksOf, readingLines, underlined, unread, wordsOf } from "../src/lib/ink/lines.ts";
import { neaten, neat } from "../src/lib/ink/neater.ts";
import { placesOf, strokesAt } from "../src/lib/ink/places.ts";
import { apart, knownAs, NEAR, shapeOf } from "../src/lib/ink/shape.ts";

const ids = (some) => some.map(({ id }) => id).sort();
const lines = (elements) => readingLines(marksOf(elements)).sort((a, b) => a.t - b.t).map(({ of }) => ids(of));
const choices = (one, other) => doubts(parsed(one), parsed(other)).map((doubt) => doubt.choices.map((tex) => tex.trim()));

test("a page is cut into its lines: words, a formula with an index, a sum with its limits, a fraction", () => {
  const words = write("some more cases", 100, 100, 28), a = write("a", 100, 240, 30), low = write("n", a.end - 4, 252, 14), rest = write("=b+c", low.end + 6, 240, 30);
  const sum = write("Σ", 120, 400, 34), limit = write("n=1", 112, 445, 13), after = write("x+2", sum.end + 10, 400, 28), over = fraction("a+b", "2", 100, 560, 26);
  assert.deepEqual(lines([...words, ...a, ...low, ...rest, ...sum, ...limit, ...after, ...over]), [words, [...a, ...low, ...rest], [...sum, ...limit, ...after], over].map(ids));
});

test("a tall integral with its limits is read with its line; a frame beside it is not", () => {
  const rest = write("f(x)dx", 160, 300, 30), high = (points) => stroke(points.map(([x, y]) => [x, y]));
  const sign = high([[134, 230], [126, 222], [116, 240], [108, 300], [100, 360], [90, 372], [82, 362]]), low = write("0", 112, 384, 14), top = write("2", 140, 232, 14);
  assert.deepEqual(lines([sign, ...low, ...top, ...rest]), [ids([sign, ...low, ...top, ...rest])]);
  const frame = high([[80, 220], [140, 220], [140, 380], [80, 380], [80, 222]]);
  assert.ok(!lines([frame, ...rest]).flat().includes(frame.id));
});

test("two columns are two lines, and a marker's band is none", () => {
  const left = write("some text", 100, 100, 26), right = write("more text", 700, 100, 26), band = stroke([[90, 90], [300, 90]], { kind: "highlighter", nib: "band", width: 24 });
  const found = readingLines(marksOf([band, ...left, ...right])).map(({ of }) => ids(of)).sort();
  assert.deepEqual(found, [ids(left), ids(right)].sort());
});

test("only a line with a stroke nobody has read is read, all of it; moved ink stays read, written into it does not", () => {
  const one = write("some more", 100, 100, 28), two = write("a new line", 100, 220, 28), known = [{ strokes: ids(one) }, { strokes: ids(two) }];
  assert.deepEqual(unread([...one, ...two], []).length, 2);
  assert.deepEqual(unread([...one, ...two], known), []);
  assert.deepEqual(unread([...one.map((e) => ({ ...e, x: e.x + 300, y: e.y + 40 })), ...two], known), []);
  const more = write("too", two.end + 24, 220, 28), found = unread([...one, ...two, ...more], known);
  assert.deepEqual(found.map(({ of }) => ids(of)), [ids([...two, ...more])]);
  // Neater writes the same strokes anew: their ids stay, their ink does not.
  const tilted = write("some more cases", 100, 300, 28, { tilt: 0.08 }), made = neat(tilted, neaten(tilted));
  assert.ok(tilted.every((e) => made.get(e.id).id === e.id && made.get(e.id).ink !== e.ink));
});

test("on a page full of new lines the upper ones come first, all of them in the end; one out of sight waits; a drawing is not looked at twice", () => {
  const rows = Array.from({ length: 40 }, (_, i) => write("some more words and more", 100, 100 + i * 90, 28, { seed: i }).map((e) => ({ ...e, id: `${i}-${e.id}` }))), all = rows.flat(), known = [];
  assert.ok(all.length > 700, `${all.length}`);
  let first = null;
  for (let round = 0; round < 10; round++) {
    const found = unread(all, known);
    first ??= found.length;
    if (!found.length) break;
    known.push(...found.map(({ of }) => ({ strokes: ids(of) })));
  }
  assert.ok(first < 40, "a page of them was cut at once");
  assert.deepEqual(known.map(({ strokes }) => strokes.join()).sort(), rows.map((row) => ids(row).join()).sort());
  assert.deepEqual(unread(all, [], { sight: { l: 0, r: 2000, t: 1040, b: 1100 } }).map(({ of }) => ids(of)), [ids(rows[11])]);
  const none = new Set();
  assert.deepEqual(unread([...rows[0], line([90, 122], [900, 124])], [{ strokes: ids(rows[0]) }], { none }), []);
  assert.equal(none.size, 1);
});

test("each word has its strokes, and what was looked for lights up the words that have it", () => {
  const text = "late cases on Thu", parts = ["late", "cases", "on", "Thu"], own = [];
  let x = 100;
  for (const part of parts) { const made = write(part, x, 200, 30, { seed: x }); own.push(made); x = made.end + 26; }
  const marks = marksOf(own.flat());
  assert.deepEqual(wordsOf(marks, text).map(({ word, of }) => [word, ids(of)]), parts.map((part, i) => [part, ids(own[i])]));
  assert.deepEqual(ids(lookedFor(marks, text, "cas")), ids(own[1]));
  assert.deepEqual(ids(lookedFor(marks, text, "LATE thu")), ids([...own[0], ...own[3]]));
  assert.deepEqual(ids(lookedFor(marks, text, "x")), ids(marks), "nothing would be bright");
});

test("a line under words is told from a fraction's bar and a dash", () => {
  const words = write("some more", 100, 200, 30), under = line([96, 222], [words.end, 224]), has = (elements, own) => underlined(marksOf([own])[0], marksOf(elements));
  assert.deepEqual(ids(has([...words, under], under) ?? []), ids(words));
  // It is no part of what is read.
  assert.deepEqual(unread([...words, under], []).map(({ of }) => ids(of)), [ids(words)]);
  const over = fraction("a+b", "c", 100, 300, 28), bar = over.find((e) => e.w > 4 * e.h && e.w > 60);
  assert.equal(has(over, bar), null);
  const dash = line([words.end + 40, 190], [words.end + 140, 190]);
  assert.equal(has([...words, dash], dash), null);
});

test("two readings that print the same differ in nothing", () => {
  for (const [one, other] of [
    ["u = 1 + l^2 + m^2", "u=1+l^{2}+m^{2}"], ["a \\leq b \\rightarrow \\infty", "a\\le b\\to\\infty"], ["\\left( \\frac{a}{b} \\right)", "(\\dfrac{a}{b})"],
    ["\\sin(x)", "\\mathrm{sin}(x)"], ["f'(x)", "f^{\\prime}(x)"], ["x\\in\\mathbb{R}", "x \\in R"], ["\\| x \\|", "\\Vert x\\Vert"], ["a,b.", "a,b"], ["x_{1}^2", "x^2_1"], ["\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}", "\\left(\\begin{matrix}1 & 0\\\\ 0 & 1\\end{matrix}\\right)"],
  ]) assert.deepEqual(choices(one, other), [], `${one} and ${other}`);
});

test("where two readings differ is the sign they differ in, with what each saw", () => {
  assert.deepEqual(choices("|PA|^{2}=9|PB|^{2}", "|PA|^2 = q|PB|^2"), [["9", "q"]]);
  assert.deepEqual(choices("\\epsilon,\\delta,K>0", "\\in,d,K>0"), [["\\epsilon", "\\in"], ["\\delta", "d"]]);
  assert.deepEqual(choices("\\frac{a_1}{b}", "\\frac{a_l}{b}"), [["1", "l"]]);
  assert.deepEqual(choices("\\dot{x}(t)", "\\ddot{x}(t)"), [["\\dot{x}", "\\ddot{x}"]]);
  assert.deepEqual(choices("\\sqrt{1-r^2}", "\\sqrt{1-v^2}"), [["r", "v"]]);
  // One of them saw a sign more: with its neighbour, so that both have something to show.
  assert.deepEqual(choices("a+bc", "a+b"), [["bc", "b"]]);
});

test("a settled sign takes its place in the formula, and the ones after it move along", () => {
  const one = parsed("\\epsilon,\\delta,K>9"), [first, second, third] = doubts(one, parsed("\\in,d,K>q"));
  const { tex, others } = settled(one.tex, first, [second, third]);
  assert.equal(parsed(tex).tex, parsed("\\in,\\delta,K>9").tex);
  assert.deepEqual(others.map((doubt) => tex.slice(doubt.at, doubt.to)), [second.choices[0], third.choices[0]]);
  assert.equal(settled(tex, others[1], [others[0]]).tex, parsed("\\in,\\delta,K>q").tex);
});

test("a formula is found by its plain letters, and prints with brackets as high as what they hold", () => {
  assert.equal(spoken(parsed("F=m\\frac{a}{b}").parts), "F=ma/b");
  assert.equal(spoken(parsed("\\alpha+\\sin(x)").parts), "alpha +sin(x)");
  assert.match(printed(parsed("(\\frac{a}{b})+(c)").parts), /\\Big\(.*\\Big\)\+\(c\)/);
});

test("every sign of a formula gets its strokes: in a line, on a sign, over and under a bar", () => {
  const y = write("y", 100, 300, 30), equals = write("=", y.end, 300, 30), x = write("x", equals.end, 300, 30), high = write("2", x.end - 2, 272, 16), plus = write("+", high.end + 4, 300, 30), over = fraction("ab", "3", plus.end, 300, 26);
  const formula = parsed("y=x^2+\\frac{ab}{3}"), placed = placesOf(formula.parts, marksOf([...y, ...equals, ...x, ...high, ...plus, ...over]));
  const of = (tex, from = 0) => { const at = formula.tex.indexOf(tex, from); return ids(strokesAt(placed, at, at + tex.length)); };
  assert.deepEqual([of("y"), of("="), of("x"), of("2"), of("+")], [y, equals, x, high, plus].map(ids));
  assert.deepEqual(of("\\frac{ab}{3}"), ids(over));
  assert.equal(of("3").length, 1);
  assert.ok(bounds(over.filter((e) => of("3").includes(e.id))).y > bounds(over.filter((e) => of("ab").includes(e.id))).y);
});

test("a sign he settled is known when he writes it again, and nothing else is", () => {
  const nine = (seed, dx = 0, size = 40) => marksOf(write("9", 200 + dx, 300, size, { seed })), q = marksOf(write("g", 200, 300, 40));
  const kept = [{ shape: shapeOf(nine(1)), choices: ["q", "9"], chosen: "9" }];
  assert.ok(apart(shapeOf(nine(1)), shapeOf(nine(9, 300, 25))) < NEAR / 2, "where and how large it stands makes no difference");
  assert.equal(knownAs(shapeOf(nine(9, 300, 25)), ["9", "q"], kept), "9");
  assert.equal(knownAs(shapeOf(nine(9)), ["9", "g"], kept), null, "another question");
  assert.equal(knownAs(shapeOf(q), ["9", "q"], kept), null, "another shape");
  assert.equal(knownAs(shapeOf(nine(2)), ["9", "q"], [...kept, { shape: shapeOf(nine(3)), choices: ["9", "q"], chosen: "q" }]), null, "he took both for it");
});

test("words that name a day are an entry; without one they are nothing", () => {
  const today = "2026-12-28", { plan, event } = entryIn("review wed 5", today);
  assert.deepEqual([plan.title, plan.day, plan.start, plan.end, event], ["Review", "2026-12-30", 17 * 60, 18 * 60, true]);
  assert.equal(entryIn("lab notes fri", today).event, false, "a day alone is a to-do");
  for (const text of ["late credit", "wed 5", "ENGR 216", "", "week", "december"]) assert.equal(entryIn(text, today), null, text);
});

test("what is underlined counts, not what stands beside it", () => {
  const first = write("more text", 100, 200, 28), second = write("lab", first.end + 30, 200, 28), third = write("Thu", second.end + 26, 200, 28), all = marksOf([...first, ...second, ...third]);
  const under = (l, r) => ({ l, r, w: r - l }), entry = (l, r) => entryOver(under(l, r), all, "more text lab Thu", "2026-12-28")?.plan;
  assert.equal(entry(first.end + 26, third.end).title, "Lab");
  assert.equal(entry(98, third.end).title, "More text lab");
  assert.equal(entry(98, first.end), undefined, "the words over it name no day");
});
