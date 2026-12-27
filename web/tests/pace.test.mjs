// What follows the pointer keeps to the screen's pace (src/lib/pace.ts), and so do drags onto drop zones (src/lib/pointerDrag.ts).
// node --experimental-strip-types --test tests/pace.test.mjs
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { keepUp, perFrame } from "../src/lib/pace.ts";
import { beginDrag } from "../src/lib/pointerDrag.ts";

/** A page whose pictures are drawn by hand. */
let due, asked;
beforeEach(() => {
  [due, asked] = [new Map(), 0];
  let count = 0;
  globalThis.requestAnimationFrame = (run) => (due.set(++count, run), count);
  globalThis.cancelAnimationFrame = (id) => void due.delete(id);
  globalThis.window = new EventTarget();
  globalThis.document = { elementFromPoint: (x) => (asked++, { closest: () => ({ getAttribute: () => (x < 100 ? "left" : "right") }) }) };
});
afterEach(() => { mock.reset(); for (const name of ["requestAnimationFrame", "cancelAnimationFrame", "window", "document"]) delete globalThis[name]; });
function picture() {
  const now = [...due.values()];
  due.clear();
  for (const run of now) run();
}
const pointer = (type, x, y = 0) => window.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y }));
const press = (x) => ({ button: 0, clientX: x, clientY: 0 });

test("however many moves come before a picture, the newest is followed, once", () => {
  const at = [];
  const follow = perFrame((x) => at.push(x));
  for (const x of [1, 2, 3]) follow(x);
  assert.deepEqual(at, []);
  picture();
  picture();
  assert.deepEqual(at, [3]);
});

test("letting go lands at the last move at once; with none waiting, nothing moves", () => {
  const at = [];
  const follow = perFrame((x) => at.push(x));
  follow.flush();
  follow(4);
  follow(5);
  follow.flush();
  follow.flush();
  picture();
  assert.deepEqual(at, [5]);
});

test("a drag called off leaves nothing to follow", () => {
  const at = [];
  const follow = perFrame((x) => at.push(x));
  follow(6);
  follow.stop();
  picture();
  assert.deepEqual(at, []);
});

/** What a divider does at a step: `did` says whether the page was laid out or held. A picture of a long page is late. */
function divider(page) {
  mock.timers.enable({ apis: ["setTimeout"] });
  let time = 0;
  mock.method(performance, "now", () => time);
  const did = [];
  let laid = false;
  const beside = keepUp(() => { laid = true; did.push("lay"); }, () => did.push("hold"));
  const move = perFrame(beside);
  /** One picture, and what it takes. */
  const next = () => { laid = false; picture(); time += laid && page.long ? 40 : 16; };
  return { did, beside, next, step: () => { move(); next(); }, rest: (ms) => mock.timers.tick(ms) };
}

test("beside a divider, a page that is laid out in time follows at every step", () => {
  const { did, step } = divider({ long: false });
  for (let i = 0; i < 4; i += 1) step();
  assert.deepEqual(did, ["lay", "lay", "lay", "lay"]);
});

test("one that is late is held, and laid out where the hand rests", () => {
  const { did, step, next, rest } = divider({ long: true });
  for (let i = 0; i < 3; i += 1) step();
  assert.deepEqual(did.splice(0), ["lay", "hold", "hold"]);
  rest(100);
  step();
  rest(100);
  next();
  assert.deepEqual(did.splice(0), ["hold"], "the hand was still moving");
  rest(20);
  next();
  assert.deepEqual(did.splice(0), ["lay"]);
  step();
  assert.deepEqual(did, ["hold"], "it was late again");
});

test("it follows again at every step once it is laid out in time", () => {
  const page = { long: true };
  const { did, step, next, rest } = divider(page);
  step();
  step();
  page.long = false;
  rest(120);
  next();
  did.length = 0;
  step();
  step();
  assert.deepEqual(did, ["lay", "lay"]);
});

test("let go, the page is laid out at once, and only once; called off, not at all", () => {
  const { did, beside, step, next, rest } = divider({ long: true });
  step();
  step();
  did.length = 0;
  beside.settle();
  rest(200);
  next();
  assert.deepEqual(did.splice(0), ["lay"]);
  step();
  rest(120);
  beside.stop();
  next();
  assert.deepEqual(did, ["hold"]);
});

test("a drag onto a drop zone looks once a picture at what is under it, and lands on the last", () => {
  const seen = [];
  beginDrag(press(10), { start: () => seen.push("start"), move: (x, _y, zone) => seen.push([x, zone]), drop: (zone, x) => seen.push(["drop", x, zone]) });
  for (const x of [20, 40, 60]) pointer("pointermove", x);
  assert.deepEqual([seen, asked], [["start"], 0]);
  picture();
  assert.deepEqual([seen, asked], [["start", [60, "left"]], 1]);
  pointer("pointermove", 160);
  pointer("pointerup", 160);
  assert.deepEqual(seen.slice(2), [[160, "right"], ["drop", 160, "right"]]);
  picture();
  assert.equal(seen.length, 4, "it moved after it was let go");
});

test("Escape calls a drag off, with a move still waiting", () => {
  const seen = [];
  beginDrag(press(10), { move: () => seen.push("move"), drop: () => seen.push("drop"), cancel: () => seen.push("cancel") });
  pointer("pointermove", 40);
  window.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" }));
  picture();
  assert.deepEqual(seen, ["cancel"]);
});
