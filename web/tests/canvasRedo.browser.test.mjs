// The Notes canvas as an infinite, full-bleed surface: its size, fullscreen, zoom controls and pen
// input, in a real browser against the notes harness (tests/notesHarness.js; synthetic data).
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/canvasRedo.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
// The owner's desktop window.
const OWNER = { width: 1568, height: 942 };
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function until(check, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
const tools = (page) => page.getByRole("toolbar", { name: "Drawing tools" });
const rect = (locator) => locator.evaluate((node) => {
  const box = node.getBoundingClientRect();
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
});
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} is not ${b}`);

/** Opens page `id` of the harness in Canvas mode at `viewport`. */
async function openCanvas(viewport = OWNER, id = 1) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`tests/notes-harness.html?page=${id}`, base).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.notesHarness, null, { timeout: 60000 });
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas(page).waitFor();
  await settled(page);
  return { page, problems, context };
}
/** The canvas has laid out and its backing store matches its box at the screen's density. */
async function settled(page) {
  await page.waitForFunction(() => {
    const node = document.querySelector("canvas[aria-label^='Infinite drawing canvas']");
    if (!node) return false;
    const box = node.getBoundingClientRect();
    return box.height > 100 && node.width === Math.round(box.width * devicePixelRatio) && node.height === Math.round(box.height * devicePixelRatio);
  }, null, { timeout: 5000 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
/** The page body: the Notes workspace under its header. */
async function body(page) {
  const workspace = await rect(page.getByRole("region", { name: "Notes workspace" }));
  const header = await rect(page.locator(".notes-heading"));
  const height = await page.evaluate(() => innerHeight);
  return { left: workspace.left, right: workspace.right, top: header.bottom, bottom: Math.min(workspace.bottom, height) };
}
async function fillsBody(page, what) {
  const area = await body(page), box = await rect(canvas(page));
  near(box.left, area.left, `${what}: left edge`);
  near(box.right, area.right, `${what}: right edge`);
  near(box.top, area.top, `${what}: top edge (under the header)`);
  near(box.bottom, area.bottom, `${what}: bottom edge`);
  const height = await page.evaluate(() => innerHeight);
  near(box.bottom, height, `${what}: the canvas stops short of the window bottom`);
}
async function fillsWindow(page, what) {
  const box = await rect(canvas(page));
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
  near(box.left, 0, `${what}: left`);
  near(box.top, 0, `${what}: top`);
  near(box.right, width, `${what}: right`);
  near(box.bottom, height, `${what}: bottom`);
}
/** Dispatches one stroke of pointer events on the canvas (canvas-relative points, one pressure each). */
function stroke(page, points, { type = "pen", id = 7, pressures = points.map(() => 0.5) } = {}) {
  return canvas(page).evaluate((node, { points, type, id, pressures }) => {
    const box = node.getBoundingClientRect();
    const fire = (kind, [x, y], pressure, buttons) => node.dispatchEvent(new PointerEvent(kind, {
      bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: type, isPrimary: true,
      clientX: box.left + x, clientY: box.top + y, pressure, buttons, button: kind === "pointermove" ? -1 : 0,
    }));
    fire("pointerdown", points[0], pressures[0], 1);
    for (let i = 1; i < points.length; i++) fire("pointermove", points[i], pressures[i], 1);
    fire("pointerup", points.at(-1), 0, 0);
  }, { points, type, id, pressures });
}
const saved = (page) => page.evaluate(() => window.notesHarness.saved(1).document);
async function save(page) {
  await canvas(page).focus();
  await page.keyboard.press("Control+s");
}

test("the canvas fills the page body edge to edge at 1568×942 and after the window resizes", async () => {
  const { page, problems, context } = await openCanvas();
  await fillsBody(page, "1568×942");
  const stage = await page.locator(".canvas-stage").evaluate((node) => {
    const style = getComputedStyle(node);
    return { radius: style.borderRadius, border: style.borderTopWidth, margin: style.margin };
  });
  assert.deepEqual(stage, { radius: "0px", border: "0px", margin: "0px" }, "the stage is still a boxed well");
  await page.setViewportSize({ width: 1180, height: 760 });
  await settled(page);
  await until(async () => (await rect(canvas(page))).bottom === 760, "the canvas followed the window");
  await fillsBody(page, "after a resize");
  assert.deepEqual(problems, []);
  await context.close();
});

/** In fullscreen the canvas carries no save chrome: no status text, no Save button, nothing in the corner but the zoom stack. */
async function quietChrome(page, what) {
  assert.equal(await page.getByRole("button", { name: /^Save/ }).count(), 0, `${what}: a Save button shows in fullscreen`);
  assert.equal(await page.getByText(/Saved locally|Unsaved|Saving/).count(), 0, `${what}: the save status shows in fullscreen`);
  assert.equal(await page.locator(".canvas-corner > :not(.zoom-stack)").count(), 0, `${what}: more than the zoom stack sits in the corner`);
  // One exit control, an icon with its key in the tooltip, in the slide-in strip.
  const exit = page.getByRole("button", { name: "Exit full screen", exact: true });
  assert.equal(await exit.count(), 1, `${what}: not exactly one exit control`);
  assert.equal((await exit.textContent()).trim(), "", `${what}: the exit control still has words`);
  assert.match(await exit.getAttribute("title"), /Esc/, `${what}: the exit tooltip does not name Esc`);
  assert.equal(await exit.evaluate((node) => !!node.closest(".notes-heading")), true, `${what}: the exit control is not in the top strip`);
}

test("panel fullscreen (⤡) and Canvas fullscreen make the canvas the whole window with no save chrome; Esc or the strip's exit leaves", async () => {
  const { page, problems, context } = await openCanvas();
  await page.evaluate(() => window.notesHarness.installPanelFullscreen());
  // Outside fullscreen the page's save state is reported to its tab dot as before.
  await until(async () => (await page.evaluate(() => window.notesHarness.status?.state)) === "saved", "the save status is reported");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await settled(page);
  await until(async () => (await rect(canvas(page))).top === 0, "panel fullscreen covered the window");
  await fillsWindow(page, "panel fullscreen");
  await quietChrome(page, "panel fullscreen");
  // The header waits above the top edge and slides in when the pointer reaches it.
  const header = page.locator(".notes-heading");
  await until(async () => (await rect(header)).bottom <= 1, "the header slid away");
  await page.mouse.move(700, 4);
  await until(async () => (await rect(header)).top >= 0, "the header came back at the top edge");
  await page.getByRole("button", { name: "Exit full screen", exact: true }).click();
  await settled(page);
  await fillsBody(page, "after panel fullscreen");
  assert.equal(await page.getByRole("button", { name: "Full screen", exact: true }).count(), 1, "the header lost its Full screen button");
  // Canvas fullscreen from ⋯: native where the host allows it, the panel fullscreen where it refuses. Esc leaves it.
  await page.getByRole("button", { name: "More page actions", exact: true }).click();
  await page.getByRole("menu", { name: "More page actions" }).getByRole("menuitem", { name: "Canvas fullscreen", exact: true }).click();
  await until(async () => (await rect(canvas(page))).top === 0, "canvas fullscreen covered the window");
  await settled(page);
  await fillsWindow(page, "canvas fullscreen");
  await quietChrome(page, "canvas fullscreen");
  await canvas(page).focus();
  await page.keyboard.press("Escape");
  await until(async () => (await rect(canvas(page))).top > 0, "Esc ended canvas fullscreen");
  await settled(page);
  await fillsBody(page, "after canvas fullscreen");
  assert.equal(await page.evaluate(() => window.notesHarness.status?.state), "saved", "the save status is gone outside fullscreen");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a save that fails in fullscreen still raises an alert", async () => {
  const { page, problems, context } = await openCanvas(OWNER, 2);
  await page.evaluate(() => window.notesHarness.installPanelFullscreen());
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await until(async () => (await rect(canvas(page))).top === 0, "panel fullscreen covered the window");
  await page.evaluate(() => { window.notesHarness.failSaves = true; });
  await stroke(page, [[300, 300], [340, 320], [380, 330]], { pressures: [0.4, 0.6, 0.7] });
  await save(page);
  const alert = page.getByRole("alert");
  await alert.first().waitFor();
  assert.equal(await alert.first().isVisible(), true, "the failed save is silent in fullscreen");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the zoom stack zooms in and out, resets and fits the drawing; the keys do the same", async () => {
  const { page, problems, context } = await openCanvas();
  const zoom = page.getByRole("group", { name: "Zoom" });
  const level = zoom.getByRole("button", { name: /^Reset zoom/ });
  const percent = async () => Number((await level.textContent()).trim().replace("%", ""));
  // Top right of the canvas, stacked vertically.
  const stack = await rect(zoom), box = await rect(canvas(page));
  assert.ok(box.right - stack.right <= 24 && stack.top - box.top <= 24, "the zoom stack is not in the top-right corner");
  assert.ok(stack.height > stack.width * 2, "the zoom controls are not a vertical stack");
  assert.equal(await percent(), 100);
  await zoom.getByRole("button", { name: "Zoom in" }).click();
  assert.equal(await percent(), 125);
  await zoom.getByRole("button", { name: "Zoom out" }).click();
  await zoom.getByRole("button", { name: "Zoom out" }).click();
  assert.equal(await percent(), 80);
  await level.click();
  assert.equal(await percent(), 100);
  await zoom.getByRole("button", { name: "Fit to content" }).click();
  assert.notEqual(await percent(), 100, "Fit did not frame the page's two stickies");
  await canvas(page).focus();
  await page.keyboard.press("0");
  assert.equal(await percent(), 100);
  await page.keyboard.press("+");
  assert.equal(await percent(), 125);
  await page.keyboard.press("-");
  assert.equal(await percent(), 100);
  assert.equal(await zoom.getByRole("button", { name: "Zoom in" }).getAttribute("aria-keyshortcuts"), "+");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a pen stroke is saved with its pressure and drawn as smooth variable-width ink", async () => {
  const { page, problems, context } = await openCanvas(OWNER, 2);
  // The broadest pen size (3 → 4 → 8), so the width follows pressure by whole pixels.
  const size = tools(page).getByRole("button", { name: /^Stroke size/ });
  await size.click();
  await size.click();
  assert.equal(await size.getAttribute("aria-label"), "Stroke size 8");
  const points = Array.from({ length: 40 }, (_, i) => [300 + i * 10, 300 + Math.sin(i / 5) * 20]);
  const pressures = points.map((_, i) => 0.15 + 0.8 * Math.sin((i / (points.length - 1)) * Math.PI));
  const before = await page.evaluate(() => window.notesHarness.calls.length);
  await stroke(page, points, { pressures });
  await save(page);
  await until(async () => (await page.evaluate(() => window.notesHarness.saved(2).document.elements.length)) === 1, "the stroke was saved");
  const document = await page.evaluate(() => window.notesHarness.saved(2).document);
  const [ink] = document.elements;
  assert.equal(ink.kind, "pen");
  assert.equal(ink.points.length, points.length, "samples were dropped");
  const kept = ink.points.map((point) => point[2]);
  for (const [i, pressure] of kept.entries()) assert.ok(Math.abs(pressure - pressures[i]) < 1e-6, `sample ${i} lost its pressure`);
  assert.ok(ink.points.every((point) => point.length === 3), "points are not [x, y, pressure]");
  assert.ok(await page.evaluate((before) => window.notesHarness.calls.slice(before).some((call) => call.method === "POST" && /\/notes\/pages\/2$/.test(call.path)), before));
  // Drawn: the ink is wider where the pen pressed harder (pixel coverage across the line).
  const widths = await canvas(page).evaluate((node, columns) => {
    const ctx = node.getContext("2d");
    const ratio = devicePixelRatio;
    const background = ctx.getImageData(2, 2, 1, 1).data;
    // Coverage, not a pixel count: each pixel adds how far it is from the paper towards full ink.
    const diffs = columns.map((x) => {
      const column = ctx.getImageData(Math.round(x * ratio), Math.round(200 * ratio), 1, Math.round(200 * ratio)).data;
      const out = [];
      for (let i = 0; i < column.length; i += 4) out.push(Math.abs(column[i] - background[0]) + Math.abs(column[i + 1] - background[1]) + Math.abs(column[i + 2] - background[2]));
      return out;
    });
    const full = Math.max(...diffs.flat());
    return diffs.map((column) => column.reduce((sum, diff) => sum + diff / full, 0) / ratio);
  }, [320, 495, 680]);
  assert.ok(widths[1] > widths[0] * 1.4 && widths[1] > widths[2] * 1.4, `the ink is not wider under harder pressure: ${widths}`);
  // A hovering pen (no buttons) shows a ring the size of the line it will draw, and none once it leaves.
  await canvas(page).evaluate((node) => {
    const box = node.getBoundingClientRect();
    node.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, pointerType: "pen", clientX: box.left + 900, clientY: box.top + 500, pressure: 0, buttons: 0 }));
  });
  const ring = page.locator(".ink-cursor");
  await ring.waitFor();
  const preview = await rect(ring), stage = await rect(canvas(page));
  near(preview.width, 8, "the hover ring is not the stroke size");
  near(preview.left + preview.width / 2, stage.left + 900, "the hover ring is not under the pen");
  await canvas(page).evaluate((node) => node.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 7, pointerType: "pen" })));
  await ring.waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("with Pen only on, a finger pans the canvas instead of drawing; the toggle sits in the dock", async () => {
  const { page, problems, context } = await openCanvas(OWNER, 2);
  const toggle = tools(page).getByRole("button", { name: "Pen only", exact: true });
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await toggle.click();
  await until(async () => (await toggle.getAttribute("aria-pressed")) === "true", "Pen only turned on");
  const before = await page.evaluate(() => window.notesHarness.calls.length);
  await stroke(page, Array.from({ length: 12 }, (_, i) => [400 + i * 15, 400]), { type: "touch", id: 31 });
  await until(async () => page.evaluate((before) => window.notesHarness.calls.slice(before).some((call) => call.path.endsWith("/notes/pages/2/viewport")), before), "the pan was saved as the view");
  const viewport = await page.evaluate(() => window.notesHarness.calls.filter((call) => call.path.endsWith("/notes/pages/2/viewport")).at(-1).body.viewport);
  near(viewport.x, 165, "the finger did not pan the canvas");
  await save(page);
  assert.equal((await page.evaluate(() => window.notesHarness.saved(2).document.elements.length)), 0, "the finger drew");
  // The pen still draws.
  await stroke(page, [[300, 300, 0.5], [340, 320], [380, 330]], { pressures: [0.4, 0.6, 0.7] });
  await save(page);
  await until(async () => (await page.evaluate(() => window.notesHarness.saved(2).document.elements.length)) === 1, "the pen drew");
  assert.deepEqual(problems, []);
  await context.close();
});
