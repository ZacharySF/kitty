// The Focus looks' timer arithmetic. Run from web/: node --experimental-strip-types --test tests/looksFocus.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clockOf, presets, stepOf, stepsAround } from "../src/lib/home/looks/focus/focus.ts";

test("the looks: the owner's pick first, then the lab's other options in order, then the shipping widget", () => {
  const source = readFileSync(new URL("../src/lib/home/looks/focus/index.ts", import.meta.url), "utf8");
  const ids = [...source.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, ["pill-timers", "ring-percent", "standby-digits", "tonal-dial", "cycle-track", "study-queue", "classic"]);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]{0,19}$/);
  for (const label of source.matchAll(/label: "([^"]+)"/g)) assert.ok(label[1].split(" ").length <= 4, label[1]);
});

test("the pills offer the usual lengths with the configured one pressed", () => {
  assert.deepEqual(presets(1500), [{ minutes: 25, on: true }, { minutes: 50, on: false }, { minutes: 15, on: false }]);
  assert.deepEqual(presets(3000).map((item) => item.on), [false, true, false]);
});

test("a length set in Study that no pill offers takes the last pill", () => {
  assert.deepEqual(presets(40 * 60), [{ minutes: 25, on: false }, { minutes: 50, on: false }, { minutes: 40, on: true }]);
  assert.deepEqual(presets(undefined).map((item) => item.on), [false, false, false]);
});

test("clockOf pads minutes and seconds", () => {
  assert.equal(clockOf(1500), "25:00");
  assert.equal(clockOf(61), "01:01");
  assert.equal(clockOf(-3), "00:00");
});

test("a phase's step: priming, then focus and break in turn, counted by finished focus rounds", () => {
  assert.equal(stepOf("priming", 0), 0);
  assert.equal(stepOf("focus", 0), 1);
  assert.equal(stepOf("short_break", 1), 2);
  assert.equal(stepOf("focus", 1), 3);
  assert.equal(stepOf("short_break", 2), 4);
});

test("the steps around the running one: finished ones full, it part filled, the rest empty", () => {
  const lengths = { focus: 1500, rest: 300 };
  const idle = stepsAround(0, 0, 4, 2, lengths);
  assert.deepEqual(idle.map((step) => [step.phase, step.seconds, step.fill]), [["priming", 300, 0], ["focus", 1500, 0], ["short_break", 300, 0], ["focus", 1500, 0]]);
  const late = stepsAround(5, 0.5, 5, 2, lengths);
  assert.deepEqual(late.map((step) => [step.step, step.fill]), [[3, 1], [4, 1], [5, 0.5], [6, 0], [7, 0]]);
});
