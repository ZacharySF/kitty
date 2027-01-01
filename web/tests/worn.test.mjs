// The colours classes are shown in (web/src/lib/themes/worn.ts).
// wornColours(own, graph) picks, for each of `own`'s classes (every class's own colour, #rrggbb, in the classes'
// order), which of a theme's six `graph` colours it is shown in. A theme's six have a fixed meaning, the same in
// every theme: white, yellow, pink, violet (c calls it rose), green, blue, in that order — graph[0] is always
// white's place, …, graph[5] always blue's. A class goes to the place nearest its own hue; with six classes or
// fewer every class gets a different place (a tie broken by the classes' place in the list); with seven or more,
// six at a time, in the list's own order. No DOM, no imports.
// Run: node --experimental-strip-types --test tests/worn.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { dressed, wornColour, wornColours } from "../src/lib/themes/worn.ts";

/** His six classes' own colours, in the themes' own order of places: white, yellow, pink, violet, green, blue. */
const OWN = ["#f2f2f2", "#f3d27a", "#ee9ab0", "#b9b0f0", "#86cbb0", "#8ab4f8"];
const [WHITE, YELLOW, PINK, VIOLET, GREEN, BLUE] = OWN;

const C = ["#d9d4d4", "#988787", "#bb5551", "#cf8f89", "#597c6b", "#93668d"];
const BLOODLUXE = ["#fe0103", "#f38414", "#e95797", "#855cdd", "#56b404", "#2e69ff"];

test("c: his six classes, each at the theme's place for it (white, yellow, pink, violet, green, blue in order)", () => {
  assert.deepEqual(wornColours(OWN, C), C);
});

test("BloodLuxe: the same six classes, another theme, the same places", () => {
  assert.deepEqual(wornColours(OWN, BLOODLUXE), BLOODLUXE);
});

test("which place a class gets does not depend on the order of the list", () => {
  const shuffled = [BLUE, WHITE, GREEN, PINK, YELLOW, VIOLET];
  const place = { [WHITE]: C[0], [YELLOW]: C[1], [PINK]: C[2], [VIOLET]: C[3], [GREEN]: C[4], [BLUE]: C[5] };
  assert.deepEqual(wornColours(shuffled, C), shuffled.map((hex) => place[hex]));
});

test("the place a class gets does not depend on the theme's six colours, only on its own hue", () => {
  const shuffled = [GREEN, BLUE, WHITE, PINK, VIOLET, YELLOW];
  const placesInC = wornColours(shuffled, C).map((hex) => C.indexOf(hex));
  const placesInBloodLuxe = wornColours(shuffled, BLOODLUXE).map((hex) => BLOODLUXE.indexOf(hex));
  assert.deepEqual(placesInC, placesInBloodLuxe);
});

test("a class alone still goes to its own place: white to the first, green to the fifth, blue to the last", () => {
  assert.deepEqual(wornColours([WHITE], BLOODLUXE), [BLOODLUXE[0]]);
  assert.deepEqual(wornColours([GREEN], BLOODLUXE), [BLOODLUXE[4]]);
  assert.deepEqual(wornColours([BLUE], BLOODLUXE), [BLOODLUXE[5]]);
  assert.deepEqual(wornColours([WHITE], C), [C[0]]);
});

test("two classes with the same own colour still get two different ones, by their place in the list", () => {
  const result = wornColours([BLUE, BLUE], C);
  assert.equal(result.length, 2);
  assert.notEqual(result[0], result[1]);
  assert.equal(result[0], C[5], "the first still gets blue's own place");
  for (const hex of result) assert.ok(C.includes(hex));
});

test("1 to 6 classes are always shown in a different one of the six", () => {
  for (let n = 1; n <= 6; n++) {
    const result = wornColours(OWN.slice(0, n), C);
    assert.equal(result.length, n, `${n} classes`);
    assert.equal(new Set(result).size, n, `${n} classes are all different`);
  }
});

test("7 or more classes: six at a time, in the list's own order, so the next six repeat the first six's places", () => {
  assert.deepEqual(wornColours([...OWN, ...OWN], C), [...C, ...C]);
});

test("a seventh class changes nothing for the first six", () => {
  const six = wornColours(OWN, C);
  const seven = wornColours([...OWN, BLUE], C);
  assert.deepEqual(seven.slice(0, 6), six);
  assert.equal(seven.length, 7);
});

test("7 to 20 classes: every one of the six is used, and no colour is used twice more often than another", () => {
  for (const n of [7, 11, 12, 20]) {
    const own = Array.from({ length: n }, (_, i) => OWN[i % 6]);
    const result = wornColours(own, C);
    assert.equal(result.length, n);
    const counts = C.map((hex) => result.filter((shown) => shown === hex).length);
    assert.ok(counts.every((count) => count > 0), `every one of the six used (${n} classes): ${counts}`);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `shares are even (${n} classes): ${counts}`);
  }
});

test("an empty list of classes is an empty list of colours", () => {
  assert.deepEqual(wornColours([], C), []);
});

test("the same input always gives the same answer", () => {
  const shuffled = [PINK, BLUE, WHITE, GREEN, YELLOW, VIOLET];
  assert.deepEqual(wornColours(shuffled, C), wornColours(shuffled, C));
});

test("a class keeps its colour whatever order a list has it in, and what was given is not touched", () => {
  const six = ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"];
  const classes = [{ id: 1, color: "#8ab4f8", name: "a" }, { id: 2, color: "#86a4f8", name: "b" }, { id: 3, color: "#f3d27a", name: "c" }], given = structuredClone(classes);
  const byId = (list) => Object.fromEntries(list.map((one) => [one.id, one.color]));
  const shown = dressed(classes, six);
  assert.equal(shown[0].color, "#666666", "the oldest blue one has blue");
  assert.deepEqual(byId(dressed([...classes].reverse(), six)), byId(shown));
  assert.deepEqual(shown.map((one) => one.name), ["a", "b", "c"], "in the order they came in");
  assert.deepEqual(classes, given);
});

test("an event with a colour of its own and no class is shown as a class of that colour would be", () => {
  assert.deepEqual(OWN.map((own) => wornColour(own, C)), C);
});
