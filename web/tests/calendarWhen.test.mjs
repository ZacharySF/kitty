// A thing's days and time as one line of words, and what is read back out of it.
// Run with Node >=22.6: node --experimental-strip-types --test tests/calendarWhen.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readWhen, sayWhen, seriesSpan } from "../src/lib/calendar/when.ts";

const TODAY = "2027-01-26";
/** Wednesday, as PHYS 206 meets. */
const CLASS = { start: "2027-01-27T12:40", end: "2027-01-27T13:30" }, MWF = "FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20270430T235959Z";
const say = (span, rrule = "") => sayWhen(span, rrule, TODAY);
const read = (text, span = CLASS, rrule = "", once = false) => readWhen(text, span, rrule, once);

test("a class says its days, one date itself, and the time only what it needs", () => {
  assert.equal(say(CLASS, MWF), "Mon Wed Fri, 12:40 to 1:30");
  assert.equal(say(CLASS, "FREQ=WEEKLY"), "Wed, 12:40 to 1:30");
  assert.equal(say(CLASS, "FREQ=DAILY"), "Every day, 12:40 to 1:30");
  assert.equal(say(CLASS, "FREQ=MONTHLY"), "Wed Jan 27, 12:40 to 1:30");
  assert.equal(say(CLASS), "Wed Jan 27, 12:40 to 1:30");
  assert.equal(say({ start: "2028-01-05T19:00", end: "2028-01-05T20:30" }), "Wed Jan 5 2028, 7:00 pm to 8:30 pm", "an evening, and another year");
  assert.equal(say({ start: "2027-01-27T06:30", end: "2027-01-27T07:30" }), "Wed Jan 27, 6:30 am to 7:30");
  assert.equal(say({ start: "2027-01-27", end: "2027-01-28" }), "Wed Jan 27");
  assert.equal(say({ start: "2027-03-15", end: "2027-03-20" }), "Mon Mar 15 to Fri Mar 19");
  assert.equal(say({ start: "2027-01-27T22:00", end: "2027-01-28T02:00" }), "Wed Jan 27, 10:00 pm to 2:00 am");
  assert.equal(say({ start: "2027-01-27T22:00", end: "2027-01-29T14:00" }), "Wed Jan 27 10:00 pm to Fri Jan 29 2:00");
  assert.equal(say({ start: "2027-01-26T17:00", end: null }), "Tue Jan 26, 5:00");
  assert.equal(say({ start: "2027-01-26", end: null }), "Tue Jan 26");
  assert.equal(say({ start: "", end: null }), "");
});

test("whatever it says is read back as what it is", () => {
  for (const [span, rrule] of [[CLASS, MWF], [CLASS, ""], [CLASS, "FREQ=DAILY"], [CLASS, "FREQ=MONTHLY"], [CLASS, "FREQ=WEEKLY"],
    [{ start: "2028-01-05T19:00", end: "2028-01-05T20:30" }, ""], [{ start: "2027-01-27T06:30", end: "2027-01-27T07:30" }, ""], [{ start: "2027-01-27", end: "2027-01-28" }, ""],
    [{ start: "2027-03-15", end: "2027-03-20" }, ""], [{ start: "2027-01-27T22:00", end: "2027-01-28T02:00" }, ""], [{ start: "2027-01-27T22:00", end: "2027-01-29T14:00" }, ""],
    [{ start: "2027-01-27T00:00", end: "2027-01-28T00:00" }, ""], [{ start: "2027-01-26T17:00", end: null }, ""], [{ start: "2027-01-26", end: null }, ""]])
    assert.deepEqual(readWhen(say(span, rrule), span, rrule), { ...span, rrule, days: null }, say(span, rrule));
});

test("other times and days, however they are written", () => {
  const to = (start, end, rrule = "") => ({ start, end, rrule, days: null });
  assert.deepEqual(read("Wed Jan 27, 2 to 3:15"), to("2027-01-27T14:00", "2027-01-27T15:15"));
  assert.deepEqual(read("Wed Jan 27, 2"), to("2027-01-27T14:00", "2027-01-27T14:50"), "it keeps its length");
  assert.deepEqual(read("jan 28 9-10am"), to("2027-01-28T09:00", "2027-01-28T10:00"));
  assert.deepEqual(read("fri 8pm to 9"), to("2027-01-29T20:00", "2027-01-29T21:00"), "that week's Friday, and nine in the evening");
  assert.deepEqual(read("mon"), to("2027-01-25", "2027-01-26"), "without a time it lasts all day");
  for (const text of ["mar 15 to 19", "mar 15 to mar 19", "Mon Mar 15 – Fri Mar 19"]) assert.deepEqual(read(text), to("2027-03-15", "2027-03-20"), text);
  assert.deepEqual(read("11 to 1"), to("2027-01-27T11:00", "2027-01-27T13:00"));
  assert.deepEqual(read("dec 30"), to("2026-12-30", "2026-12-31"), "the nearest one");
});

test("several days make it repeat; other days change its rule and keep its end", () => {
  assert.deepEqual(read("Mon Wed, 5 to 6"), { start: "2027-01-27T17:00", end: "2027-01-27T18:00", rrule: "FREQ=WEEKLY;BYDAY=MO,WE", days: [0, 2] });
  assert.deepEqual(read("tue and thu 5 to 6"), { start: "2027-01-28T17:00", end: "2027-01-28T18:00", rrule: "FREQ=WEEKLY;BYDAY=TU,TH", days: [1, 3] }, "from the next of them on");
  assert.deepEqual(read("Mon Wed, 12:40 to 1:30", CLASS, MWF), { ...CLASS, rrule: "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270430T235959Z", days: [0, 2] });
  assert.deepEqual(read("mon to fri, 8 to 9").days, [0, 1, 2, 3, 4]);
  assert.deepEqual(read("every day 8 to 9"), { start: "2027-01-27T08:00", end: "2027-01-27T09:00", rrule: "FREQ=DAILY", days: null });
  // Of a repeating one a single other day is only this one, when only this one is meant.
  assert.deepEqual(read("Tue, 12:40 to 1:30", CLASS, MWF, true), { start: "2027-01-26T12:40", end: "2027-01-26T13:30", rrule: MWF, days: null });
  assert.deepEqual(read("Tue, 12:40 to 1:30", CLASS, MWF).days, [1]);
});

test("what is not understood is not taken for something else", () => {
  for (const text of ["", "   ", "sometime", "Wed Jan 27, 12:40 to", "Wed Jan 27, 25:00", "jan 40", "feb 30", "wed 12:75 to 1", "1 to 2 to 3", "wed jan 27, 3 to 2", "mon jan 25 fri"])
    assert.equal(read(text), null, text);
});

test("a whole series moves by as much as the one that was changed, onto a day it has", () => {
  const first = { start: "2027-01-20T12:40", end: "2027-01-20T13:30" };
  const moved = (text, once) => seriesSpan(first, CLASS, readWhen(text, CLASS, MWF, once));
  assert.deepEqual(moved("Mon Wed Fri, 1 to 2"), { start: "2027-01-20T13:00", end: "2027-01-20T14:00" });
  assert.deepEqual(moved("Mon Fri, 12:40 to 1:30"), { start: "2027-01-22T12:40", end: "2027-01-22T13:30" }, "its first Friday");
  assert.deepEqual(seriesSpan({ start: "2027-01-01", end: "2027-01-02" }, { start: "2027-02-01", end: "2027-02-02" }, { start: "2027-02-03", end: "2027-02-05", days: null }), { start: "2027-01-03", end: "2027-01-05" });
});
