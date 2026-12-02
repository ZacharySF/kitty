// The Goals and Flashcards widget looks (src/lib/home/looks/goals, src/lib/home/looks/cards):
// their look lists and the pure helpers that turn the goals and flashcards routes into what
// the looks draw. Synthetic data only.
// node --test tests/looksGoalsCards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { LOOKS as GOAL_LOOKS } from "../src/lib/home/looks/goals/index.ts";
import { LOOKS as CARD_LOOKS } from "../src/lib/home/looks/cards/index.ts";
import { activeGoals, daysShort, goalIcon, goalSteps, measureLine, soonest } from "../src/lib/home/looks/goals/view.ts";
import { caughtUp, dueTomorrow, minutesLeft, queueParts, queueTotal, reviewedDays, topDecks } from "../src/lib/home/looks/cards/view.ts";

const goal = (id, extra = {}) => ({
  id, title: `Goal ${id}`, why: "", target_date: null, status: "active", measures: [], progress: 0, days_left: null,
  links_count: 0, suggestions_count: 0, revision: 1, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", ...extra,
});
const measure = (extra = {}) => ({ id: "m", label: "Applications sent", target: 30, unit: "", current: 12, auto: null, computed: false, ...extra });

test("each list opens on the owner's pick, then the lab's other options, then the shipping widget", () => {
  assert.deepEqual(GOAL_LOOKS.map((look) => look.id), ["battery-bars", "rings", "big-number", "tonal-tiles", "pill-rows", "hero-goal", "classic"]);
  assert.deepEqual(CARD_LOOKS.map((look) => look.id), ["battery-bars", "rings", "big-number", "tonal-tiles", "pill-rows", "card-stack", "classic"]);
  for (const look of [...GOAL_LOOKS, ...CARD_LOOKS]) {
    assert.match(look.id, /^[a-z][a-z0-9-]{0,19}$/);
    assert.ok(look.label.split(/\s+/).length <= 4, `"${look.label}" is longer than four words`);
    assert.equal(typeof look.load, "function");
  }
});

test("home shows the first three active goals, as the shipping widget does", () => {
  const all = [goal(1), goal(2, { status: "paused" }), goal(3), goal(4), goal(5, { status: "done" }), goal(6)];
  assert.deepEqual(activeGoals(all).map((item) => item.id), [1, 3, 4]);
});

test("days left read short: 90d left, today, past due, nothing without a date", () => {
  assert.equal(daysShort(90), "90d left");
  assert.equal(daysShort(0), "today");
  assert.equal(daysShort(-3), "past due");
  assert.equal(daysShort(null), "");
});

test("a goal's measure line counts its first measure: '12 of 30 applications sent', '33 of 60 min'", () => {
  assert.equal(measureLine(goal(1, { measures: [measure()] })), "12 of 30 applications sent");
  assert.equal(measureLine(goal(1, { measures: [measure({ label: "Study time", unit: "min", current: 33, target: 60 })] })), "33 of 60 min");
  assert.equal(measureLine(goal(1, { measures: [measure({ label: "CHEM labs", current: 2.5, target: 8 })] })), "2.5 of 8 CHEM labs");
  assert.equal(measureLine(goal(1)), "");
});

test("a goal's glyph follows what its first measure counts", () => {
  assert.equal(goalIcon(goal(1, { measures: [measure({ auto: "applications" })] })), "applications");
  assert.equal(goalIcon(goal(1, { measures: [measure({ auto: "study_minutes" })] })), "study");
  assert.equal(goalIcon(goal(1, { measures: [measure({ auto: "tasks_done" })] })), "check");
  assert.equal(goalIcon(goal(1, { measures: [measure({ auto: "math_mastered" })] })), "math");
  assert.equal(goalIcon(goal(1, { measures: [measure()] })), "goals");
  assert.equal(goalIcon(goal(1)), "goals");
});

test("the hero's ticks are its one measure's steps when they are few and whole, else twenty shares of its progress", () => {
  assert.deepEqual(goalSteps(goal(1, { progress: 0.4, measures: [measure()] })), { count: 30, done: 12 });
  assert.deepEqual(goalSteps(goal(1, { progress: 0.55, measures: [measure({ target: 60, current: 33, unit: "min" })] })), { count: 20, done: 11 });
  assert.deepEqual(goalSteps(goal(1, { progress: 1, measures: [measure({ target: 10, current: 14 })] })), { count: 10, done: 10 });
  assert.deepEqual(goalSteps(goal(1, { progress: 0.3, measures: [measure(), measure({ id: "n" })] })), { count: 20, done: 6 });
  assert.deepEqual(goalSteps(goal(1)), { count: 20, done: 0 });
});

test("the soonest goal is the one due first; past due comes before due, undated goals last", () => {
  assert.equal(soonest([goal(1, { days_left: 90 }), goal(2, { days_left: 12 }), goal(3)]).id, 2);
  assert.equal(soonest([goal(1, { days_left: 4 }), goal(2, { days_left: -1 })]).id, 2);
  assert.equal(soonest([goal(1), goal(2)]).id, 1);
  assert.equal(soonest([]), undefined);
});

const stats = (extra = {}) => ({ total: 120, due: 20, new: 4, learning: 5, review: 15, streak: 3, suspended: 0, leeches: 0, ...extra });

test("today's queue splits as the Flashcards page does, learning, review then new, leaving out empty parts", () => {
  assert.deepEqual(queueParts(stats()).map((part) => [part.key, part.label, part.n]), [["learning", "Learning", 5], ["review", "Review", 15], ["new", "New", 4]]);
  assert.deepEqual(queueParts(stats({ learning: 0, due: 15 })).map((part) => part.key), ["review", "new"]);
  assert.equal(queueTotal(stats()), 24);
  for (const part of queueParts(stats())) assert.match(part.tone, /^var\(--/);
});

test("caught up means nothing due and nothing new waiting", () => {
  assert.equal(caughtUp(stats()), false);
  assert.equal(caughtUp(stats({ due: 0, learning: 0, review: 0 })), false, "four new cards still wait");
  assert.equal(caughtUp(stats({ due: 0, learning: 0, review: 0, new: 0 })), true);
});

const memory = (extra = {}) => ({
  forecast: [{ day: "2026-12-02", review: 15, learning: 5 }, { day: "2026-12-03", review: 14, learning: 4 }],
  retention: { decay: 0.5, target: 0.9, stability: null, measured: [] },
  maturity: { new: 4, learning: 5, young: 50, mature: 61 },
  heatmap: Array.from({ length: 20 }, (_, index) => ({ day: `d${index}`, reviews: index })),
  streak: 3,
  queue: { learning: 5, review: 15, new: 4, suspended: 0, leeches: 0, buried: 0, seconds_per_card: 22.5 },
  ...extra,
});

test("the time left is the whole queue at the recent pace, and unknown without recent reviews", () => {
  assert.equal(minutesLeft(stats(), memory()), 9);
  assert.equal(minutesLeft(stats({ learning: 0, review: 0, new: 1, due: 0 }), memory()), 1, "never less than a minute");
  assert.equal(minutesLeft(stats(), memory({ queue: { ...memory().queue, seconds_per_card: null } })), null);
  assert.equal(minutesLeft(stats(), null), null);
});

test("tomorrow's count is the forecast's second day; the reviewed line is the last fourteen days, today last", () => {
  assert.equal(dueTomorrow(memory()), 18);
  assert.equal(dueTomorrow(memory({ forecast: [] })), null);
  assert.equal(dueTomorrow(null), null);
  assert.deepEqual(reviewedDays(memory()), [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.deepEqual(reviewedDays(null), []);
});

const deck = (id, name, due, extra = {}) => ({ id, name, parent_id: null, archived: 0, due, new: 0, learning: 0, review: due, ...extra });

test("home's decks are the top-level ones still in use, most due first, three at most", () => {
  const decks = [
    deck(1, "Default", 0),
    deck(2, "CHEM 117", 11),
    deck(3, "CHEM 117::Acids", 6, { parent_id: 2 }),
    deck(4, "MATH 251", 8),
    deck(5, "Old", 30, { archived: 1 }),
    deck(6, "Frontend", 5),
  ];
  assert.deepEqual(topDecks(decks).map((item) => item.name), ["CHEM 117", "MATH 251", "Frontend"]);
  assert.deepEqual(topDecks([deck(1, "B", 0), deck(2, "A", 0)]).map((item) => item.name), ["A", "B"], "a tie reads by name");
});
