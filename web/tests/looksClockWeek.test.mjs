// The clock and week looks' arithmetic: the time's parts, a wait, which events sit on a
// twelve-hour dial, and a month's Monday-first weeks.
import assert from "node:assert/strict";
import test from "node:test";
import { clockParts, countdown, dialAngle, dialArcs, monthSpan, monthWeeks, nearness } from "../src/lib/home/looks/week/time.ts";

const local = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();
const event = (id, start, end, all_day = false) => ({ id, title: id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), all_day, calendar_id: "c" });

test("the time's parts: a 12-hour clock keeps its period apart, a 24-hour clock has none", () => {
  assert.deepEqual(clockParts(new Date(local(2026, 12, 1, 10, 41)), "en-US"), { time: "10:41", period: "AM", hours: "10", minutes: "41" });
  assert.deepEqual(clockParts(new Date(local(2026, 12, 1, 22, 5)), "en-GB"), { time: "22:05", period: "", hours: "22", minutes: "05" });
});

test("a wait reads in minutes, then hours and minutes, never under a minute", () => {
  assert.equal(countdown(10_000), "1m");
  assert.equal(countdown(19 * 60_000), "19m");
  assert.equal(countdown(3 * 3_600_000), "3h");
  assert.equal(countdown((3 * 60 + 49) * 60_000), "3h 49m");
});

test("an hour's place on the face: 3 o'clock and 3 PM are both a quarter turn", () => {
  assert.equal(dialAngle(local(2026, 12, 1, 3)), 90);
  assert.equal(dialAngle(local(2026, 12, 1, 15)), 90);
  assert.equal(dialAngle(local(2026, 12, 1, 10, 30)), 315);
});

test("the dial carries the next twelve hours' timed events, clipped to them, soonest first", () => {
  const now = local(2026, 12, 1, 10, 41);
  const arcs = dialArcs([
    event("Study group", local(2026, 12, 1, 19), local(2026, 12, 1, 21)),
    event("Lecture", local(2026, 12, 1, 10), local(2026, 12, 1, 11, 15)),
    event("Breakfast", local(2026, 12, 1, 8), local(2026, 12, 1, 9)),
    event("Late", local(2026, 12, 1, 22), local(2026, 12, 2, 1)),
    event("Deadline", local(2026, 12, 1), local(2026, 12, 2), true),
  ], now);
  assert.deepEqual(arcs.map((arc) => arc.event.id), ["Lecture", "Study group", "Late"]);
  assert.equal(arcs[0].from, now, "an event under way starts at now");
  assert.equal(arcs[2].to, now + 12 * 3_600_000, "an event past the twelve hours ends at their end");
  assert.equal(arcs[1].a0, 210);
  assert.equal(arcs[1].a1, 270);
});

test("nearness: full at now, small twelve hours out", () => {
  const now = local(2026, 12, 1, 10);
  assert.equal(nearness(now, now), 1);
  assert.equal(nearness(now + 3 * 3_600_000, now), 0.75);
  assert.equal(nearness(now + 24 * 3_600_000, now), 0.04);
});

test("a month as Monday-first weeks: December 2026 starts on a Tuesday", () => {
  const weeks = monthWeeks(local(2026, 12, 17));
  assert.equal(weeks.length, 5);
  assert.deepEqual(weeks[0].map((at) => (at === null ? 0 : new Date(at).getDate())), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(weeks[4].map((at) => (at === null ? 0 : new Date(at).getDate())), [28, 29, 30, 31, 0, 0, 0]);
  assert.deepEqual(monthSpan(local(2026, 12, 17)), { from: local(2026, 12, 1), days: 31 });
});
