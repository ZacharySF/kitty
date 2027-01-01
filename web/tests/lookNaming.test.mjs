// The name of a look in a sentence, typed and as the ear writes it.
// Run with Node >=22.6: node --experimental-strip-types --test tests/lookNaming.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { THEMES } from "../src/lib/themes/catalog.ts";
import { lookNamed } from "../src/lib/themes/naming.ts";

const heard = (text) => lookNamed(text, THEMES, true), typed = (text) => lookNamed(text, THEMES);

test("every look answers to its own name, typed and heard", () => {
  for (const { id, label } of THEMES) for (const way of [label, label.toUpperCase(), `${label}.`, `put on ${label}`, `Change to ${label}!`, `wear the ${label} theme`, `${label} look`]) {
    assert.equal(typed(way), id, way);
    assert.equal(heard(way), id, way);
  }
});

test("what is heard in place of a name is that look", () => {
  const ways = {
    c: ["C.", "See.", "sea", "put on see"], pretti: ["Pretty.", "the pretty theme"], bloodluxe: ["blood lux", "Blood looks.", "blood luxe", "Blood-luxe"], halfblood: ["Half-blood."],
    red: ["Read.", "wear read"], speed: ["Speed."], "cram-sky": ["cram sky", "Crams sky", "CRAM's sky."], sky: ["sky outside", "The sky outside."], desktop: ["my desktop", "Your desktop."], kitty: ["Black."],
  };
  for (const [id, all] of Object.entries(ways)) for (const way of all) assert.equal(heard(way), id, way);
});

test("a sentence with more in it, a word typed that only sounds so, and a look that is not there name nothing", () => {
  for (const way of ["", "put on", "read chapter 3", "see you at nine", "black coffee with Mia", "what is half blood", "put on a red shirt", "wear"]) assert.equal(heard(way), null, way);
  assert.equal(typed("cram sky"), "cram-sky");
  assert.equal(typed("sky outside"), "sky");
  for (const way of ["see", "read", "pretty", "desktop"]) assert.equal(typed(way), null, way);
  assert.equal(lookNamed("half blood", THEMES.filter(({ id }) => id !== "halfblood"), true), null);
});
