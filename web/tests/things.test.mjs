// What Home lists: today, what comes after it, and the words behind a thing.
// Run with Node >=22.6: node --experimental-strip-types --test tests/things.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { actsOf, daysOf, dueName, dueWord, laterWord, lettersWord, timeWord, todayWord } from "../src/lib/home/things.ts";

const at = (...parts) => new Date(...parts).getTime();

test("dueWord: late beats everything else", () => {
  assert.equal(dueWord({ at: at(2027, 0, 19, 9), allDay: false, overdue: true }, at(2027, 0, 19, 8)), "late");
});

test("dueWord: today is a time when timed, just \"today\" when all day", () => {
  const now = at(2027, 0, 19, 8);
  assert.equal(dueWord({ at: at(2027, 0, 19, 14, 30), allDay: false, overdue: false }, now), "2:30 pm");
  assert.equal(dueWord({ at: at(2027, 0, 19, 0), allDay: true, overdue: false }, now), "today");
});

test("dueWord: tomorrow, then a weekday under a week, then month and day", () => {
  const now = at(2027, 0, 19, 8);
  assert.equal(dueWord({ at: at(2027, 0, 20, 10), allDay: true, overdue: false }, now), "tomorrow");
  const soon = dueWord({ at: at(2027, 0, 24, 10), allDay: true, overdue: false }, now); // 5 days
  assert.match(soon, /^[A-Za-z]{3}$/);
  const far = dueWord({ at: at(2027, 1, 2, 10), allDay: true, overdue: false }, now); // 14 days
  assert.match(far, /^[A-Za-z]{3} \d{1,2}$/);
});

test("timeWord: as one says it", () => {
  assert.deepEqual([0, 545, 720, 1020].map(timeWord), ["12 am", "9:05 am", "12 pm", "5 pm"]);
});

test("dueName: a job reminder's \"Company - Title\" becomes \"Title, Company\"; anything else keeps its title", () => {
  assert.equal(dueName({ title: "Acme Corp - Backend Intern", reminder: { job_id: 7 } }), "Backend Intern, Acme Corp");
  assert.equal(dueName({ title: "Acme Corp - Backend Intern", reminder: undefined }), "Acme Corp - Backend Intern");
  assert.equal(dueName({ title: "Call the orthodontist", reminder: { job_id: 7 } }), "Call the orthodontist");
});

test("lettersWord: one letter, or more", () => {
  assert.equal(lettersWord(1), "1 letter to send");
  assert.equal(lettersWord(3), "3 letters to send");
});

/** Tuesday, January 19, 2027, 8:00. */
const NOW = at(2027, 0, 19, 8);
const todo = (key, when, more = {}) => ({ key, at: when, allDay: true, overdue: false, task: {}, ...more });

test("daysOf: late, then what has a time, then the rest; what comes after today is apart", () => {
  const rows = [
    todo("call", at(2027, 0, 19)), todo("sat", at(2027, 0, 23)), todo("tomorrow", at(2027, 0, 20)),
    todo("half past two", at(2027, 0, 19, 14, 30), { allDay: false }), todo("late", at(2027, 0, 11), { overdue: true }),
    { key: "job", at: at(2027, 0, 19, 12), allDay: false, overdue: false, reminder: { job_id: 3 } },
    todo("far", at(2027, 1, 20)),
  ];
  const { today, later } = daysOf(rows, NOW);
  assert.deepEqual(today.map((row) => row.key), ["late", "job", "half past two", "call"]);
  assert.deepEqual(later.map((row) => row.key), ["tomorrow", "sat"], "further than what is read, or out of order");
});

test("daysOf: an exam today stands there, a class, tomorrow's exam and the cards do not", () => {
  const event = (key, when, once) => ({ key, at: when, allDay: false, overdue: false, once });
  const rows = [event("exam", at(2027, 0, 19, 10), true), event("class", at(2027, 0, 19, 11), false), event("next exam", at(2027, 0, 20, 10), true), { key: "cards", at: at(2027, 0, 19), allDay: true, overdue: false, count: 4 }];
  assert.deepEqual(Object.values(daysOf(rows, NOW)).map((list) => list.map((row) => row.key)), [["exam"], []]);
});

test("todayWord: late or the time; a whole day today says nothing", () => {
  assert.equal(todayWord(todo("a", at(2027, 0, 18), { overdue: true }), NOW), "late");
  assert.equal(todayWord(todo("b", at(2027, 0, 19, 14, 30), { allDay: false }), NOW), "2:30 pm");
  assert.equal(todayWord(todo("c", at(2027, 0, 19)), NOW), "");
});

test("laterWord: how many, and the day of the last one", () => {
  assert.equal(laterWord([todo("a", at(2027, 0, 20))], NOW), "1 by tomorrow");
  assert.equal(laterWord([todo("a", at(2027, 0, 20)), todo("b", at(2027, 0, 23))], NOW), "2 by Saturday");
  assert.equal(laterWord([todo("a", at(2027, 0, 26))], NOW), "1 by Jan 26", "a week on, the weekday would be today's");
});

test("actsOf: what can be done with a to-do, a job's date and an event", () => {
  assert.deepEqual(actsOf({ task: {} }, false), ["done", "tomorrow", "change", "delete"]);
  assert.deepEqual(actsOf({ task: {} }, false, true), ["done", "focus", "tomorrow", "change", "delete"]);
  assert.deepEqual(actsOf({ reminder: {} }, true), ["done", "today", "open", "delete"]);
  assert.deepEqual(actsOf({}, false), ["open"]);
});
