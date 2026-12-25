// The canvas map behind Aspire and the Brain's 2D view (src/lib/graph.ts), with a real pointer.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function harness() {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/graph-harness.html", base).href);
  await page.waitForFunction(() => !!window.graphHarness);
  await call(page, "mount");
  return { page, problems };
}
const call = (page, name, ...args) => page.evaluate(([name, args]) => window.graphHarness[name](...args), [name, args]);
const selected = (page) => page.evaluate(() => [...window.graphHarness.selected]);
const near = (a, b, tolerance) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
const centreOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
const inside = (point, rect, margin = 0) => point.x > rect.left + margin && point.x < rect.right - margin && point.y > rect.top + margin && point.y < rect.bottom - margin;

test("it opens with every node in view, each one hit where it is drawn", async () => {
  const { page, problems } = await harness();
  const rect = await call(page, "stageRect");
  for (const id of await call(page, "ids")) {
    const point = await call(page, "point", id);
    assert.ok(inside(point, rect), `${id} is outside the stage after the first fit`);
    assert.equal(await call(page, "nodeAt", point.x, point.y), id);
  }
  assert.equal(await call(page, "nodeAt", rect.left + 2, rect.top + 2), null);
  assert.deepEqual(problems, []);
  await page.close();
});

test("the pointer names the node under it and a press opens it", async () => {
  const { page, problems } = await harness();
  const canvas = page.locator("#stage canvas");
  const point = await call(page, "point", "view:notes");
  await page.mouse.move(point.x, point.y, { steps: 4 });
  assert.equal(await canvas.getAttribute("title"), "Notes · Study");
  await page.mouse.click(point.x, point.y);
  assert.deepEqual(await selected(page), ["view:notes"]);
  const rect = await call(page, "stageRect");
  await page.mouse.move(rect.left + 3, rect.top + 3, { steps: 4 });
  assert.equal(await canvas.getAttribute("title"), "");
  assert.deepEqual(problems, []);
  await page.close();
});

test("focus centres a node, and focus(null) shows the whole map again", async () => {
  const { page } = await harness();
  const rect = await call(page, "stageRect");
  await call(page, "focus", "view:pipeline");
  assert.ok(near(await call(page, "point", "view:pipeline"), centreOf(rect), 40), "the focused node is not centred");
  await call(page, "focus", null);
  for (const id of await call(page, "ids")) assert.ok(inside(await call(page, "point", id), rect), `${id} left the view after fitting`);
  await page.close();
});

test("an untouched view refits when its stage resizes; a focused view stays on its node", async () => {
  const { page, problems } = await harness();
  for (const [width, height] of [[800, 220], [1000, 700], [360, 600], [800, 600]]) {
    await call(page, "resize", width, height);
    const rect = await call(page, "stageRect");
    for (const id of await call(page, "ids")) assert.ok(inside(await call(page, "point", id), rect, 8), `${id} is clipped by the ${width}×${height} stage`);
  }
  await call(page, "focus", "view:queue");
  await call(page, "resize", 800, 300);
  assert.ok(near(await call(page, "point", "view:queue"), centreOf(await call(page, "stageRect")), 40), "resizing lost the focused node");
  assert.deepEqual(problems, []);
  await page.close();
});

test("a dragged node follows the pointer and is not opened; a removed one is gone while the rest still work", async () => {
  const { page, problems } = await harness();
  const start = await call(page, "point", "view:reminders");
  const drop = { x: start.x + 90, y: start.y + 60 };
  await page.mouse.move(start.x, start.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 12 });
  await page.mouse.up();
  await call(page, "settled");
  assert.deepEqual(await selected(page), []);
  assert.ok(near(await call(page, "point", "view:reminders"), drop, 30), "the dragged node did not follow the pointer");
  await call(page, "remove", "view:library");
  assert.equal(await call(page, "point", "view:library"), null);
  await call(page, "focus", "view:jobs");
  const other = await call(page, "point", "view:jobs");
  await page.mouse.click(other.x, other.y);
  assert.deepEqual(await selected(page), ["view:jobs"]);
  assert.deepEqual(problems, []);
  await page.close();
});

test("a map in a tab that is not on screen ignores the pointer", async () => {
  const { page } = await harness();
  const point = await call(page, "point", "view:calendar");
  await call(page, "setActive", false);
  await page.mouse.move(point.x, point.y, { steps: 3 });
  await page.mouse.click(point.x, point.y);
  assert.deepEqual(await selected(page), []);
  assert.ok(!(await page.locator("#stage canvas").getAttribute("title")), "it named the node under the pointer");
  await page.close();
});

test("a node is hit a little beyond its edge, never far from it", async () => {
  const { page, problems } = await harness();
  await call(page, "focus", "view:library");
  const centre = await call(page, "point", "view:library");
  assert.equal(await call(page, "nodeAt", centre.x, centre.y), "view:library", "the point itself is not hit-testable");
  assert.equal(await call(page, "nodeAt", centre.x + 8, centre.y - 4), "view:library", "a near miss does not count");
  assert.notEqual(await call(page, "nodeAt", centre.x + 60, centre.y), "view:library", "the hit area reaches far past the point");
  assert.deepEqual(problems, []);
  await page.close();
});

test("links at rest are thin lines that still read against the page", async () => {
  const { page, problems } = await harness();
  await call(page, "focus", null);
  await page.mouse.move(1, 690);
  // Midpoint of the straight Study hub → Notes line.
  const a = await call(page, "point", "group:Study");
  const b = await call(page, "point", "view:notes");
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const line = await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector("#stage canvas");
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    const r = Math.round(8 * scale);
    const cx = Math.round((x - rect.left) * scale), cy = Math.round((y - rect.top) * scale);
    const pixels = canvas.getContext("2d").getImageData(cx - r, cy - r, 2 * r + 1, 2 * r + 1).data;
    const bg = [0x14, 0x11, 0x1b];
    const lum = (rgb) => {
      const [R, G, B] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * R + 0.7152 * G + 0.0722 * B;
    };
    const contrastOf = (rgba) => {
      const alpha = rgba[3] / 255;
      const over = [0, 1, 2].map((i) => rgba[i] * alpha + bg[i] * (1 - alpha));
      const [hi, lo] = [lum(over), lum(bg)].sort((m, n) => n - m);
      return (hi + 0.05) / (lo + 0.05);
    };
    let best = 0;
    const strong = [];
    for (let i = 0; i < pixels.length; i += 4) strong.push(contrastOf(pixels.slice(i, i + 4)));
    best = Math.max(...strong);
    // Line thickness in CSS px: pixels at least half as strong as the core, along one window column/row.
    const solid = strong.filter((v) => v >= 1 + (best - 1) * 0.5).length;
    return { contrast: best, solidCssPx2: solid / (scale * scale) };
  }, mid);
  const seen = `contrast ${line.contrast.toFixed(2)}, ${line.solidCssPx2.toFixed(1)} solid CSS px² in a 17px window`;
  assert.ok(line.contrast >= 2.5, `link core is too faint against the background (${seen})`);
  assert.ok(line.solidCssPx2 >= 14, `link is thinner than a pixel (${seen})`);
  assert.deepEqual(problems, []);
  await page.close();
});
