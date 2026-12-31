// The night before an exam (src/lib/exam): which event is one, and since when the pages of its course belong to it.
// node --experimental-strip-types --test tests/examNight.test.mjs
process.env.TZ = "America/Chicago";
import test from "node:test";
import assert from "node:assert/strict";
import { examOf, scopeOf } from "../src/lib/exam/exam.ts";

const day = (text) => new Date(`${text}:00-06:00`).toISOString();
const event = (title, start, end, more = {}) => ({ id: title + start, title, start: day(start), end: day(end), all_day: false, rrule: "", calendar_id: "personal", subject_id: null, ...more });
const meeting = (title, date, more = {}) => event(title, `${date}T14:20`, `${date}T15:35`, { rrule: "FREQ=WEEKLY;BYDAY=TU,TH", ...more });
const subjects = [{ id: 5, name: "MATH 152", color: "#8ab4f8" }, { id: 6, name: "PHYS 206", color: "#ee9ab0" }, { id: 7, name: "Optics", color: "#86cbb0" }, { id: 8, name: "MATH 152 lab", color: "#8ab4f8" }];
const data = (events = [], more = {}) => ({ events, subjects, calendars: [{ id: "personal", subject_id: null, color: "c1" }, { id: "optics", subject_id: 7, color: "c1" }], ...more });
const exam = event("MATH 152 Exam 1", "2027-02-11T19:30", "2027-02-11T21:30");
const named = (title, more) => examOf(event(title, "2027-02-11T19:30", "2027-02-11T21:30", more), data())?.course ?? null;

test("an event that says exam, test, midterm, final or quiz together with a course is one; other words are none", () => {
  for (const [title, course] of [["MATH 152 Exam 1", "MATH 152"], ["Midterm math152", "MATH 152"], ["PHYS 206 Test 1", "PHYS 206"], ["PHYS-206 quiz", "PHYS 206"], ["Final: MATH 152-509", "MATH 152"], ["Optics midterm", "Optics"],
    ["CSCE 222 Final", null], ["MATH 152", null], ["Exam 1", null], ["Blood test", null], ["MATH 152 homework due", null], ["MATH 152 exam review", null], ["Final project MATH 152", null], ["Canceled: MATH 152 exam", null], ["MATH 152 latest", null]])
    assert.equal(named(title), course, title);
  assert.equal(named("Exam 1", { subject_id: 6 }), "PHYS 206", "the class it is filed under");
  assert.equal(named("Exam 1", { calendar_id: "optics" }), "Optics", "or its calendar is");
});
test("the lab of a course is of that course", () => {
  assert.deepEqual(examOf(exam, data()).subjects, [5, 8]);
  assert.deepEqual(examOf({ ...exam, title: "Optics exam" }, data()).subjects, [7]);
});

const weeks = (title, from, count, step = 7) => Array.from({ length: count }, (_, i) => meeting(title, new Date(Date.parse(`${from}T12:00:00Z`) + i * step * 864e5).toISOString().slice(0, 10)));
const local = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(ms).replace(", ", " ");
const since = (of, events) => { const { from, to } = scopeOf(of, data([...events, of])); return [local(from), local(to)]; };

test("its pages begin with the semester: after the last two weeks or more without any class", () => {
  const fall = weeks("CHEM 117", "2026-09-01", 14), spring = [...weeks("PHYS 206", "2027-01-19", 6), ...weeks("MATH 152", "2027-01-21", 6)];
  assert.deepEqual(since(exam, [...fall, ...spring]), ["2027-01-19 00:00", "2027-02-11 19:30"], "another class began it");
  assert.equal(since(exam, spring)[0], "2027-01-19 00:00", "nothing is known from before");
  const gone = [...weeks("PHYS 206", "2027-01-19", 2), ...weeks("PHYS 206", "2027-02-09", 1)];
  assert.equal(since(exam, gone)[0], "2027-02-09 00:00", "two weeks are a break");
  const held = [...weeks("PHYS 206", "2027-01-19", 2), ...weeks("PHYS 206", "2027-02-08", 1)];
  assert.equal(since(exam, held)[0], "2027-01-19 00:00", "a week off is none");
});
test("they begin after the course's last exam, and a quiz ends nothing but the time of the next quiz", () => {
  const spring = weeks("MATH 152", "2027-01-19", 14), second = event("MATH 152 Exam 2", "2027-03-25T19:30", "2027-03-25T21:30");
  assert.equal(since(second, [...spring, exam])[0], "2027-02-11 21:30");
  assert.equal(since(second, [...spring, exam, event("PHYS 206 Test 2", "2027-03-12T09:00", "2027-03-12T10:00")])[0], "2027-02-11 21:30", "another course's is not it");
  const quiz = event("MATH 152 Quiz 3", "2027-03-02T14:20", "2027-03-02T14:40");
  assert.equal(since(second, [...spring, exam, quiz])[0], "2027-02-11 21:30");
  assert.equal(since(event("MATH 152 Quiz 4", "2027-03-09T14:20", "2027-03-09T14:40"), [...spring, exam, quiz])[0], "2027-03-02 14:40");
  assert.equal(since(exam, [...spring, second])[0], "2027-01-19 00:00", "one that comes later is not it");
});
test("without a class in the calendar it is the last half year; an exam of a whole day ends with that day", () => {
  const { from, to } = scopeOf(exam, data([exam]));
  assert.equal(to - from, 180 * 864e5);
  const whole = { ...exam, start: "2027-02-11", end: "2027-02-12", all_day: true };
  assert.equal(scopeOf(whole, data([whole])).to, new Date("2027-02-12T00:00").getTime());
});
