// Where things stand on the calendar's page: hours in sight, columns, rows, words, dragging, the zoom.
// Run with Node >=22.6: node --experimental-strip-types --test tests/calendarSheet.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { hoursInSight, sheet, stands } from "../src/lib/calendar/sheet.ts";
import { itemsByDay } from "../src/lib/calendar/items.ts";
import { fitWords, wrap } from "../src/lib/calendar/words.ts";
import { carried } from "../src/lib/calendar/drag.ts";
import { depthOf, passing, travelled, wheelDepth, zoomed } from "../src/lib/calendar/zoom.ts";
import { contrast, faded, hexOf, onBand } from "../src/lib/calendar/palette.ts";
import { THEMES } from "../src/lib/themes/catalog.ts";

/** A face as wide as the page's, every letter alike. */
const measure = (text, size) => text.length * size * 0.44;
const page = (extra = {}) => ({ w: 1292, h: 830, foot: 94, ratio: 1, large: false, measure, today: "2027-01-26", minute: 630, locale: "en-US", ...extra });
const event = (id, title, start, end, extra = {}) => ({ id, occurrence: start, title, start, end, all_day: start.length === 10, ...extra });
const task = (id, title, due, status = "todo") => ({ id, title, due, status });
const at = (day, time) => `2027-01-${day}T${time}:00Z`;
const days = (events, tasks = [], extra = {}) => itemsByDay({ events, tasks, zone: "UTC", now: "2027-01-26T10:30", color: () => "#8ab4f8", ...extra });
const on = (map) => (day) => map.get(day) ?? [];
const WEEK = [event("lab", "ENGR 216 lab", at(27, "08:00"), at(27, "10:50")), event("last", "ENGR 216", at(25, "16:10"), at(25, "17:00")),
  event("drop", "Last day to add or drop", "2027-01-25", "2027-01-26")];

test("the page is 8 to 5, and longer only where something in sight begins earlier or ends later", () => {
  const hours = (...events) => hoursInSight(days(events).get("2027-01-26") ?? []);
  assert.deepEqual(hours(), [8, 17]);
  assert.deepEqual(hours(event("a", "A", at(26, "09:00"), at(26, "10:00"))), [8, 17]);
  assert.deepEqual(hours(event("a", "A", at(26, "06:45"), at(26, "07:30"))), [6, 17]);
  assert.deepEqual(hours(event("a", "A", at(26, "17:00"), at(26, "18:05"))), [8, 19]);
  assert.deepEqual(hours(event("night", "Night", at(26, "22:00"), at(27, "02:00"))), [8, 24]);
  assert.deepEqual(hoursInSight(days([event("night", "Night", at(25, "22:00"), at(26, "02:00"))]).get("2027-01-26")), [0, 17]);
  assert.deepEqual(hoursInSight(days([], [task("due", "Due at five", at(26, "17:00"))]).get("2027-01-26")), [8, 17], "a to-do due at 5 stands under the last hour");
});

const hour = (sheet, h) => sheet.labels.find((label) => label.key === `hour ${h}`);
/** Whether the hours the page is made for are all seen as it opens. */
const whole = ({ hours, top, room }) => hours.opens === hours.over && top + (hours.shown[1] - hours.shown[0]) * hours.high <= top + room;

test("a week opens on its hours exactly as drawn, whatever they are; only in a very low window they are not all seen", () => {
  const week = sheet("week", "2027-01-26", on(days(WEEK)), page());
  assert.deepEqual([hour(week, 8).y, hour(week, 17).y], [92, 728], "8 stands at 100, 5 at 736");
  assert.ok(whole(week));
  const lab = week.boxes.find((box) => box.item.of.startsWith("lab"));
  assert.deepEqual([lab.x, lab.y], [Math.round(72 + 2 * (1204 / 7)), 100]);
  assert.equal(lab.h, Math.round(100 + (170 / 60) * (636 / 9) - 1) - 100);
  const long = sheet("week", "2027-01-26", on(days([event("a", "Early", at(26, "00:10"), at(26, "00:40")), event("b", "Late", at(26, "23:00"), at(26, "23:50"))])), page());
  assert.equal(long.room, long.height, "24 hours still fit");
  const low = sheet("week", "2027-01-26", on(days(WEEK)), page({ h: 360 }));
  assert.equal(whole(low), false, "a very low window shows them all");
  assert.ok(hour(low, 9).y - hour(low, 8).y >= 26);
  // It opens on its first thing, or on now, a little under the top.
  const later = sheet("day", "2027-01-26", on(days([event("a", "Seminar", at(26, "14:00"), at(26, "15:00"))])), page({ h: 360, minute: 900 })), { opens, over } = later.hours;
  assert.equal(Math.round(later.boxes[0].y - (opens - over)), later.top + 60);
});

test("every hour is there, midnight to midnight, over and under the ones the page opens on", () => {
  for (const [view, h] of [["week", 830], ["day", 830], ["week", 360]]) {
    const one = sheet(view, "2027-01-26", on(days(WEEK)), page({ h, today: "2027-02-26" })), { over, high } = one.hours;
    assert.deepEqual([hour(one, 0).text, hour(one, 12).text, hour(one, 24).text], ["12 am", "12", "12 am"]);
    assert.equal(one.labels.filter((label) => label.look === "hour").length, 25);
    assert.ok(over === Math.round(8 * high) && one.height >= 24 * high, `${view} at ${h} ends before midnight, or stands between two pixels`);
    assert.equal(sheet(view, "2027-01-26", on(days(WEEK)), page({ h, minute: 1290 })).now.y, one.at("2027-01-26", 1290), "now is missing in the evening");
    // Where they stand, a point says the time that lies there.
    assert.ok(one.spot(400, one.top, -over).minute < 1);
    assert.ok(one.spot(400, one.top + one.room - 40, one.height - one.room - over).minute > 1439);
  }
});

test("a page whose hours went on is drawn as it stands: what has no time stays where it is", () => {
  const week = sheet("week", "2027-01-26", on(days(WEEK)), page()), { over, high } = week.hours, later = stands(week, over + 3 * high);
  assert.equal(stands(week, over), week);
  assert.deepEqual([hour(later, 11).y, later.at("2027-01-26", 11 * 60), later.now.y], [92, 100, week.now.y - 3 * high]);
  for (const [n, box] of week.boxes.entries()) assert.equal(later.boxes[n].y, box.timed ? box.y - 3 * high : box.y, box.item.title);
  assert.deepEqual(later.labels.filter((label) => !label.timed), week.labels.filter((label) => !label.timed));
});

test("every width from a phone to the whole screen keeps its columns inside the page", () => {
  for (const w of [390, 700, 1000, 1292, 1536]) for (const view of ["day", "week", "month", "year"]) {
    const drawn = sheet(view, "2027-01-26", on(days(WEEK)), page({ w }));
    for (const box of drawn.boxes) assert.ok(box.x >= 0 && box.x + box.w <= w, `${view} at ${w}: a thing ends at ${box.x + box.w}`);
    for (const label of drawn.labels) assert.ok(label.x + (label.look === "tiny" ? 16 : 0) <= w, `${view} at ${w}: “${label.text}” stands at ${label.x}`);
  }
});

test("a point names its day and minute, the row over the hours whole days", () => {
  const week = sheet("week", "2027-01-26", on(days(WEEK)), page());
  assert.deepEqual(week.spot(72 + 1.5 * (1204 / 7), 100 + 636 / 9), { day: "2027-01-26", minute: 540, whole: false });
  assert.equal(week.spot(400, 80).whole, true);
  const month = sheet("month", "2027-01-26", on(days(WEEK)), page());
  assert.deepEqual(month.spot(72 + 2.5 * (1204 / 7), 84 + 4.5 * 136), { day: "2027-01-27", minute: null, whole: false });
  const year = sheet("year", "2027-01-26", on(days(WEEK)), page());
  const label = year.labels.find((l) => l.key === "2027-08-14");
  assert.equal(year.spot(label.x + 5, label.y + 10).day, "2027-08-14");
});

test("what overlaps stands side by side, and a low thing takes the room its words need", () => {
  const items = days([event("a", "ENGR", at(27, "08:00"), at(27, "10:50")), event("b", "Physics", at(27, "08:00"), at(27, "09:00")), event("c", "Short", at(28, "09:00"), at(28, "09:05")), event("d", "Next", at(28, "09:10"), at(28, "10:00"))]);
  const boxes = sheet("week", "2027-01-26", on(items), page()).boxes;
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => boxes.find((box) => box.item.of.startsWith(id)));
  assert.ok(a.x + a.w <= b.x);
  assert.equal(c.h, 22, "a five minute thing is one line high");
  assert.ok(c.x + c.w <= d.x, "the short one lies over the next");
});

test("a month is its weeks made small: the same columns and hours, bands without names, words only for whole days", () => {
  const map = days([...WEEK, event("break", "Spring break", "2027-01-18", "2027-01-23"), event("night", "Night", at(13, "22:00"), at(13, "23:00"))], [task("due", "Due", at(26, "17:00"))]);
  const month = sheet("month", "2027-01-26", on(map), page()), week = sheet("week", "2027-01-26", on(map), page());
  const [small, large] = [month, week].map(({ boxes }) => boxes.find((box) => box.item.of.startsWith("lab")));
  assert.deepEqual([small.x, small.w, small.look, small.words.name], [large.x, large.w, "dots", []]);
  // Five weeks of 136 px, a row for the date, then 8 to 5 in what is left but 12.
  assert.equal(month.cells.length, 31);
  assert.deepEqual([small.y, small.h], [84 + 4 * 136 + 22, Math.round((170 / 60) * (102 / 9))]);
  const night = month.boxes.find((box) => box.item.of.startsWith("night"));
  assert.ok(Math.abs(night.y - (84 + 2 * 136 + 22 + 14 * (102 / 15))) <= 0.5, "only the week something late is in is longer");
  assert.deepEqual(month.boxes.filter((box) => box.item.of.startsWith("break")).map((box) => [box.item.day, box.look, box.words.name]), [["2027-01-18", "word", ["Spring break"]]]);
  assert.equal(month.boxes.find((box) => box.item.of === "task due").h, 6, "a to-do has no length");
  const six = sheet("month", "2027-05-10", on(map), page());
  assert.ok(six.room === six.height && six.cells.at(-1).y + six.cells.at(-1).h <= 765, "six weeks fit too");
});

test("days with more for the whole day than there is room for are counted, all of them", () => {
  const whole = days([...Array.from({ length: 30 }, (_, n) => event(`e${n}`, `Thing ${n}`, "2027-01-20", "2027-01-21")), event("c", "Class", at(20, "09:00"), at(20, "10:00"))]);
  for (const [view, of] of [["month", "word"], ["week", "word"]]) {
    const drawn = sheet(view, "2027-01-20", on(whole), page());
    assert.equal(drawn.boxes.filter((box) => box.look === of).length + drawn.more[0].count, 30, view);
    assert.equal(drawn.more[0].day, "2027-01-20");
  }
  const { top } = sheet("week", "2027-01-20", on(whole), page());
  assert.ok(top < 330, `the hours begin at ${top}`);
});

test("the time goes beside its name, else under it, and nothing is cut before that", () => {
  const size = { name: 14, when: 14 };
  const fit = (name, width, most, spare) => fitWords(name, "9:35 – 10:50", width, most, size, (text) => text.length * 7, spare);
  assert.deepEqual(fit("CSCE 222", 160, 3), { name: ["CSCE 222"], when: ["9:35 – 10:50"], beside: true, start: "9:35" });
  assert.deepEqual(fit("CSCE 222", 160, 3, 30), { name: ["CSCE 222"], when: ["9:35 – 10:50"], beside: false }, "the x has no room");
  assert.deepEqual(fitWords("CSCE 222", "9:35 – 10:50", 160, 3, size, (text) => text.length * 7, 0, false).beside, false, "in a narrow column it stands under it");
  assert.deepEqual(fitWords("CSCE 222", "9:35 – 10:50", 160, 1, size, (text) => text.length * 7, 0, false).beside, true, "but beside it where there is one line");
  assert.deepEqual(fit("ENGR 216 lab", 63, 4), { name: ["ENGR 216", "lab"], when: ["9:35 –", "10:50"], beside: false });
  assert.deepEqual(fit("ENGR 216 lab", 63, 2), { name: ["ENGR 216", "lab"], when: [], beside: false }, "the name goes before the time");
  assert.deepEqual(wrap("Finish the write-up", 49, 2, (t) => t.length * 7), { lines: ["Finish", "the wr…"], cut: true });
  assert.deepEqual(wrap("Thermodynamics", 49, 3, (t) => t.length * 7).lines, ["Thermod", "ynamics"]);
});

test("where the x has no room beside the whole time, its start does", () => {
  const size = { name: 14, when: 14 };
  const fit = (name, when, width, most = 1, spare = 0) => fitWords(name, when, width, most, size, (text) => text.length * 7, spare);
  // 20 letters are 140 px. The time steps 22 aside and may then come as near its name as 6.
  assert.equal(fit("CSCE 222", "9:35 – 10:50", 168).start, undefined);
  assert.deepEqual(fit("CSCE 222", "9:35 – 10:50", 167), { name: ["CSCE 222"], when: ["9:35 – 10:50"], beside: true, start: "9:35" });
  assert.equal(fit("CSCE 222", "9:35 – 10:50", 176, 1, 9).start, "9:35", "the edge's own room is none for the x");
  assert.equal(fit("CSCE 222", "9:35 – 10:50", 174, 3, 22).start, undefined, "in a wide one the x has its own room");
});

test("a drag keeps the length and stands on five minutes; it trades hours for whole days and back", () => {
  const timed = { mode: "move", at: { start: "2027-01-26T09:35", end: "2027-01-26T10:50" }, grab: { day: "2027-01-26", minute: 600, whole: false } };
  assert.deepEqual(carried(timed, { day: "2027-01-28", minute: 723, whole: false }), { start: "2027-01-28T11:40", end: "2027-01-28T12:55" });
  assert.deepEqual(carried(timed, { day: "2027-01-28", minute: null, whole: false }), { start: "2027-01-28T09:35", end: "2027-01-28T10:50" }, "a month's day keeps the time");
  assert.deepEqual(carried(timed, { day: "2027-01-28", minute: 480, whole: true }), { start: "2027-01-28", end: "2027-01-29" });
  assert.deepEqual(carried(timed, { day: "2027-01-26", minute: 1440, whole: false }), { start: "2027-01-26T22:45", end: "2027-01-27T00:00" }, "it stays on its day");
  const whole = { mode: "move", at: { start: "2027-01-25", end: "2027-01-28" }, grab: { day: "2027-01-26", minute: 480, whole: true } };
  assert.deepEqual(carried(whole, { day: "2027-01-29", minute: 480, whole: true }), { start: "2027-01-28", end: "2027-01-31" });
  assert.deepEqual(carried(whole, { day: "2027-01-29", minute: 601, whole: false }), { start: "2027-01-29T10:00", end: "2027-01-29T11:00" });
  const night = { mode: "move", at: { start: "2027-01-26T22:00", end: "2027-01-27T02:00" }, grab: { day: "2027-01-27", minute: 60, whole: false } };
  assert.deepEqual(carried(night, { day: "2027-01-28", minute: null, whole: false }), { start: "2027-01-27T22:00", end: "2027-01-28T02:00" });
  assert.deepEqual(carried(night, { day: "2027-01-28", minute: 480, whole: true }), { start: "2027-01-27", end: "2027-01-29" });
  const todo = { mode: "move", at: { start: "2027-01-26", end: null }, grab: null };
  assert.deepEqual(carried(todo, { day: "2027-01-26", minute: 902, whole: false }), { start: "2027-01-26T15:00", end: null });
  const end = { mode: "resize", at: timed.at, grab: timed.grab };
  assert.deepEqual(carried(end, { day: "2027-01-26", minute: 758, whole: false }), { start: "2027-01-26T09:35", end: "2027-01-26T12:40" });
  assert.deepEqual(carried(end, { day: "2027-01-26", minute: 100, whole: false }), { start: "2027-01-26T09:35", end: "2027-01-26T09:50" });
});

test("what is over is known by its end, a to-do by its tick", () => {
  const items = days([event("a", "Over", at(26, "09:00"), at(26, "10:30")), event("b", "On", at(26, "10:00"), at(26, "11:00")), event("c", "Yesterday", "2027-01-25", "2027-01-26"), event("d", "Today", "2027-01-26", "2027-01-27")],
    [task("t", "Late", "2027-01-20"), task("u", "Ticked", "2027-01-28", "done"), task("v", "Gone", "2027-01-28", "cancelled")]);
  const past = [...items.values()].flat().map((item) => [item.title, item.past]);
  assert.deepEqual(Object.fromEntries(past), { Over: true, On: false, Yesterday: true, Today: false, Late: false, Ticked: true });
});

test("the zoom begins on the outer page and ends on the inner one, each exactly where it rests", () => {
  const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.001, `${a} is not ${b}`));
  for (const [low, on] of [[0, { x: 22, y: 44, w: 311, h: 250 }], [1, { x: 0, y: 361, w: 1292, h: 138 }], [2, { x: 244, y: 40, w: 172, h: 706 }]]) {
    const [first, last] = [passing(low, 0, on, 1292, 830), passing(low, 1, on, 1292, 830)];
    close(first.far(400, 300), [400, 300]);
    close(last.near(400, 300), [400, 300]);
    assert.deepEqual([first.out, first.into, last.out, last.into], [1, 0, 0, 1]);
    close(last.far(on.x, on.y), [0, 0]);
  }
});

test("a notch or a pinch goes one level at a time and always comes to rest on one", () => {
  assert.deepEqual([depthOf("year"), depthOf("week"), depthOf("agenda"), depthOf("plan")], [0, 2, 1, 3]);
  assert.ok(wheelDepth(-120) > 0.2 && wheelDepth(-120) < 0.35 && wheelDepth(-4) > 0.04 && wheelDepth(3) < 0);
  let state = { depth: 2, aim: 2 };
  for (const _ of [1, 2, 3]) state = zoomed(state.depth, -0.1);
  assert.equal(state.aim, 1);
  assert.equal(zoomed(0, -1).aim, 0);
  assert.equal(zoomed(3, 0.4).aim, 3);
  assert.deepEqual([zoomed(0.9, -0.06, true).aim, zoomed(1.8, -0.1, true).aim, zoomed(2, -0.1, true).aim], [1, 1, 2], "two fingers rest on the nearest");
});

test("a zoom takes half a second, begins and ends slowly, and stands exactly where it was going", () => {
  assert.deepEqual([travelled(0), travelled(250), travelled(500), travelled(900)], [0, 0.5, 1, 1]);
  assert.ok(travelled(100) < 0.05 && travelled(400) > 0.95);
  assert.equal(travelled(260, 1, 260), 1, "less once a hand has done part of it");
  assert.ok(travelled(500, 2) < 1, "a little longer over two views");
});

test("words on a band read at 4.5:1 in every theme and on any colour, over or not", () => {
  const colours = [...THEMES.flatMap((theme) => theme.graph), "#8ab4f8", "#f2f2f2", "#123abc", "#000000", "#6e6e73", "#777777"];
  for (const color of colours) for (const fill of [color, faded(color)])
    assert.ok(contrast(fill, onBand(fill)) >= 4.5, `${color} as ${fill}: ${contrast(fill, onBand(fill))}`);
  assert.equal(hexOf("var(--c2)", THEMES[0].graph), THEMES[0].graph[1]);
  assert.equal(hexOf("rebeccapurple", THEMES[0].graph), THEMES[0].graph[0]);
});
