import { test } from "node:test";
import assert from "node:assert/strict";
import { classWords, dueWords, rankedTasks, shiftDays, weekDays } from "../src/lib/study/planning.ts";

test("a class's code leads its name; a name without one stays whole", () => {
  assert.deepEqual(classWords("POLS 206 American national government"), { code: "POLS 206", rest: "American national government" });
  assert.deepEqual(classWords("CHEM 117: General"), { code: "CHEM 117", rest: "General" });
  assert.deepEqual(classWords("ENGR102"), { code: "ENGR102", rest: "" });
  for (const name of ["Organic chemistry", "Calculus 2", "Math 1766534400000"]) assert.deepEqual(classWords(name), { code: name, rest: "" });
});

test("a due day is said in the fewest words", () => {
  assert.deepEqual(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-27", "2026-12-31", "2026-12-20"].map((day) => dueWords(day, "2026-12-24")), ["Yesterday", "Today", "Tomorrow", "Sun", "Dec 31", "Dec 20"]);
});

test("a week has all seven days, and one class's own time when asked", () => {
  const days = [{ date: "2026-12-23", seconds: 90, subjects: [{ id: 1, seconds: 60 }, { id: null, seconds: 30 }] }];
  const week = weekDays(days, "2026-12-21");
  assert.deepEqual(week.map((day) => day.seconds), [0, 0, 90, 0, 0, 0, 0]);
  assert.equal(week[6].date, "2026-12-27");
  assert.equal(weekDays(days, "2026-12-21", "1")[2].seconds, 60);
});

test("tasks come by priority, then by due date, a finished one in its own place", () => {
  const task = (id, extra) => ({ id, revision: 1, title: `t${id}`, done: false, priority: "normal", due_date: null, ...extra });
  assert.deepEqual(rankedTasks([task(1), task(2, { due_date: "2026-03-02" }), task(3, { priority: "high" }), task(4, { done: true, priority: "high" }), task(5, { priority: "low", due_date: "2026-03-01" })]).map((item) => item.id), [3, 4, 2, 1, 5]);
});

test("a step moved over a clock change keeps its wall-clock time", () => {
  assert.equal(shiftDays("2026-03-07T23:00:00Z", "America/Chicago", 1), "2026-03-08T22:00:00.000Z");
});
