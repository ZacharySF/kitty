import { test } from "node:test";
import assert from "node:assert/strict";
import { PATTERNS, cells } from "../src/lib/dither.ts";

const filled = (rows) => rows.map((row) => row.filter(Boolean).length);
const sum = (counts) => counts.reduce((a, b) => a + b, 0);

test("a ramp thins from its foot to nothing at the top, never gaining dots on the way up", () => {
  for (const [name, { side }] of Object.entries(PATTERNS)) {
    const counts = filled(cells(name, 24, (at) => at * at));
    assert.equal(counts.length, 24);
    assert.ok(counts.every((count) => count >= 0 && count <= side));
    assert.ok(counts[0] <= side / 64, `${name}: the top row has dots`);
    assert.ok(counts.at(-1) >= 0.75 * side, `${name}: the foot is thin (${counts.at(-1)} of ${side})`);
    // Two neighbouring rows hold different thresholds, so compare four-row blocks.
    const blocks = [0, 4, 8, 12, 16, 20].map((from) => sum(counts.slice(from, from + 4)));
    for (let at = 1; at < blocks.length; at += 1) assert.ok(blocks[at] >= blocks[at - 1], `${name}: the ramp dips at block ${at}: ${blocks}`);
  }
});

test("a flat tile holds the share of cells it is asked for", () => {
  for (const [name, { side }] of Object.entries(PATTERNS)) for (const share of [0, 0.25, 0.5, 1])
    assert.ok(Math.abs(sum(filled(cells(name, side, () => share))) / side ** 2 - share) < 0.01, `${name} at ${share}`);
  assert.ok(filled(cells("ordered", 8, () => 0.5)).every((count) => count === 4), "half the cells do not fall evenly on the rows");
});

test("the grain keeps its dots apart: at a light share no dot has a neighbour beside or below it", () => {
  const { side } = PATTERNS.grain;
  const rows = cells("grain", side, () => 0.12);
  const touching = sum(rows.map((row, y) => row.filter((on, x) => on && (row[(x + 1) % side] || rows[(y + 1) % side][x])).length));
  assert.ok(touching <= 4, `${touching} dots touch another`);
});
