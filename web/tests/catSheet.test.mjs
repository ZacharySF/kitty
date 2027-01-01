import { test } from "node:test";
import assert from "node:assert/strict";
import { blinkAt, FRAMES, frameAt, RATE } from "../src/lib/home/catSheet.ts";

test("she breathes in and out without a jump, asleep and awake in frames of their own", () => {
  const asleep = new Set(), awake = new Set();
  for (const [up, seen] of [[0, asleep], [1, awake]])
    for (let beat = 0; beat < 400; beat++) {
      const at = frameAt(up, beat);
      assert.ok(Number.isInteger(at) && at >= 0 && at < FRAMES);
      assert.ok(Math.abs(at - frameAt(up, beat + 1)) <= 1, `a jump after ${beat}`);
      seen.add(at);
    }
  assert.equal(frameAt(0, 0), frameAt(0, 4 * RATE), "a breath takes four seconds");
  assert.equal([...asleep].filter((at) => awake.has(at)).length, 0);
});

test("her head goes up step by step, in frames that are neither", () => {
  const way = Array.from({ length: 99 }, (_, i) => frameAt((i + 1) / 100, 0));
  for (let i = 1; i < way.length; i++) assert.ok(way[i] === way[i - 1] || way[i] === way[i - 1] + 1);
  assert.ok(way[0] > frameAt(1, 12) && way.at(-1) < FRAMES);
});

test("she blinks only awake, three pictures long, with her eyes shut in the middle one", () => {
  const beats = Array.from({ length: 640 }, (_, beat) => beat);
  assert.ok(beats.every((beat) => blinkAt(0, beat) === null && blinkAt(0.5, beat) === null));
  const shut = beats.filter((beat) => blinkAt(1, beat) !== null);
  assert.equal(shut.length, 30);
  const [half, closed, again] = shut.slice(0, 3).map((beat) => blinkAt(1, beat));
  assert.ok(half === again && closed !== half && closed < FRAMES && half < FRAMES);
});
