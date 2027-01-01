// What Enter does with a typed line on Home: an entry, a question, an open page, or a note.
// Run with Node >=22.6: node --experimental-strip-types --test tests/meaning.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { focusIn, meanings, meaningWord } from "../src/lib/home/meaning.ts";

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

describe("a focus", () => {
  const CLASSES = [{ id: 3, name: "MATH 152" }, { id: 4, name: "PHYS 206" }, { id: 5, name: "PHYS 207" }, { id: 6, name: "Art" }];
  const focus = (text) => focusIn(text, 25, CLASSES);
  const says = (text) => { const [first] = meanings(text, undefined, NOW, focus(text)); return first.does === "focus" ? meaningWord(first, NOW) : first.does; };

  test('"focus" and "study" alone take the length that is set', () => {
    for (const text of ["focus", "study", "  Focus "]) assert.deepEqual(focus(text), { does: "focus", minutes: 25, typed: false, subject: null });
  });
  test("a length is read with or without its unit, and alone only with one", () => {
    for (const [text, minutes] of [["focus 50", 50], ["study 50min", 50], ["focus for 90 minutes", 90], ["focus 1.5 h", 90], ["25 min", 25], ["1 hour", 60]])
      assert.deepEqual(focus(text), { does: "focus", minutes, typed: true, subject: null }, text);
    for (const text of ["50", "focus 0", "focus 300", "focus 5 h", "25 min walk"]) assert.equal(focus(text), null, text);
  });
  test("a class is taken from its words or its course number, which is no length", () => {
    for (const [text, minutes, subject] of [["focus math 152", 25, 3], ["focus math152", 25, 3], ["focus math 50", 50, 3], ["focus 50 math 152", 50, 3], ["study math 152 for 50 min", 50, 3],
      ["focus on art 1 h", 60, 6], ["focus chem 120", 25, null], ["study phys", 25, null]]) {
      const said = focus(text);
      assert.deepEqual([said?.minutes, said?.subject], [minutes, subject], text);
    }
  });
  test("what else begins like one stays what it was", () => {
    assert.equal(says("study group tue 5pm"), "add");
    assert.equal(says("study math 152 tue 5pm"), "add");
    for (const text of ["study guide draft", "study page 120", "study room 205", "focusing", "study-group"]) assert.equal(says(text), "add", text);
    assert.equal(says("focus?"), "ask");
  });
  test("the grey word is the length that will run; the other meanings come after it", () => {
    assert.equal(says("focus"), "25 min");
    assert.equal(says("focus 1 h"), "60 min");
    assert.deepEqual(meanings("study", "Study", NOW, focus("study")).map((one) => one.does), ["focus", "open", "add", "ask", "note"]);
  });
});
