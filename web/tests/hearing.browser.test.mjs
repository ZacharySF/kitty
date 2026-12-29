// What is said while a page is written: recorded, tied to the strokes and heard again, in a real browser with a made-up
// microphone (Chromium's own, a beep a second; nothing is heard). PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers
// store path> PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --experimental-strip-types --test tests/hearing.browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { along, canvas, drawn, lifted, more, open, picture, saved, setUp, tool } from "./notesPen.js";

setUp({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
const start = (t, options) => open(t, { permissions: ["microphone"], ...options, script: "window.voice = true" });
const dot = (page) => tool(page, "Record");
const kept = (page) => page.evaluate(() => [...window.notesHarness.sounds.values()].map(({ page, started, data, bars }) => ({ page, started, bytes: data.length, bars })));
const line = (page) => page.getByRole("slider", { name: "Sound" });
/** Writes a stroke at the height `y` while it is recorded. */
const write = (give, y) => give(lifted(along([300, y], [600, y + 4])));

test("the dot records while he writes, the disk has it every few seconds, and a touch on a word plays what was said then", async (t) => {
  const { page, give } = await start(t);
  assert.equal(await dot(page).getAttribute("aria-pressed"), "false");
  await dot(page).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Record"]').getAttribute("aria-pressed") === "true");
  await page.getByRole("img", { name: "Recording" }).waitFor();
  await page.waitForTimeout(700);
  await write(give, 200);
  await page.waitForTimeout(2600);
  await write(give, 300);
  // It is there before it is stopped.
  await page.waitForFunction(() => [...window.notesHarness.sounds.values()].some(({ data }) => data.length > 4000));
  const [early] = await kept(page);
  await write(give, 400);
  await page.waitForTimeout(600);
  await dot(page).click();
  await page.waitForFunction((bytes) => [...window.notesHarness.sounds.values()][0].data.length > bytes, early.bytes);
  await page.waitForFunction(() => document.querySelector('[aria-label="Record"]').getAttribute("aria-pressed") === "false");
  const { elements } = await saved(page), [sound, ...none] = await kept(page), long = sound.bars.length * 250;
  assert.equal(none.length, 0);
  assert.equal(elements.length, 3);
  // A player finds its way in it: its pages are numbered from the first on, over every part that was written.
  const pages = await page.evaluate(() => {
    const data = Uint8Array.from([...window.notesHarness.sounds.values()][0].data), view = new DataView(data.buffer), numbers = [];
    for (let at = 0; at < data.length;) { numbers.push(view.getUint32(at + 18, true)); let size = 27 + data[at + 26]; for (let i = 0; i < data[at + 26]; i++) size += data[at + 27 + i]; at += size; }
    return numbers;
  });
  assert.deepEqual(pages, pages.map((_, i) => i));
  // As long as it was: its strokes lie in it, in their order.
  assert.ok(elements.every((e) => e.at > sound.started && e.at < sound.started + long + 300), `${elements.map((e) => e.at - sound.started)} of ${long}`);
  assert.ok(Math.max(...sound.bars) > 40, "it heard nothing");
  assert.ok((sound.bytes / long) * 3600 * 1000 < 16e6, `${sound.bytes} bytes for ${long} ms`);

  // A touch on the second word: heard from just before it, the third one waits dimmer.
  const [x, y] = [Math.round(elements[1].x + 150), Math.round(elements[1].y + elements[1].h / 2)], bright = await drawn(page, x, y);
  await page.waitForTimeout(1300);
  await give([[0, x, y, 0.5, 0, 0, 1], [30, x, y, 0, 0, 0, 0]]);
  await line(page).waitFor();
  const last = [Math.round(elements[2].x + 150), Math.round(elements[2].y + elements[2].h / 2)];
  await picture(page);
  assert.ok((await drawn(page, ...last))[0] < 0.5 * bright[0], "what comes later is as bright");
  const from = +(await line(page).getAttribute("aria-valuenow"));
  assert.ok(Math.abs((from / 100) * long - (elements[1].at - sound.started - 1000)) < 700, `${from} % of ${long}`);
  // It lights up when its moment comes.
  await page.waitForFunction(({ x, y, least }) => document.querySelector("canvas[data-ink]").getContext("2d").getImageData(x, y, 1, 1).data[0] >= least, { x: last[0], y: last[1], least: bright[0] - 5 }, { timeout: 20000 });
  await line(page).waitFor({ state: "detached" });
  assert.equal((await saved(page)).elements.length, 3, "the touch left a dot");

  // By the keys, and writing ends it.
  await (await more(page)).getByRole("button", { name: "Listen" }).click();
  await line(page).waitFor();
  await page.keyboard.press(" ");
  const paused = await line(page).getAttribute("aria-valuetext");
  await page.waitForTimeout(400);
  assert.equal(await line(page).getAttribute("aria-valuetext"), paused);
  await page.keyboard.press("End");
  await write(give, 500);
  assert.equal(await line(page).count(), 0);
  assert.equal((await saved(page)).elements.length, 4);
});

test("it runs on another page and in the writing view, says so there, and a dot right after a stroke stays a dot", async (t) => {
  const { page, give } = await start(t);
  await dot(page).click();
  await page.getByRole("img", { name: "Recording" }).waitFor();
  assert.equal(await page.getByRole("group", { name: "Recording" }).count(), 0, "it says it twice");
  assert.match(await page.title(), /^● /);
  await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = "#notes/3"; });
  await page.waitForFunction(() => window.notesHarness.shown?.id === 3);
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas" }).click();
  await write(give, 200);
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Text" }).click();
  const mark = page.getByRole("group", { name: "Recording" });
  await mark.waitFor();
  await page.waitForTimeout(800);
  await mark.getByRole("button", { name: "Stop recording" }).click();
  await mark.waitFor({ state: "detached" });
  await page.waitForFunction(() => window.notesHarness.sounds.size === 1);
  assert.doesNotMatch(await page.title(), /^● /);
  assert.equal((await kept(page))[0].page, 2);
  // What was written on the other page meanwhile hears it.
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas" }).click();
  await page.waitForFunction(() => window.notesHarness.calls.filter((call) => call.path.includes("/notes/sounds?page=3")).length > 1);
  const [e] = (await saved(page, 3)).elements, at = [Math.round(e.x + 100), Math.round(e.y + e.h / 2)];
  await give(lifted(along([300, 500], [340, 500])));
  await give([[0, ...at, 0.5, 0, 0, 1], [20, ...at, 0, 0, 0, 0]]);
  assert.equal(await line(page).count(), 0, "a dot in the middle of writing plays");
  await page.waitForTimeout(1300);
  await give([[0, ...at, 0.5, 0, 0, 1], [20, ...at, 0, 0, 0, 0]]);
  await line(page).waitFor();
});

test("the server being away for a moment loses nothing, and without Voice in Settings the microphone stays off", async (t) => {
  const { page } = await start(t);
  await dot(page).click();
  await page.waitForFunction(() => window.notesHarness.sounds.size === 1);
  await page.evaluate(() => { window.notesHarness.failSounds = true; });
  await page.waitForTimeout(4600);
  const before = (await kept(page))[0].bytes;
  await page.evaluate(() => { window.notesHarness.failSounds = false; });
  await dot(page).click();
  await page.waitForFunction((bytes) => [...window.notesHarness.sounds.values()][0].data.length > bytes, before);
  await page.waitForTimeout(2200);
  const [{ bars }] = await kept(page);
  assert.ok(bars.length * 250 > 8000, `${bars.length * 250} ms are left`);
  await page.evaluate(() => window.notesHarness.voice(false));
  await dot(page).click();
  await page.getByRole("alert").getByText("Turn on Voice in Settings").waitFor();
  assert.equal(await dot(page).getAttribute("aria-pressed"), "false");
  await canvas(page).focus();
});
