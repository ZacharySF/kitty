// The language of the line at the calendar's foot.
// Run with Node >=22.6: node --experimental-strip-types --test tests/calendarLine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readLine } from "../src/lib/calendar/line.ts";
import { addDays } from "../src/lib/calendar/dates.ts";
import { weekdaysFrom } from "../src/lib/calendar/views.ts";

const today = "2027-01-26"; // a Tuesday
const read = (text, at = { start: today }) => readLine(text, today, at, addDays(today, 1));
const added = (text, at) => { const said = read(text, at); assert.equal(said?.does, "add", text); return { ...said.plan, event: said.event }; };

test("a view's name changes the view", () => {
  for (const view of ["day", "week", "month", "year", "agenda", "plan"]) assert.deepEqual(read(` ${view.toUpperCase()} `), { does: "view", view });
  assert.deepEqual([read("next"), read("back")], [{ does: "step", by: 1 }, { does: "step", by: -1 }]);
});

test("a month, a date or today jumps there: a month to its next one, or the year said", () => {
  assert.deepEqual(read("march"), { does: "go", day: "2027-03-01", to: "month" });
  assert.deepEqual(read("jan"), { does: "go", day: "2027-01-01", to: "month" });
  assert.deepEqual(readLine("march", "2026-12-27", { start: "2026-12-27" }, "2026-12-28").day, "2027-03-01");
  assert.deepEqual(read("november 2026").day, "2026-11-01");
  assert.deepEqual(read("today"), { does: "go", day: today, to: "today" });
  assert.deepEqual(read("mar 8"), { does: "go", day: "2027-03-08", to: "day" });
  assert.deepEqual(read("mar 8 2028").day, "2028-03-08");
  assert.deepEqual(read("wed"), { does: "go", day: "2027-01-27", to: "day" });
  assert.deepEqual(read("tomorrow").day, "2027-01-27");
});

test("with a time it is an event, without one a to-do", () => {
  assert.deepEqual((({ title, day, start, end, event }) => [title, day, start, end, event])(added("physics lab wed 8")), ["Physics lab", "2027-01-27", 480, 540, true]);
  assert.deepEqual((({ title, day, start, end, event }) => [title, day, start, end, event])(added("gym tue 6pm 1h")), ["Gym", "2027-02-02", 1080, 1140, true]);
  assert.deepEqual((({ title, day, start, event }) => [title, day, start, event])(added("pay rent fri")), ["Pay rent", "2027-01-29", null, false]);
  const lunch = added("lunch with Mira fri 12:30 at Café Rose every week");
  assert.deepEqual([lunch.title, lunch.where, lunch.rrule, lunch.event], ["Lunch with Mira", "Café Rose", "FREQ=WEEKLY", true]);
  assert.equal(added("spring break mar 8 all day").event, true);
});

test("a bare hour counts only where it can be nothing else", () => {
  assert.equal(added("dinner thu 7").start, 420);
  assert.equal(added("dinner tonight 8").start, 1200);
  assert.equal(added("call at 4").start, 960);
  assert.equal(added("read chapter 3").start, null);
  assert.equal(added("meet at 5 oaks").start, null);
  assert.equal(added("standup wed 9-10").end, 600);
});

test("a time pressed on the page fills in what is not said; days dragged over make one event", () => {
  const slot = { start: "2027-01-28T14:00", end: "2027-01-28T15:30" };
  assert.deepEqual((({ day, start, end, event }) => [day, start, end, event])(added("standup", slot)), ["2027-01-28", 840, 930, true]);
  assert.equal(added("standup 3pm", slot).start, 900);
  assert.equal(added("trip", { start: "2027-01-28", end: "2027-01-31" }).event, true);
  assert.equal(added("errand", { start: "2027-01-28", end: "2027-01-29" }).event, false);
});

test("a weekday is one on the page looked at; with today on it, or after next, it counts from today", () => {
  const looking = (view, anchor, now) => (text) => { const said = readLine(text, now, { start: anchor }, weekdaysFrom(view, anchor, now)); return said.plan?.day ?? said.day; };
  const now = "2026-12-29"; // a Tuesday
  const away = { day: looking("day", "2027-01-27", now), week: looking("week", "2027-01-27", now), month: looking("month", "2027-01-27", now) };
  assert.deepEqual(["study group mon 6pm", "study group tue 6pm", "study group sun 6pm"].map(away.week), ["2027-01-25", "2027-01-26", "2027-01-31"]);
  assert.deepEqual(["gym tue", "gym wed", "gym thu"].map(away.day), ["2027-02-02", "2027-01-27", "2027-01-28"], "from the day on screen on, itself first");
  assert.deepEqual(["gym thu", "gym fri", "gym sat"].map(away.month), ["2027-01-07", "2027-01-01", "2027-01-02"], "from the 1st on");
  for (const [view, read] of Object.entries(away)) {
    assert.deepEqual(["gym next tue", "gym tomorrow", "gym today", "gym tonight 8", "gym mar 8"].map(read), ["2027-01-12", "2026-12-30", now, now, "2027-03-08"], view);
    assert.equal(read("fri"), { day: "2027-01-29", week: "2027-01-29", month: "2027-01-01" }[view], `${view}: alone it goes there`);
  }
  for (const [view, anchor] of [["day", now], ["week", "2027-01-02"], ["month", "2026-12-03"]]) {
    const read = looking(view, anchor, now);
    assert.deepEqual(["gym tue", "gym wed", "gym mon", "gym next tue"].map(read), ["2027-01-05", "2026-12-30", "2027-01-04", "2027-01-12"], `${view}: today is on it`);
  }
  assert.equal(looking("month", "2027-01-15", now)("gym tue"), "2027-01-05", "a month begins on its 1st, not with the week around it that holds today");
  assert.equal(looking("week", "2026-12-08", now)("gym tue"), "2026-12-08", "a week that is over too");
});

test("half written or impossible, it is never an error", () => {
  for (const text of ["", " ", "m", "ma", "6pm", "feb 31", "mar 45", "mar 0", "mark 5 papers", "wed 1", "wed 13", "at", "every", "1h"]) assert.doesNotThrow(() => read(text), text);
  assert.equal(read("6pm"), null);
  assert.equal(added("mark 5 papers").day, today);
});
