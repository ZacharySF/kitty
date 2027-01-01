// What Home shows of a running focus, in numbers.
// Run with Node >=22.6: node --experimental-strip-types --test tests/focusFace.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { dotFor, dotsAt, greyOn, inOrder, lightAt, minutesOf } from "../src/lib/home/focusFace.ts";

test("as many of her dots come every second, and none is missing at the end", () => {
  const ALL = 11854, LONG = 1500, at = (left) => dotsAt(left, LONG, ALL);
  assert.equal(at(LONG), 0);
  assert.equal(at(0), ALL);
  for (let left = LONG; left > 0; left--) {
    const came = at(left - 1) - at(left);
    assert.ok(came === 7 || came === 8, `${came} with ${left} s to go`);
  }
  // The server's answer may be a moment past either end.
  assert.equal(at(LONG + 2), 0);
  assert.equal(at(-2), ALL);
});

test("each lit cell comes once, a bright one rather before a dim one, and the same way every time", () => {
  const light = Uint8Array.from({ length: 4000 }, (_, cell) => (cell % 4 ? 0 : cell % 8 ? 20 : 240)), order = inOrder(light);
  assert.equal(order.length, 1000);
  assert.equal(new Set(order).size, 1000);
  assert.ok(order.every((cell) => light[cell]));
  const early = [...order.slice(0, 300)].filter((cell) => light[cell] === 20).length;
  assert.ok(early > 290, `${early} of the first 300 are bright`);
  assert.deepEqual(inOrder(light), order);
});

test("it gets light evenly in the last minute, and the minutes stay legible on it", () => {
  assert.deepEqual([600, 60, 45, 30, 0, -1].map(lightAt), [0, 0, 0.25, 0.5, 1, 1]);
  assert.equal(greyOn(0), "rgb(134 134 139)");
  assert.equal(greyOn(0.4), "rgb(134 134 139)");
  assert.equal(greyOn(1), "rgb(11 11 11)");
});

test("her dots are whole device pixels, as large as drawn where there is room", () => {
  assert.equal(dotFor(1536, 830, 1), 3);
  assert.equal(dotFor(1536, 830, 1.25), 4);
  assert.equal(dotFor(390, 780, 3), 3);
  assert.equal(dotFor(200, 200, 1), 1);
});

test("the minutes", () => {
  assert.deepEqual([1500, 825, 61, 9, 0].map(minutesOf), ["25:00", "13:45", "1:01", "0:09", "0:00"]);
});
