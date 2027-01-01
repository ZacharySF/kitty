// The sky outside (lib/themes/sky/stars.ts, lib/themes/place.ts): where a star stands over a place at a minute is
// cross-checked against the design lab's own reference script (design-lab/labs/rika/own-themes/refs/data/sky/sky.py,
// run offline for a handful of catalogue rows, a made-up instant and Greenwich — none of it his real place or time, so
// the numbers below hold regardless of when this runs).
// Run: node --experimental-strip-types --test tests/skyStars.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { lens, place } from "../src/lib/themes/sky/stars.ts";
import { sidereal } from "../src/lib/themes/sun.ts";
import { placeOf, homeOf } from "../src/lib/themes/place.ts";
import catalogue from "../src/lib/themes/sky/catalogue.json" with { type: "json" };

const RAD = Math.PI / 180;
// A fixed instant, tied to no real date; Greenwich (51.48 N, 0), its window-width stereographic lens.
const MS = Date.UTC(2031, 2, 20, 21, 0, 0);
const LAT = 51.48;
const VIEW = lens(1536, 830);
const turned = (ms) => sidereal(ms) + 0 * RAD; // longitude 0

/** Rows of catalogue.json, by index, with sky.py's own answer for each at the instant above. */
const CASES = [
  // index, altitude degrees, px, py, seen
  [388, 51.406868, 759.1978, 255.3916, true], // Polaris
  [50, 42.332535, 647.973, 354.3438, true],
  [1200, 27.03285, -195.1961, 6.0744, true],
  [4000, -18.795685, null, null, false],
  [7000, -45.131082, null, null, false],
  [8000, -71.335971, null, null, false],
];

test("sidereal time turns by about 15 degrees an hour", () => {
  const deg = (ms) => sidereal(ms) / RAD;
  const delta = ((deg(MS + 3_600_000) - deg(MS) + 360) % 360);
  assert.ok(Math.abs(delta - 15.0411) < 0.01, `turned ${delta.toFixed(4)} degrees in an hour`);
});

test("a star's place matches the lab's own sky.py for a handful of catalogue rows", () => {
  const t = turned(MS);
  for (const [index, altExpected, pxExpected, pyExpected, seenExpected] of CASES) {
    const [ra, dec] = catalogue[index];
    const star = { ra: ra * RAD, sin: Math.sin(dec * RAD), cos: Math.cos(dec * RAD) };
    const at = place(star, t, LAT, VIEW);
    assert.equal(!!at, seenExpected, `row ${index}: seen`);
    if (!at) continue;
    assert.ok(Math.abs(at.high - altExpected) < 0.01, `row ${index}: altitude ${at.high} vs ${altExpected}`);
    assert.ok(Math.abs(at.x - pxExpected) < 0.1, `row ${index}: x ${at.x} vs ${pxExpected}`);
    assert.ok(Math.abs(at.y - pyExpected) < 0.1, `row ${index}: y ${at.y} vs ${pyExpected}`);
  }
});

test("Polaris stands as high as the place's own latitude, due north", () => {
  const [ra, dec] = catalogue[388];
  const star = { ra: ra * RAD, sin: Math.sin(dec * RAD), cos: Math.cos(dec * RAD) };
  const at = place(star, turned(MS), LAT, VIEW);
  assert.ok(at, "Polaris is up at this latitude");
  assert.ok(Math.abs(at.high - LAT) < 1, `Polaris at ${at.high.toFixed(2)} degrees, latitude ${LAT}`);
  // Due north, near enough: Polaris's dec is 89.264, not 90, so it drifts a little round the true
  // pole over the day; close to the window's own centre within the lens, never far off it.
  assert.ok(Math.abs(at.x - VIEW.width / 2) < 15, `Polaris x ${at.x.toFixed(1)}, window centre ${VIEW.width / 2}`);
});

test("one made-up place's latitude puts Polaris at its own height, far south too", () => {
  for (const latitude of [51.48, -33.87, 5]) {
    const [ra, dec] = catalogue[388];
    const star = { ra: ra * RAD, sin: Math.sin(dec * RAD), cos: Math.cos(dec * RAD) };
    const at = place(star, turned(MS), latitude, VIEW);
    if (latitude > 0) {
      assert.ok(at, `Polaris is up north of the equator (lat ${latitude})`);
      assert.ok(Math.abs(at.high - latitude) < 1, `lat ${latitude}: Polaris at ${at.high.toFixed(2)}`);
    } else {
      assert.equal(at, null, `Polaris stays below the horizon south of the equator (lat ${latitude})`);
    }
  }
});

test("placeOf reads 'latitude, longitude', a known city, or falls back to the computer's time zone", () => {
  assert.deepEqual(placeOf("51.48, 0", "Africa/Abidjan"), { name: "51.48, 0", latitude: 51.48, longitude: 0 });
  assert.deepEqual(placeOf("new york", "Africa/Abidjan"), { name: "New York", latitude: 40.71, longitude: -74.01 });
  assert.equal(placeOf("nowhere at all", "Africa/Abidjan"), null);
  assert.equal(placeOf("91, 0", "Africa/Abidjan"), null, "no latitude past 90");
  assert.deepEqual(placeOf("", "America/New_York"), homeOf("America/New_York"), "empty text is the zone's own city");
  assert.deepEqual(homeOf("Pacific/Nowhere_Made_Up"), { name: "Greenwich", latitude: 51.48, longitude: 0 }, "an unknown zone falls back to Greenwich");
});
