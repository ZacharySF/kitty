// What waits on Home and the order the line says it in.
// Run with Node >=22.6: node --experimental-strip-types --test tests/things.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueName, dueWord, lettersWord, onward, sayable } from "../src/lib/home/things.ts";

const at = (...parts) => new Date(...parts).getTime();

test("dueWord: late beats everything else", () => {
  assert.equal(dueWord({ at: at(2027, 0, 19, 9), allDay: false, overdue: true }, at(2027, 0, 19, 8)), "late");
});

test("dueWord: today is a time when timed, just \"today\" when all day", () => {
  const now = at(2027, 0, 19, 8);
  assert.equal(dueWord({ at: at(2027, 0, 19, 14, 30), allDay: false, overdue: false }, now), "14:30");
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

test("dueName: a job reminder's \"Company - Title\" becomes \"Title, Company\"; anything else keeps its title", () => {
  assert.equal(dueName({ title: "Acme Corp - Backend Intern", reminder: { job_id: 7 } }), "Backend Intern, Acme Corp");
  assert.equal(dueName({ title: "Acme Corp - Backend Intern", reminder: undefined }), "Acme Corp - Backend Intern");
  assert.equal(dueName({ title: "Call the orthodontist", reminder: { job_id: 7 } }), "Call the orthodontist");
});

test("lettersWord: one letter, or more", () => {
  assert.equal(lettersWord(1), "1 letter to send");
  assert.equal(lettersWord(3), "3 letters to send");
});

test("sayable: late first, then Rika's questions, letters, the rest due, then jobs", () => {
  const now = at(2027, 0, 19, 8);
  const due = [
    { key: "late", title: "Email the lab report to Dr. Chen", at: at(2027, 0, 18, 9), allDay: false, overdue: true },
    { key: "today", title: "Call the orthodontist", at: at(2027, 0, 19, 0), allDay: true, overdue: false },
  ];
  const asks = [{ key: "a1", name: "Approve the counteroffer?" }];
  const news = [
    { key: "n1", title: "Backend Intern", company: "Acme Corp", said: "they replied", job: 7 },
    { key: "n2", title: "Frontend Intern", company: "Globex", said: "no word yet", job: null },
  ];
  const things = sayable({ due, asks, letters: 2, news, now });
  assert.deepEqual(things.map((thing) => thing.key), ["late", "a1", "letters", "today", "n1", "n2"]);
  assert.deepEqual(things.map((thing) => thing.word), ["done", "open", "open", "done", "open", "open"]);
  const [late, ask, letters, today, n1, n2] = things;
  assert.deepEqual([late.kind, late.name, late.fact], ["due", "Email the lab report to Dr. Chen", "late"]);
  assert.deepEqual([ask.kind, ask.name, ask.fact], ["ask", "Approve the counteroffer?", "Rika"]);
  assert.deepEqual([letters.kind, letters.name], ["letters", "2 letters to send"]);
  assert.deepEqual([today.kind, today.fact], ["due", "today"]);
  assert.deepEqual([n1.kind, n1.name, n1.fact], ["job", "Backend Intern", "Acme Corp"], "a job already opened just names the company");
  assert.deepEqual([n2.kind, n2.name, n2.fact], ["job", "Frontend Intern", "Globex, no word yet"], "a new one says what they said");
});

test("sayable: no letters line when there are none", () => {
  const things = sayable({ due: [], asks: [], letters: 0, news: [], now: at(2027, 0, 19, 8) });
  assert.deepEqual(things, []);
});

test("onward: -1 with nothing to say", () => {
  assert.equal(onward([], "x", 0, 1), -1);
});

test("onward: steps forward and back, wrapping", () => {
  const things = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.equal(onward(things, "a", 0, 1), 1);
  assert.equal(onward(things, "c", 0, 1), 0, "it wraps forward");
  assert.equal(onward(things, "a", 0, -1), 2, "it wraps back");
  assert.equal(onward(things, "b", 0, 0), 1, "0 stays put");
});

test("onward: what has gone leaves its place to the next one", () => {
  const things = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.equal(onward(things, "gone", 1, 1), 1, "forward, the one that took its place stands");
  assert.equal(onward(things, "gone", 1, -1), 0, "back, the one before its place");
  assert.equal(onward(things, "gone", 1, 0), 1, "0 stays at its old place");
});
