// Writing with a pen on the Notes canvas, in a real browser against the notes harness (synthetic data): what the desktop
// app hands over for WebKitGTK (`kitty:pen`), what the ends and buttons do, and that wet ink is the ink that stays.
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/pen.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { STRIDE, unpack } from "../src/lib/ink/samples.ts";
import { pointsElement, word } from "./inkStrokes.js";

const root = fileURLToPath(new URL("..", import.meta.url));
let server, browser;
before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
async function open(t, elements) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1200 } });
  t.after(() => context.close());
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/notes-harness.html?page=2", server.resolvedUrls.local[0]).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.notesHarness, null, { timeout: 60000 });
  if (elements) await page.evaluate((elements) => { window.notesHarness.fill(3, elements); location.hash = "#notes/3"; }, elements);
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas(page).waitFor();
  await canvas(page).focus();
  await picture(page);
  t.after(() => assert.deepEqual(problems, []));
  return page;
}
const picture = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
/** What desktop/src/pen.rs hands the page: `[time, x, y, pressure, tiltX, tiltY, buttons]` on the canvas, `[time]` once it left. */
const give = (page, samples) => canvas(page).evaluate((node, samples) => {
  const box = node.getBoundingClientRect(), now = performance.now();
  dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map((s) => (s.length === 1 ? [now + s[0]] : [now + s[0], box.left + s[1], box.top + s[2], ...s.slice(3)])) } }));
}, samples);
const stroke = (samples, buttons = 1) => { const [t, x, y, , tx, ty] = samples.at(-1); return [...samples.map((s) => [...s, buttons]), [t, x, y, 0, tx, ty, 0]]; };
const elements = async (page, id = 2) => {
  await canvas(page).focus();
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => window.notesHarness.status?.state === "saved");
  return page.evaluate((id) => window.notesHarness.saved(id).document.elements, id);
};
/** The pixels of the page and the wet ink over it, as one picture. */
const pixels = (page, area) => canvas(page).evaluate((node, [x, y, w, h]) => {
  const all = document.createElement("canvas"), ctx = all.getContext("2d");
  all.width = w; all.height = h;
  for (const layer of [node, node.parentElement.querySelector("canvas.wet")]) ctx.drawImage(layer, -x, -y);
  return [...ctx.getImageData(0, 0, w, h).data].filter((_, i) => i % 4 === 0);
}, area);

test("the desktop's pen writes with its pressure, tilt and every sample, and its mouse double writes nothing", async (t) => {
  const page = await open(t), samples = word(400, 400, { letters: 4, size: 60, rate: 240 });
  await give(page, [[0, 380, 400, 0, 20, -30, 0]]);
  // WebKit's own events for the same pen, trusted ones: they must not reach the canvas.
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 400, box.y + 400);
  await page.mouse.down();
  await give(page, stroke(samples).slice(0, 40));
  await page.mouse.move(box.x + 700, box.y + 700, { steps: 4 });
  await give(page, stroke(samples).slice(40));
  await page.mouse.up();
  const [ink, ...more] = await elements(page);
  assert.equal(more.length, 0, "the mouse double drew too");
  assert.equal(ink.nib, "even");
  const kept = unpack(ink.ink).samples;
  assert.equal(kept.length / STRIDE, samples.length);
  samples.forEach(([time, x, y, p, tx, ty], i) => {
    const at = i * STRIDE;
    assert.ok(Math.hypot(ink.x + kept[at] - x, ink.y + kept[at + 1] - y) < 0.05, `sample ${i} is elsewhere`);
    assert.ok(Math.abs(kept[at + 2] - p) < 0.002 && Math.abs(kept[at + 3] - tx) <= 1 && Math.abs(kept[at + 4] - ty) <= 1, `sample ${i} lost its pressure or tilt`);
    if (i < 40) assert.ok(Math.abs(kept[at + 5] - time) <= 2, `sample ${i} lost its time`);
  });
});

test("the eraser end erases, the upper button moves the page, the loop on its key picks up, and no menu opens", async (t) => {
  const page = await open(t), line = (y, buttons) => stroke(Array.from({ length: 20 }, (_, i) => [i * 8, 300 + i * 20, y + (i % 2), 0.5, 0, 0]), buttons);
  for (const y of [300, 400, 500]) await give(page, line(y));
  assert.equal((await elements(page)).length, 3);
  const across = (y, buttons) => stroke(Array.from({ length: 12 }, (_, i) => [i * 8, 450, y - 40 + i * 8, 0.5, 0, 0]), buttons);
  await give(page, across(300, 32));
  assert.equal((await elements(page)).length, 2, "the eraser end left the line");
  await give(page, across(400, 1 | 4));
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => call.path.endsWith("/notes/pages/2/viewport") && call.body.viewport.y === 88));
  await page.keyboard.press("0");
  await give(page, across(312, 1 | 4).map(([time, x, y, ...more]) => [time, x, 2 * 312 - y, ...more]));
  assert.equal((await elements(page)).length, 2, "the upper button drew or erased");
  const loop = Array.from({ length: 40 }, (_, i) => [i * 8, 490 + Math.cos(i / 6) * 230, 500 + Math.sin(i / 6) * 40, 0.5, 0, 0]);
  await page.keyboard.press("l");
  await give(page, stroke(loop));
  const actions = page.getByRole("group", { name: "Selected element actions" });
  await actions.waitFor();
  const box = await canvas(page).boundingBox();
  await page.mouse.click(box.x + 490, box.y + 500, { button: "right" });
  assert.equal(await page.evaluate(() => window.notesHarness.saved(2).document.elements.length), 2, "the pen's button opened the delete question");
  await actions.getByRole("button", { name: "Delete selection" }).click();
  assert.equal((await elements(page)).length, 1, "the loop did not pick the line up");
});

test("the wet ink is the ink that stays: nothing jumps when the pen lifts", async (t) => {
  const page = await open(t);
  for (const name of ["Even line", "Fountain pen", "Brush", "Fresh ink"]) {
    const tool = page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button", { name: "Pen", exact: true });
    await tool.click();
    await page.getByRole("button", { name, exact: true }).click();
    const samples = word(300, 500, { letters: 6, size: 70, rate: 133, seed: 4 }), all = stroke(samples);
    // It rests before it lifts, so no guess runs ahead of it.
    const [time, ...where] = samples.at(-1), rest = Array.from({ length: 8 }, (_, i) => [time + 8 + i * 8, ...where, 1]);
    for (let i = 0; i < samples.length; i += 12) { await give(page, all.slice(0, -1).slice(i, i + 12)); await picture(page); }
    await give(page, rest);
    await picture(page);
    const area = [250, 380, 700, 160], wet = await pixels(page, area);
    await give(page, [[time + 80, ...where.slice(0, 2), 0, 0, 0, 0]]);
    await picture(page);
    const dry = await pixels(page, area), off = wet.filter((value, i) => Math.abs(value - dry[i]) > 60).length, ink = dry.filter((value, i) => Math.abs(value - dry[0]) > 60).length;
    assert.ok(ink > 1500, `${name}: hardly any ink (${ink})`);
    assert.ok(off < ink * 0.01, `${name}: ${off} of ${ink} pixels changed as the pen lifted`);
    await page.keyboard.press("Control+z");
    await picture(page);
  }
});

test("a pen that hovers shows its nib, over a button it shows nothing, and gone it leaves nothing", async (t) => {
  const page = await open(t), nib = page.locator(".ink-cursor");
  await give(page, [[0, 600, 400, 0, 0, 0, 0]]);
  await nib.waitFor();
  assert.equal(await nib.evaluate((node) => node.classList.contains("nib")), true);
  await page.keyboard.press("e");
  await give(page, [[8, 610, 400, 0, 0, 0, 0]]);
  await page.waitForFunction(() => { const ring = document.querySelector(".ink-cursor"); return ring && !ring.classList.contains("nib"); }, null, { timeout: 3000 });
  await page.keyboard.press("p");
  const box = await canvas(page).boundingBox(), pill = await page.getByRole("toolbar", { name: "Drawing tools" }).boundingBox();
  await give(page, [[16, pill.x - box.x + 20, pill.y - box.y + 10, 0, 0, 0, 0]]);
  await nib.waitFor({ state: "detached" });
  await give(page, [[24, 600, 400, 0, 0, 0, 0]]);
  await nib.waitFor();
  await give(page, [[32]]);
  await nib.waitFor({ state: "detached" });
});

test("what the pen wrote stays when it is pulled away mid-stroke, and a palm that came first draws nothing", async (t) => {
  const page = await open(t), samples = word(400, 400, { letters: 3, size: 50 });
  await canvas(page).evaluate((node) => {
    const box = node.getBoundingClientRect(), touch = (type, x, y) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 31, pointerType: "touch", clientX: box.left + x, clientY: box.top + y, buttons: 1, pressure: 0.5 }));
    touch("pointerdown", 700, 700); touch("pointermove", 720, 700);
  });
  await give(page, [...samples.map((s) => [...s, 1]), [samples.at(-1)[0] + 8]]);
  const all = await elements(page);
  assert.equal(all.length, 1, "the palm drew, or the stroke was lost");
  assert.equal(unpack(all[0].ink).samples.length / STRIDE, samples.length);
});

test("in full screen a stroke may begin at the very edge, and two taps there still turn the page", async (t) => {
  const page = await open(t);
  await page.evaluate(() => window.notesHarness.installPanelFullscreen());
  await page.keyboard.press("Control+f");
  await page.waitForFunction(() => document.querySelector("canvas[aria-label^='Infinite']").getBoundingClientRect().top === 0);
  await give(page, stroke(Array.from({ length: 30 }, (_, i) => [i * 8, 6 + i * 9, 600, 0.5, 0, 0])));
  assert.equal((await elements(page)).length, 1, "the stroke at the edge was lost");
  const tap = (t) => stroke([[t, 8, 600, 0.4, 0, 0], [t + 8, 8, 600, 0.4, 0, 0]]);
  await give(page, tap(0));
  await give(page, tap(40));
  await page.waitForFunction(() => window.notesHarness.shown?.id === 1);
  assert.equal(await page.evaluate(() => window.notesHarness.saved(2).document.elements.length), 1, "the taps left dots");
});

test("far out a line of ink is whole, however thin it is", async (t) => {
  // Notes from before too: they are drawn from points.
  const line = Array.from({ length: 200 }, (_, i) => [i * 8, i * 14, 40 * Math.sin(i / 20), 0.12 + 0.1 * Math.sin(i / 9), 0, 0]);
  const page = await open(t, [pointsElement(line, 1, { width: 2, y: 400 })]);
  await give(page, stroke(line.slice(0, 120).map(([time, x, y, ...more]) => [time, x + 60, y + 700, ...more])));
  for (let i = 0; i < 8; i++) await page.keyboard.press("-");
  await picture(page);
  await page.waitForTimeout(150);
  await picture(page);
  const broken = await canvas(page).evaluate((node) => {
    const { width, height } = node, { data } = node.getContext("2d").getImageData(0, 0, width, height), paper = data[0];
    const lit = (x) => { let most = 0; for (let y = 0; y < height; y++) most = Math.max(most, Math.abs(data[(y * width + x) * 4] - paper)); return most; };
    const columns = Array.from({ length: width }, (_, x) => lit(x)), first = columns.findIndex((v) => v > 40), last = columns.findLastIndex((v) => v > 40);
    return { from: first, to: last, gaps: columns.slice(first, last + 1).filter((v) => v < 60).length };
  });
  assert.ok(broken.to - broken.from > 200, JSON.stringify(broken));
  assert.equal(broken.gaps, 0, `${broken.gaps} of ${broken.to - broken.from} columns have no ink`);
});

test("only what changed is drawn again: moving, erasing and panning leave the same picture as drawing it all", async (t) => {
  const words = Array.from({ length: 40 }, (_, i) => pointsElement(word(80 + (i % 8) * 200, 120 + Math.floor(i / 8) * 110, { letters: 4, size: 40, seed: i + 1 }), i));
  const page = await open(t, words);
  await give(page, stroke(word(500, 300, { letters: 5, size: 60 })));
  await give(page, stroke(Array.from({ length: 30 }, (_, i) => [i * 8, 300 + i * 12, 200 + i * 6, 0.5, 0, 0]), 32));
  for (const [x, y] of [[37, 53], [-120, 0], [0, -61], [83, 8]]) { await page.mouse.move(900, 500); await page.mouse.wheel(x, y); await picture(page); }
  await page.keyboard.press("Control+z");
  await picture(page);
  const area = [0, 0, 1200, 700], pieced = await pixels(page, area);
  // Another size and back draws all of it.
  await page.setViewportSize({ width: 1900, height: 1200 });
  await picture(page);
  await page.setViewportSize({ width: 1920, height: 1200 });
  await picture(page);
  const whole = await pixels(page, area);
  assert.equal(pieced.filter((value, i) => Math.abs(value - whole[i]) > 40).length, 0);
});

test("pen check keeps what the pen delivered", async (t) => {
  const page = await open(t);
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Pen check/ }).click();
  const dialog = page.getByRole("dialog", { name: "Pen check" });
  await dialog.waitFor();
  const all = stroke(word(400, 400, { letters: 6, size: 80, rate: 200 }));
  await page.evaluate((samples) => { const now = performance.now(); dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, ...s]) => [now + t, ...s]) } })); }, all);
  await dialog.getByText("Saved", { exact: true }).waitFor({ timeout: 25000 });
  const { check } = await page.evaluate(() => window.notesHarness.calls.findLast((call) => call.path === "/api/notes/pen").body);
  assert.ok(Math.abs(check.report.rate - 200) <= 2, JSON.stringify(check.report));
  assert.ok(check.report.pressure.steps > 50 && check.report.tilt.x[0] >= 27);
  assert.deepEqual(check.kinds, ["pen"]);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
});

test("a full page is stretched while it is zoomed and sharp again once the hand rests", async (t) => {
  const page = await open(t, Array.from({ length: 300 }, (_, i) => pointsElement(word(60 + (i % 20) * 88, 100 + Math.floor(i / 20) * 64, { letters: 2, size: 26, seed: i + 1 }), i)));
  const layers = () => page.evaluate(() => document.querySelectorAll(".canvas-stage > canvas").length);
  assert.equal(await layers(), 2);
  await page.mouse.move(700, 500);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 20);
  await picture(page);
  assert.equal(await layers(), 3, "the whole page is drawn for every step of the zoom");
  await page.keyboard.up("Control");
  await page.waitForFunction(() => document.querySelectorAll(".canvas-stage > canvas").length === 2);
  await picture(page);
  const area = [0, 0, 1200, 900], rested = await pixels(page, area);
  await page.setViewportSize({ width: 1900, height: 1200 });
  await picture(page);
  await page.setViewportSize({ width: 1920, height: 1200 });
  await picture(page);
  const whole = await pixels(page, area);
  assert.equal(rested.filter((value, i) => Math.abs(value - whole[i]) > 8).length, 0, "it stayed blurred");
});

const wait = (page, ms) => page.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), ms);
/** Down and through all of `samples`, still on the paper. */
const hold = (page, samples) => give(page, samples.map((s) => [...s, 1]));
const lift = (page, [, x, y, , tx, ty]) => give(page, [[0, x, y, 0, tx, ty, 0]]);
const path = (points, step = 5) => [points[0], ...points.slice(1).flatMap(([x, y], i) => { const [a, b] = points[i], n = Math.max(1, Math.round(Math.hypot(x - a, y - b) / step)); return Array.from({ length: n }, (_, k) => [a + ((x - a) * (k + 1)) / n, b + ((y - b) * (k + 1)) / n]); })]
  .map(([x, y], i) => [i * 8, x + Math.sin(i / 3), y + Math.cos(i / 4), 0.45 + (i % 5) / 100, 20, -30]);

test("a pen that rests at the end of a box draws it clean, and pulls it larger before it lifts", async (t) => {
  const page = await open(t), box = path([[300, 300], [500, 304], [498, 420], [302, 417], [301, 303]]);
  await hold(page, box);
  await wait(page, 600);
  const [first] = [await pixels(page, [290, 290, 230, 145])];
  await lift(page, box.at(-1));
  const [ink] = await elements(page), { samples } = unpack(ink.ink), ys = new Set(Array.from({ length: samples.length / STRIDE }, (_, i) => Math.round(samples[i * STRIDE + 1])));
  assert.ok(first.some((v) => v > 120));
  assert.ok(Math.abs(ink.w - 197) < 6 && Math.abs(ink.h - 115) < 6, `${ink.w} x ${ink.h}`);
  assert.ok(ys.size > 10 && [...samples].filter((_, i) => i % STRIDE === 1 && samples[i] < 0.02).length > 25, "its upper side is not level");
  // Pulled: the corner it rests on goes twice as far from the middle.
  const line = path([[700, 600], [900, 610]]);
  await hold(page, line);
  await wait(page, 600);
  await hold(page, [[0, 900, 700, 0.4, 0, 0]]);
  await lift(page, [0, 900, 700, 0, 0, 0]);
  const pulled = (await elements(page))[1];
  assert.ok(Math.abs(pulled.w - 200) < 4 && Math.abs(pulled.h - 90) < 8, `the line did not follow the pen: ${pulled.w} x ${pulled.h}`);
  await page.keyboard.press("Control+z");
  assert.equal((await elements(page)).length, 1, "a clean shape is not one step");
});

test("the precise eraser leaves what it does not touch, as one step back", async (t) => {
  const page = await open(t), tools = page.getByRole("toolbar", { name: "Drawing tools" });
  await give(page, stroke(path([[300, 400], [700, 400]])));
  await page.keyboard.press("e");
  await tools.getByRole("button", { name: "Eraser", exact: true }).click();
  await page.getByRole("button", { name: "Only what it touches" }).click();
  await give(page, stroke(path([[500, 340], [500, 460]])));
  const pieces = await elements(page);
  assert.equal(pieces.length, 2);
  assert.ok(pieces.every((e) => e.w > 170 && e.w < 200 && e.kind === "pen" && e.nib === "even"), JSON.stringify(pieces.map((e) => e.w)));
  assert.equal(new Set(pieces.map((e) => e.id)).size, 2);
  await page.keyboard.press("Control+z");
  assert.equal((await elements(page)).length, 1);
  await page.keyboard.press("e");
  await tools.getByRole("button", { name: "Eraser", exact: true }).click();
  await page.getByRole("button", { name: "Whole strokes" }).click();
});

test("what a loop picked up is moved, made larger, coloured, doubled and let go with the pen", async (t) => {
  const page = await open(t);
  await give(page, stroke(path([[300, 300], [400, 300]])));
  const loop = Array.from({ length: 40 }, (_, i) => [i * 8, 350 + Math.cos(i / 6) * 90, 300 + Math.sin(i / 6) * 40, 0.5, 0, 0]);
  await page.keyboard.press("l");
  await give(page, stroke(loop));
  await page.keyboard.press("p");
  const actions = page.getByRole("group", { name: "Selected element actions" });
  await actions.waitFor();
  const [before] = await elements(page);
  await give(page, stroke(path([[350, 300], [450, 400]])));
  const [moved] = await elements(page);
  assert.ok(Math.abs(moved.x - before.x - 100) < 3 && Math.abs(moved.y - before.y - 100) < 3 && moved.ink === before.ink, "it did not move with the pen");
  const corner = [moved.x + moved.w + 4, moved.y + moved.h + 4];
  await give(page, stroke(path([corner, [corner[0] + moved.w, corner[1]]])));
  const [large] = await elements(page);
  assert.ok(Math.abs(large.w / moved.w - 2) < 0.06 && Math.abs(large.width / moved.width - 2) < 0.1, `${large.w} from ${moved.w}, its line ${large.width}`);
  await page.getByRole("button", { name: "Ink: Blue" }).click();
  assert.equal((await elements(page))[0].color, "#88b8ef");
  await page.keyboard.press("Control+d");
  const two = await elements(page);
  assert.equal(two.length, 2);
  assert.ok(two[1].id !== two[0].id && two[1].x > two[0].x);
  await give(page, stroke([[0, 900, 800, 0.4, 0, 0], [8, 900, 800, 0.4, 0, 0]]));
  await actions.waitFor({ state: "detached" });
  assert.equal((await elements(page)).length, 2, "letting go left a dot");
});

test("a scribble strikes a word out, undo brings it back; hatching a box draws", async (t) => {
  const page = await open(t);
  await give(page, stroke(word(400, 400, { letters: 4, size: 30 })));
  await give(page, stroke(path([[700, 300], [860, 300], [860, 420], [700, 420], [701, 302]])));
  assert.equal((await elements(page)).length, 2);
  const zigzag = (x, y, w, h, n) => stroke(path(Array.from({ length: n }, (_, i) => [x + (i % 2 ? w : 0), y + (i * h) / n])));
  await give(page, zigzag(395, 372, 95, 30, 9));
  assert.equal((await elements(page)).length, 1, "the word was not struck out");
  await page.keyboard.press("Control+z");
  assert.equal((await elements(page)).length, 2);
  await give(page, zigzag(696, 310, 168, 100, 11));
  assert.equal((await elements(page)).length, 3, "hatching struck the box out");
});

test("ink that begins at the ruler's edge runs along it", async (t) => {
  const page = await open(t);
  await page.keyboard.press("u");
  const ruler = page.getByRole("slider", { name: "Ruler" });
  await ruler.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Alt+Shift+ArrowRight");
  assert.equal(await ruler.getAttribute("aria-valuetext"), "150 degrees");
  const at = await canvas(page).evaluate((node) => [node.clientWidth / 2, node.clientHeight / 2]), turn = Math.PI / 6, beside = (way, off) => [at[0] + way * Math.cos(turn) - off * Math.sin(turn), at[1] + way * Math.sin(turn) + off * Math.cos(turn)];
  await give(page, stroke(path([beside(-200, 38), beside(-60, 47), beside(80, 36), beside(200, 50)])));
  const [ink] = await elements(page), { samples } = unpack(ink.ink), off = Array.from({ length: samples.length / STRIDE }, (_, i) => -(ink.x + samples[i * STRIDE] - at[0]) * Math.sin(turn) + (ink.y + samples[i * STRIDE + 1] - at[1]) * Math.cos(turn));
  assert.ok(Math.max(...off) - Math.min(...off) < 0.1, `it left the edge by ${Math.max(...off) - Math.min(...off)}`);
  assert.ok(off[0] > 30 && off[0] < 33, `it lies ${off[0]} from the middle of the ruler`);
  await page.keyboard.press("u");
  await ruler.waitFor({ state: "detached" });
});

test("insert space moves what is below down, and closes a gap only as far as there is room", async (t) => {
  const page = await open(t), line = (y) => stroke(path([[300, y], [600, y]]));
  await give(page, line(300));
  await give(page, line(500));
  await page.keyboard.press("s");
  await give(page, stroke(path([[700, 400], [700, 520]])));
  let all = await elements(page);
  assert.ok(Math.abs(all[0].y - 299) < 3 && Math.abs(all[1].y - 619) < 4, JSON.stringify(all.map((e) => e.y)));
  await give(page, stroke(path([[700, 400], [700, 60]])));
  all = await elements(page);
  assert.ok(Math.abs(all[1].y - 400) < 4 && Math.abs(all[0].y - 299) < 3, JSON.stringify(all.map((e) => e.y)));
});
