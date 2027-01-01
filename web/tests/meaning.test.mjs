// What Enter does with a typed line on Home: an entry, a question, an open page, or a note.
// Run with Node >=22.6: node --experimental-strip-types --test tests/meaning.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { meaningWord, meanings } from "../src/lib/home/meaning.ts";

// Thursday: "tue" and "tuesday" both fall after today, so a bare weekday is unambiguous.
const NOW = "2026-12-31T12:22";
const does = (text, first) => meanings(text, first, NOW)[0]?.does;

test('"gym tue 9am" is an entry, with its time', () => {
  const [first] = meanings("gym tue 9am", undefined, NOW);
  assert.equal(first?.does, "add");
  assert.equal(first.event, true);
});

test('"when is my next exam" and "what did we do in math on tuesday" are questions, the second despite its day', () => {
  assert.equal(does("when is my next exam"), "ask");
  assert.equal(does("what did we do in math on tuesday"), "ask");
});

test('"phys test 1" opens the exam it finds', () => {
  assert.equal(does("phys test 1", "PHYS 206 Test 1"), "open");
});

test("plain words are something to do today; Tab goes on to asking and to a note", () => {
  const all = meanings("return the calculator", undefined, NOW);
  assert.deepEqual(all.map((one) => one.does), ["add", "ask", "note"]);
  assert.deepEqual([all[0].event, all[0].plan.title, all[0].plan.day, all[0].plan.start], [false, "return the calculator", "2026-12-31", null]);
  assert.equal(meaningWord(all[0], NOW), "Today");
});

test("several lines are a note", () => assert.equal(does("milk\neggs"), "note"));

test('"meeting notes" opens a document of that name when one is found', () => {
  assert.equal(does("meeting notes", "meeting notes"), "open");
});

test("an empty line, and one of only spaces, mean nothing", () => {
  assert.deepEqual(meanings("", undefined, NOW), []);
  assert.deepEqual(meanings("   ", undefined, NOW), []);
});

test('"may" or "sun" alone name no day: they are plain words', () => {
  for (const word of ["may", "sun"]) assert.equal(meanings(word, undefined, NOW)[0].plan.title, word);
});

test("upper case and extra spaces change nothing", () => {
  assert.equal(does("GYM TUE 9AM"), does("gym tue 9am"));
  assert.equal(does("  gym   tue   9am  "), does("gym tue 9am"));
  assert.equal(does("WHAT DID WE DO IN MATH ON TUESDAY"), does("what did we do in math on tuesday"));
  assert.equal(does("  Phys Test 1 ", "PHYS 206 Test 1"), does("phys test 1", "PHYS 206 Test 1"));
});
