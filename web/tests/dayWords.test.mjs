import assert from "node:assert/strict";
import { test } from "node:test";
import { dayWords } from "../src/lib/dayWords.ts";

test("a day is said in the fewest words that are still clear", () => {
  const now = new Date(2026, 11, 23, 18, 0);
  const at = (...parts) => new Date(...parts).toISOString();
  assert.equal(dayWords(at(2026, 11, 23, 1), now), "Today");
  assert.equal(dayWords(at(2026, 11, 24, 0, 5), now), "Tomorrow");
  assert.equal(dayWords(at(2026, 11, 22, 23, 59), now), "Yesterday");
  assert.equal(dayWords(at(2026, 11, 26, 9), now), "Sat");
  // A weekday alone would read as the coming one.
  assert.equal(dayWords(at(2026, 11, 19, 9), now), "Dec 19");
  assert.equal(dayWords(at(2026, 11, 30, 9), now), "Dec 30");
  assert.equal(dayWords(at(2027, 0, 4, 9), now), "Jan 4, 2027");
  assert.equal(dayWords("not a date", now), "not a date");
});
