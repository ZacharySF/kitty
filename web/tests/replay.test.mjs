// The page writes itself again (src/lib/ink/replay.ts): the order, the pace and the waits.
// node --experimental-strip-types --test tests/replay.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { FILM, doneAt, filmOf, planOf, reached, sceneAt } from "../src/lib/ink/replay.ts";
import { beganAt, cutStroke, inkElement } from "../src/lib/notesCanvas.ts";

const written = (id, at, took, extra = {}) => inkElement({ id, kind: "pen", nib: "even", layer: "default", color: "#fff", fill: "none", width: 3, ...(at === null ? {} : { at }), ...extra }, [0, 0, 1],
  Float32Array.from([0, 1, 2, 3, 4].flatMap((i) => [i * 20, i, 0.5, 0, 0, (took * i) / 4])), 1);
const ids = (plan) => plan.steps.map(({ e }) => e.id);

test("strokes play in the order they were written, not in which they lie", () => {
  const plan = planOf([written("c", 9000, 200), written("a", 1000, 300), { id: "word", kind: "text", layer: "default", x: 0, y: 0, w: 9, h: 9 }, written("b", 1400, 100)]);
  assert.deepEqual(ids(plan), ["a", "b", "c"]);
  assert.deepEqual(plan.steps.map(({ from, to }) => [from, to]), [[0, 300], [400, 500], [660, 860]], "a short wait stays, a long one is cut to 160 ms");
  assert.equal(plan.total, 860);
});

test("strokes from before times come first, as they lie, at a usual pace", () => {
  const old = { id: "old", kind: "pen", layer: "default", x: 0, y: 0, w: 120, h: 0, color: "#fff", fill: "none", width: 3, points: [[0, 0, 0.5], [120, 0, 0.5]] };
  const plan = planOf([written("new", 5, 100), old, written("packed", null, 80)]);
  assert.deepEqual(ids(plan), ["old", "packed", "new"]);
  assert.equal(plan.steps[0].to, 200);
  assert.equal(plan.steps[1].from, 360);
});

test("a full page is told in a minute and a half", () => {
  const plan = planOf(Array.from({ length: 4000 }, (_, i) => written(`s${i}`, i * 1000, 400)));
  assert.ok(Math.abs(plan.total / plan.speed - 90_000) < 1);
  assert.equal(planOf([written("a", 0, 400)]).speed, 1.6);
  assert.deepEqual(planOf([]), { steps: [], total: 0, speed: 1.6 });
});

test("where it stands is found at once, also when it is pulled back", () => {
  const plan = planOf([written("a", 0, 100), written("b", 100, 100), written("c", 200, 100)]);
  assert.deepEqual([0, 99, 100, 250, 300].map((now) => doneAt(plan, now)), [0, 0, 1, 2, 3]);
  const samples = Float32Array.from([0, 25, 50, 75, 100].flatMap((time) => [0, 0, 0, 0, 0, time + 40]));
  assert.deepEqual([0, 24, 25, 60, 500].map((after) => reached(samples, after)), [1, 1, 2, 3, 5]);
});

test("what an eraser left of a stroke is written when it was written", () => {
  const whole = written("a", 1000, 400), [first, second] = cutStroke(whole, [40, 2, 1], 6);
  const plan = planOf([second, written("b", 1250, 10), first]);
  assert.deepEqual(ids(plan), [first.id, second.id, "b"].sort((x, y) => (x === "b" ? 1250 : beganAt(x === first.id ? first : second)) - (y === "b" ? 1250 : beganAt(y === first.id ? first : second))));
  assert.ok(plan.steps.every(({ from, to }) => to - from < 400));
});

test("the pages of an exam take four minutes together, however many there are, one after the other", () => {
  const page = (n, from) => Array.from({ length: n }, (_, i) => written(`${from}-${i}`, from + i * 1000, 400));
  for (const pages of [[page(1, 0)], [page(300, 0), page(40, 1e6)], Array.from({ length: 80 }, (_, i) => page(30, i * 1e6))]) {
    const film = filmOf(pages), last = pages.length - 1, end = sceneAt(film, FILM);
    assert.deepEqual([end.page, end.now], [last, film.plans[last].total]);
    // The last page is written to its end only at the end, and stays for a moment.
    const ready = film.starts[last] + film.plans[last].total / film.speed;
    assert.ok(ready < FILM && FILM - ready <= 900.001, `${pages.length}: ${ready}`);
    assert.ok(film.starts.every((from, i) => !i || from > film.starts[i - 1]));
  }
});
test("pulled to any moment the page of that moment is there, as far as it was written then", () => {
  const film = filmOf([[written("a", 0, 1000)], [written("b", 9000, 3000)]]), writes = FILM - 1800;
  assert.ok(Math.abs(film.starts[1] - (writes / 4 + 900)) < 1);
  assert.equal(sceneAt(film, 0).now, 0);
  assert.ok(Math.abs(sceneAt(film, writes / 8).now - 500) < 1);
  assert.deepEqual(sceneAt(film, film.starts[1] - 400), { page: 0, now: 1000 });
  assert.ok(Math.abs(sceneAt(film, film.starts[1] + writes / 4).now - 1000) < 1);
});
