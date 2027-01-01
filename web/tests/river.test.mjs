import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cellsOf, goneAt, hasPassed, layRiver, OUT, spotAt, tripOf } from "../src/lib/track/river.ts";

const DAY = 86_400_000, NOW = Date.parse("2026-12-31T12:00:00Z");
/** The same numbers every time, from 0 to 1. */
const dice = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
/** So many invented applications; `shares` says how many of them had a test, then an interview, then an offer, and how many were turned down. */
function trips(count, seed = 7, shares = [0.25, 0.4, 0.4, 0.35]) {
  const roll = dice(seed);
  return Array.from({ length: count }, (_, id) => {
    let reached = 0;
    while (reached < 3 && roll() < shares[reached]) reached++;
    return { id: id + 1, sent: 100 + Math.floor(roll() * 120), reached, leaves: roll() < shares[3], dim: false, took: Math.floor(roll() * 50) };
  });
}
const SIZES = [[1280, 680], [1280, 790], [1536, 770], [1920, 980], [1920, 1140], [1116, 770]].map(([width, height]) => ({ width, height, cell: 2 }));
/** The last two, dozens of offers turned down, only for as many as there is room for. */
const MIXES = [undefined, [0, 0, 0, 0], [0, 0, 0, 1], [1, 1, 1, 0], [1, 1, 0, 0], [0.5, 0.4, 0.4, 0.6], [0.6, 0.6, 0.6, 0.6], [1, 1, 1, 1]];
/** The height of a course at `x`, or nothing where it does not run. */
function at({ way }, x) {
  const n = way.x.findIndex((value) => value >= x);
  if (n < 0 || (!n && way.x[0] > x)) return null;
  if (!n) return way.y[0];
  const t = (x - way.x[n - 1]) / (way.x[n] - way.x[n - 1] || 1);
  return way.y[n - 1] + (way.y[n] - way.y[n - 1]) * t;
}
/** What is wrong with a river, in words. */
function faults({ places, dot, stops }, { width, height, cell }) {
  const wrong = [], across = dot * cell;
  for (const [n, a] of places.entries()) {
    if (a.x < across || a.x > width - across || a.y < 50 + across || a.y > height - 24) wrong.push(`${a.id} is outside: ${a.x} ${a.y}`);
    const limit = a.leaves ? [stops[a.reached] + 60, width] : a.reached ? [stops[a.reached] - 100, stops[a.reached]] : [0, stops[1] - 100];
    if (a.x < limit[0] || a.x > limit[1] + 0.01) wrong.push(`${a.id} is not at its stop ${a.reached}: ${a.x}`);
    for (const b of places.slice(n + 1)) if (Math.abs(a.x - b.x) < across && Math.abs(a.y - b.y) < across) wrong.push(`${a.id} lies on ${b.id}`);
  }
  const moving = places.filter(({ way }) => way.x.length > 1), side = new Map();
  for (let x = 0; x <= width; x += places.length > 60 ? 16 : 6) {
    const here = moving.map((place) => [place.id, at(place, x)]).filter(([, y]) => y !== null);
    for (const [n, [a, ya]] of here.entries()) for (const [b, yb] of here.slice(n + 1)) {
      // Less than half a px is nothing to see: a course is drawn in pieces.
      if (Math.abs(ya - yb) < 0.5) continue;
      const key = a * 1e4 + b, over = ya < yb;
      if (side.has(key) && side.get(key) !== over) wrong.push(`${a} crosses ${b} at ${x}`);
      side.set(key, over);
    }
  }
  return wrong.slice(0, 5);
}

for (const count of [1, 3, 14, 60, 300]) test(`${count} applications stand apart, each at its stop, and no course crosses another`, () => {
  for (const size of SIZES) for (const [n, mix] of (count > 60 ? MIXES.slice(0, -2) : MIXES).entries()) for (const seed of count > 60 ? [7] : [7, 11, 23]) {
    const river = layRiver(trips(count, seed, mix), size);
    assert.equal(river.places.length, count);
    assert.deepEqual(faults(river, size), [], `${count} in ${size.width} x ${size.height}, mix ${n}, seed ${seed}`);
  }
});

test("few stand larger and further apart, many smaller and closer", () => {
  const size = { width: 1536, height: 770, cell: 2 }, [few, drawn, many] = [3, 60, 300].map((count) => layRiver(trips(count, 7, [0, 0, 0, 0]), size));
  assert.deepEqual([few.dot, drawn.dot, many.dot], [7, 5, 4]);
  const apart = ({ places }) => Math.min(...places.flatMap((a, n) => places.slice(n + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
  assert.ok(apart(few) > apart(drawn) && apart(drawn) > apart(many));
});

test("the same applications, given what is remembered, stand where they stood", () => {
  const size = SIZES[2], all = trips(60), first = layRiver(all, size), again = layRiver(all.toReversed(), size, first.memory);
  assert.deepEqual(new Map(again.places.map(({ id, x, y }) => [id, [x, y]])), new Map(first.places.map(({ id, x, y }) => [id, [x, y]])));
});

test("one that goes on leaves the field as it is, and the river stays right", () => {
  const size = SIZES[2];
  let all = trips(60), river = layRiver(all, size);
  const field = () => new Map(river.places.filter(({ way }) => way.x.length === 1).map(({ id, x, y }) => [id, [x, y].join()]));
  for (const [step, next] of [[1, {}], [2, {}], [3, {}], [3, { leaves: true }], [0, {}]].entries()) {
    const before = field(), id = all.find((trip) => !trip.leaves && !trip.reached)?.id ?? 1, mover = step ? 30 : id;
    all = all.map((trip) => (trip.id === mover ? { ...trip, reached: next[0], leaves: false, ...next[1] } : trip));
    river = layRiver(all, size, river.memory);
    assert.deepEqual(faults(river, size), [], `step ${step}`);
    for (const [one, where] of field()) if (one !== mover && before.has(one)) assert.equal(where, before.get(one), `${one} moved`);
  }
  // Another one is sent: all of them find a seat.
  river = layRiver([...all, { ...all[0], id: 99, reached: 0, leaves: false }], size, river.memory);
  assert.deepEqual(faults(river, size), []);
});

test("they set off and all stand in the end; a number counts who came past", () => {
  const { places } = layRiver(trips(60), SIZES[2]), count = (time, stop) => places.filter((place) => hasPassed(place, stop, goneAt(place, time))).length;
  assert.deepEqual([0, 1, 2, 3].map((stop) => count(0, stop)), [60, 0, 0, 0]);
  assert.deepEqual([1, 2, 3].map((stop) => count(1, stop)), [1, 2, 3].map((stop) => places.filter(({ reached }) => reached >= stop).length));
  for (const place of places) {
    const end = spotAt(place.way, goneAt(place, 1));
    assert.ok(Math.hypot(end.x - place.x, end.y - place.y) < 0.01);
    assert.equal(place.way.leg.includes(OUT), place.leaves);
  }
});

test("a card says how far it got: a skipped stage was passed, a no leaves after the last one, no answer stays", () => {
  const day = (n) => new Date(NOW - n * DAY).toISOString(), moved = (...moves) => moves.map(([to_status, ago]) => ({ to_status, occurred_at: day(ago) }));
  const trip = (status, ...moves) => tripOf({ job_id: 1, status, applied_at: day(40), moves: moved(["applied", 40], ...moves) }, NOW);
  const { reached, leaves, dim, took } = trip("applied");
  assert.deepEqual([reached, leaves, dim, took], [0, false, false, 0]);
  assert.deepEqual([trip("offer", ["offer", 3]).reached, trip("offer", ["offer", 3]).took], [3, 37]);
  const no = trip("rejected", ["interview", 20], ["rejected", 12]);
  assert.deepEqual([no.reached, no.leaves, no.took], [2, true, 8]);
  // Put back by hand: it stands where it is now.
  assert.equal(trip("oa", ["interview", 20], ["oa", 10]).reached, 1);
  assert.equal(trip("withdrawn", ["withdrawn", 1]).leaves, true);
  const silent = trip("ghosted", ["oa", 30], ["ghosted", 2]);
  assert.deepEqual([silent.reached, silent.leaves, silent.dim], [1, false, true]);
  // Chosen this moment, the server has not said so yet.
  assert.equal(trip("rejected", ["oa", 10]).took, 10);
});

test("a dot is round and opens from its middle; five across it is the drawing's", () => {
  assert.equal(cellsOf(5).length, 21);
  assert.deepEqual(cellsOf(5)[0], [2, 2]);
  assert.deepEqual([3, 4, 6, 7].map((across) => cellsOf(across).length), [9, 12, 32, 37]);
});
