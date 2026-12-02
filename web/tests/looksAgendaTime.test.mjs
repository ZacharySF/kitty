// Today looks (Widget looks module): which of the day's events a look draws, and how it reads their times.
import assert from "node:assert/strict";
import test from "node:test";
import { along, daySpan, glyph, lineIndex, monthCells, pick, span, when } from "../src/lib/home/looks/agenda/time.ts";

const today = new Date(2026, 11, 2).getTime();
const at = (hour, minute = 0) => today + (hour * 60 + minute) * 60_000;
const event = (id, from, to, extra = {}) => ({ id, title: id, location: "", url: "", allDay: false, from, to, color: "var(--c1)", ...extra });

test("a look short of room keeps all-day events and what is still to come, then fills with the latest finished ones", () => {
  const allDay = [event("holiday", today, today + 86_400_000, { allDay: true })];
  const past = [event("early", at(8), at(9)), event("lecture", at(9), at(10))];
  const upcoming = [event("lab", at(11), at(12)), event("talk", at(14), at(15))];
  const day = { allDay, past, upcoming };
  assert.deepEqual(pick(day, 2).map((e) => e.id), ["holiday", "lab"]);
  assert.deepEqual(pick(day, 3).map((e) => e.id), ["holiday", "lab", "talk"]);
  assert.deepEqual(pick(day, 4).map((e) => e.id), ["holiday", "lecture", "lab", "talk"]);
  assert.deepEqual(pick(day, 9).map((e) => e.id), ["holiday", "early", "lecture", "lab", "talk"]);
  assert.deepEqual(pick({ allDay: [], past, upcoming: [] }, 1).map((e) => e.id), ["lecture"]);
});

test("an event reads as all day, under way with what is left, ahead with how long until, or its start once over", () => {
  const now = at(10, 35);
  assert.equal(when(event("a", today, today + 86_400_000, { allDay: true }), now), "All day");
  assert.equal(when(event("b", at(10), at(11)), now), "now · 25m left");
  assert.equal(when(event("c", at(11), at(12)), now), "in 25m");
  assert.equal(when(event("d", at(14), at(15)), now), "in 3h 25m");
  assert.match(when(event("e", at(8, 30), at(9, 20)), now), /^08.30$/);
  assert.equal(span(60 * 60_000), "1h");
  assert.equal(span(10_000), "1m");
});

test("a finished event takes a tick, one with a place a pin", () => {
  const now = at(12);
  assert.equal(glyph(event("a", at(9), at(10), { location: "Room 1" }), now), "check");
  assert.equal(glyph(event("b", at(13), at(14), { location: "Room 1" }), now), "location");
  assert.equal(glyph(event("c", at(13), at(14)), now), "today");
});

test("December 2026 starts on a Tuesday: two blanks, then 31 days", () => {
  const cells = monthCells(at(10));
  assert.deepEqual(cells.slice(0, 3), [0, 0, 1]);
  assert.equal(cells.length, 33);
  assert.equal(cells.at(-1), 31);
});

test("a now-line goes before the first event not started, after the last once all have, and nowhere on an all-day-only list", () => {
  const now = at(10, 35);
  const allDay = event("holiday", today, today + 86_400_000, { allDay: true });
  assert.equal(lineIndex([allDay, event("a", at(9), at(10)), event("b", at(11), at(12))], now), 2);
  assert.equal(lineIndex([event("a", at(9), at(10)), event("live", at(10), at(11))], now), 2);
  assert.equal(lineIndex([allDay], now), -1);
});

test("the day bar spans 08:00 to 19:00, widened to whole hours around an event outside it", () => {
  assert.deepEqual(daySpan(today, [event("a", at(9), at(10))]), { from: at(8), to: at(19) });
  assert.deepEqual(daySpan(today, [event("a", at(6, 30), at(7)), event("b", at(20), at(21, 15))]), { from: at(6), to: at(22) });
  assert.deepEqual(daySpan(today, [event("late", at(23), at(25))]), { from: at(8), to: at(24) });
  const range = daySpan(today, []);
  assert.equal(along(range, at(8)), 0);
  assert.equal(along(range, at(13, 30)), 50);
  assert.equal(along(range, at(22)), 100);
});
