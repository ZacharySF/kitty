import assert from "node:assert/strict";
import test from "node:test";
import { joinInk, placeOf, splitInk, wordAt } from "../src/lib/ink/pageInk.ts";

test("ink keeps to its word: text before it moves it, the same word elsewhere does not take it", () => {
  const text = "work is force times distance", { at, word } = wordAt(text, 10);
  assert.deepEqual([at, word], [8, "force"]);
  assert.equal(placeOf(text, { at, word }), 8);
  assert.equal(placeOf(`In physics ${text}, and force is a push`, { at, word }), 19);
  assert.equal(placeOf("force is a push; work is force times distance", { at: 25, word }), 25);
  // The word is gone: what stands there now.
  assert.equal(placeOf("work is mass times distance", { at, word }), 8);
  assert.equal(placeOf("", { at, word }), 0);
  assert.deepEqual(wordAt("one two", 99), { at: 4, word: "two" });
  assert.deepEqual(wordAt("", 3), { at: 0, word: "" });
});

test("a text that is split or joined takes the ink of its words along", () => {
  const group = (at, word, more = {}) => ({ at, word, strokes: [], ...more }), ink = [group(0, "one"), group(8, "three"), group(4, "two", { below: true })];
  const [before, after] = splitInk(ink, "one two three", 8);
  assert.deepEqual(before, [group(0, "one")]);
  assert.deepEqual(after, [group(0, "three"), group(0, "two", { below: true })]);
  assert.deepEqual(joinInk([group(0, "one")], "one two ", [group(0, "three")]), [group(0, "one"), group(8, "three")]);
});
