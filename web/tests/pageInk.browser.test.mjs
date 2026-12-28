// The pen on written text (web/src/lib/ink/pagePen.ts) in the real block editor, against an in-memory block server; synthetic data only.
// Run as tests/blockEditor.browser.test.mjs is.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { word } from "./inkStrokes.js";

let server, browser, base;
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

async function open(t) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 } }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  await page.goto(new URL("tests/block-editor-harness.html", base).href, { timeout: 60000 });
  await block(page, 4).waitFor({ timeout: 60000 });
  return page;
}
const block = (page, n) => page.getByRole("textbox", { name: `Block ${n}`, exact: true });
const inkOf = (page, n) => page.evaluate((n) => window.blockHarness.block(window.blockHarness.id(n))?.properties.ink ?? null, n);
/** The desktop's pen: hovers, writes through `points`, lifts and leaves. */
async function pen(page, points, buttons = 1) {
  const samples = points.map(([x, y], i) => [i * 8, x, y, 0.5, 0, 0, buttons]), [end] = samples.slice(-1);
  for (const part of [[[0, points[0][0], points[0][1], 0, 0, 0, buttons & ~1 & ~32]], samples, [[end[0] + 8, end[1], end[2], 0, 0, 0, 0], [end[0] + 16]]])
    await page.evaluate((samples) => new Promise((done) => { window.dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples } })); requestAnimationFrame(() => requestAnimationFrame(done)); }), part);
}
const line = (x, y, to, step = 6) => Array.from({ length: Math.ceil((to - x) / step) }, (_, i) => [x + i * step, y + Math.sin(i / 3)]);
/** Where a word of a block is. */
const placeOf = (page, n, text) => block(page, n).evaluate((node, text) => {
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (walk.nextNode()) { const at = walk.currentNode.data.indexOf(text); if (at >= 0) { range.setStart(walk.currentNode, at); range.setEnd(walk.currentNode, at + text.length); const { x, y, width, height } = range.getBoundingClientRect(); return { x, y, w: width, h: height }; } }
}, text);
const drawn = (page, n) => block(page, n).evaluate((node) => { const box = node.closest(".block-body").querySelector(".page-ink path")?.getBoundingClientRect(); return box && { x: box.x, y: box.y, w: box.width, h: box.height }; });
async function until(check, what) {
  for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 50)); }
  assert.fail(`timed out waiting until ${what}`);
}

test("a line under a word goes where the word goes: edited, split off, and on a narrower page", async (t) => {
  const page = await open(t), hash = await placeOf(page, 1, "hash");
  await pen(page, line(hash.x, hash.y + hash.h + 1, hash.x + hash.w));
  await until(() => inkOf(page, 1), "the ink is saved");
  const [group] = await inkOf(page, 1);
  assert.equal(group.word, "hash");
  const under = async (n) => { const [at, ink] = [await placeOf(page, n, "hash"), await drawn(page, n)]; return ink && Math.abs(ink.x - at.x) < 4 && Math.abs(ink.y - at.y - at.h) < 5; };
  assert.ok(await under(1), "the ink is not where it was written");
  assert.equal(await block(page, 1).evaluate((node) => document.activeElement === node), false, "writing put the caret in the text");
  await block(page, 1).click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Said before: ");
  await until(() => under(1), "the ink follows its word");
  await page.setViewportSize({ width: 300, height: 800 });
  await until(() => under(1), "the ink follows its word to the next line");
  await page.setViewportSize({ width: 1100, height: 800 });
  // Enter before the word: it takes its ink to the new block; Backspace brings both back.
  await page.keyboard.press("End");
  for (let i = 0; i < "hash rings.".length; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await until(() => under(2), "the ink goes with the text that is split off");
  await page.keyboard.press("Backspace");
  await until(() => under(1), "the ink comes back with it");
});

test("ink under the last line makes room, the eraser end takes it away, and Ctrl+Z brings it back", async (t) => {
  const page = await open(t), last = await block(page, 4).boundingBox();
  for (const x of [10, 55]) await pen(page, word(last.x + x, last.y + 90, { letters: 3 }).map((s) => [s[1], s[2]]));
  await until(async () => (await inkOf(page, 4))?.[0].strokes.length === 2, "the ink is saved");
  const ink = await inkOf(page, 4);
  assert.deepEqual(ink.map((group) => [group.below, group.strokes.length]), [[true, 2]], "one drawing is one thing");
  const before = await drawn(page, 4), tail = await page.getByRole("button", { name: "Add a block at the end" }).boundingBox();
  assert.ok(tail.y > before.y + before.h, "what is written next would lie over the drawing");
  await pen(page, line(before.x - 10, before.y + before.h / 2, before.x + 15), 32);
  await until(async () => (await inkOf(page, 4))?.[0].strokes.length === 1, "the eraser takes a stroke");
  await page.keyboard.press("Control+z");
  await until(async () => (await inkOf(page, 4))?.[0].strokes.length === 2, "undo brings it back");
  await page.keyboard.press("Control+Shift+z");
  await until(async () => (await inkOf(page, 4))?.[0].strokes.length === 1, "and again");
});

test("a tap is a click, and a tap right after a stroke is a dot", async (t) => {
  const page = await open(t), at = await placeOf(page, 2, "virtual");
  await pen(page, [[at.x + 1, at.y + 10]]);
  assert.equal(await block(page, 2).evaluate((node) => document.activeElement === node), true);
  await page.keyboard.type("x");
  assert.equal(await block(page, 2).textContent(), "Bravo block on xvirtual nodes.");
  assert.equal(await inkOf(page, 2), null);
  await pen(page, line(at.x, at.y + 20, at.x + 30));
  await pen(page, [[at.x + 10, at.y + 8]]);
  await until(async () => (await inkOf(page, 2))?.[0].strokes.length === 2, "the dot is kept");
});

test("the lower button marks, a scribble strikes ink out, and what is pressed stays a button", async (t) => {
  const page = await open(t), at = await placeOf(page, 3, "replication");
  await pen(page, line(at.x, at.y + 10, at.x + at.w), 1 | 2);
  await until(() => inkOf(page, 3), "the mark is saved");
  assert.equal((await inkOf(page, 3))[0].strokes[0].nib, "marker");
  const zigzag = Array.from({ length: 90 }, (_, i) => [at.x + 10 + i * 0.3, at.y + (Math.abs((i % 20) - 10) * 3) - 4]);
  await pen(page, zigzag);
  await until(async () => (await inkOf(page, 3)) === null, "the scribble took it");
  await page.keyboard.press("Control+z");
  await until(async () => (await inkOf(page, 3))?.length === 1, "undo brings it back");
});
