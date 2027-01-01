import assert from "node:assert/strict";
import test from "node:test";
import { amount, choices, COLOUR, ON_OFF, TIME, whole, words } from "../src/lib/settings/words.ts";
import { PLACE } from "../src/lib/themes/place.ts";

const said = (meant) => meant && [meant.value, meant.said, meant.fits];

test("a choice is found by as few letters as make it clear, and of two that fit the one that is not there yet", () => {
  const themes = choices([{ value: "kitty", label: "Black" }, { value: "blossom", label: "Blossom" }, { value: "nord", label: "Nord" }, { value: "city", label: "Night city" }]);
  assert.deepEqual(said(themes.read("bl", "kitty")), ["blossom", "Blossom", true]);
  assert.deepEqual(said(themes.read("bl", "nord")), ["kitty", "Black", true]);
  assert.deepEqual(said(themes.read("BLA", "kitty")), ["kitty", "Black", true]);
  assert.deepEqual(said(themes.read("city", "kitty")), ["city", "Night city", true]);
  assert.deepEqual(said(themes.read("nrod", "kitty")), ["nord", "Nord", true], "one slip");
  assert.equal(themes.read("xyzzy", "kitty").fits, false);
  assert.equal(themes.read(" ", "kitty"), null);
  assert.equal(themes.say("gone"), "gone");
});

test("on and off are also yes and no, and o is the one that is not there", () => {
  assert.equal(ON_OFF.read("o", "on").value, "off");
  assert.equal(ON_OFF.read("o", "off").value, "on");
  assert.equal(ON_OFF.read("yes", "off").value, "on");
  assert.equal(ON_OFF.read("n", "on").value, "off");
});

test("what is none of the choices can be one's own", () => {
  const models = choices([{ value: "", label: "default" }, { value: "a/opus-5.5", label: "Opus 5.5" }], (typed) => typed);
  assert.deepEqual(said(models.read("opus", "")), ["a/opus-5.5", "Opus 5.5", true]);
  assert.deepEqual(said(models.read("my/model", "")), ["my/model", "my/model", true]);
});

test("a time is read as people write it; without am or pm it is the nearer one", () => {
  const evening = 22 * 60, morning = 7 * 60 + 30;
  for (const [typed, now, value, full] of [
    ["9:30", evening, 21 * 60 + 30, "9:30 pm"], ["9:30", morning, 9 * 60 + 30, "9:30 am"], ["9", evening, 21 * 60, "9 pm"], ["9 pm", morning, 21 * 60, "9 pm"],
    ["9pm", morning, 21 * 60, "9pm"], ["930p", morning, 21 * 60 + 30, "930pm"], ["9:3", evening, 21 * 60 + 30, "9:30 pm"], ["9:", evening, 21 * 60, "9:00 pm"],
    ["21", morning, 21 * 60, "9 pm"], ["2130", morning, 21 * 60 + 30, "9:30 pm"], ["21:15", morning, 21 * 60 + 15, "9:15 pm"], ["07:15", evening, 7 * 60 + 15, "7:15 am"],
    ["0", evening, 0, "midnight"], ["24", morning, 0, "midnight"], ["12 am", morning, 0, "12 am"], ["12", morning, 720, "12 pm"], ["noo", evening, 720, "noon"], ["mid", morning, 0, "midnight"],
  ]) assert.deepEqual(said(TIME.read(typed, now)), [value, full, true], typed);
  for (const typed of ["25", "9:75", "13 pm", "soon"]) assert.deepEqual(said(TIME.read(typed, evening)), [evening, "10 pm", false], typed);
  assert.deepEqual([0, 720, 450, 1320].map(TIME.say), ["midnight", "noon", "7:30 am", "10 pm"]);
});

test("an amount is read with and without its sign, and never goes over its limit", () => {
  const limit = amount(0, 100);
  for (const [typed, value, full] of [
    ["2", 2, "2 dollars"], ["$2", 2, "$2"], ["1", 1, "1 dollar"], ["2.5", 2.5, "2.50 dollars"], ["2,50", 2.5, "2,50 dollars"], ["$.5", 0.5, "$.50"],
    ["3 dol", 3, "3 dollars"], ["50 cents", 0.5, "0.50 dollars"],
  ]) assert.deepEqual(said(limit.read(typed, 1)), [value, full, true], typed);
  assert.deepEqual(said(limit.read("500", 1)), [100, "100 dollars", false]);
  assert.equal(limit.read("much", 1), null);
});

test("a number is read with thousands, and the nearest allowed one is offered", () => {
  const longest = whole(128, 8192, "token");
  assert.deepEqual(said(longest.read("4000", 2048)), [4000, "4000 tokens", true]);
  assert.deepEqual(said(longest.read("4,000", 2048)), [4000, "4,000 tokens", true]);
  assert.deepEqual(said(longest.read("2k", 2048)), [2000, "2000 tokens", true]);
  assert.deepEqual(said(longest.read("5", 2048)), [128, "128 tokens", false]);
  assert.equal(longest.read("long", 2048), null);
});

test("words of one's own are trimmed; nothing written keeps what stands there, unless it may be empty", () => {
  assert.deepEqual(said(words().read(" CHEM 117 ", "")), ["CHEM 117", " CHEM 117 ", true]);
  assert.equal(words().read("  ", "x"), null);
  assert.equal(words({ empties: true }).read("", "x").value, "");
  assert.equal(words({ read: () => null }).read("no", "x"), null);
});

test("colours go by their names, or as written; places by their cities or where they are", () => {
  assert.equal(COLOUR.read("bl", "#e0567a").said, "blue");
  assert.equal(COLOUR.say("#4b9ae9"), "blue");
  assert.deepEqual(said(COLOUR.read("#123ABC", "#e0567a")), ["#123abc", "#123ABC", true]);
  assert.deepEqual(said(PLACE.read("new y", "Chicago")), ["New York", "New York", true]);
  assert.deepEqual(said(PLACE.read("29.3, -94.8", "Chicago")), ["29.3, -94.8", "29.3, -94.8", true]);
});
