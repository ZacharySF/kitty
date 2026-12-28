// What the browser tests of the drawing page share: the notes harness with a page open for drawing, and a pen on it.
import { after, before } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
let server, browser;
export function setUp(options = {}) {
  before(async () => {
    server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
    await server.listen();
    browser = await chromium.launch(options);
  });
  after(async () => { await browser?.close(); await server?.close(); });
}
export const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
export const picture = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
export const tools = (page) => page.getByRole("toolbar", { name: "Drawing tools" });
export const tool = (page, name) => tools(page).getByRole("button", { name, exact: true });
export const more = async (page) => { await tool(page, "More canvas tools").click(); const menu = page.getByRole("dialog", { name: "Canvas options" }); await menu.waitFor(); return menu; };
export const stage = (page, locator) => locator.boundingBox();
/** Page `id` open for drawing. `fill`: elements by page, `file`: classes by page; `still`: with reduced motion. */
export async function open(t, { id = 2, fill = {}, file = {}, script, permissions = [], still = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1536, height: 830 }, permissions, reducedMotion: still ? "reduce" : "no-preference" });
  t.after(() => context.close());
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => problems.push(error.message));
  if (script) await page.addInitScript(script);
  const base = server.resolvedUrls.local[0];
  // Another page first, so that what is put on this one is there when it opens.
  await page.goto(new URL(`tests/notes-harness.html?page=1`, base).href, { timeout: 60000 });
  await page.waitForFunction(() => window.notesHarness?.shown?.id === 1, null, { timeout: 60000 });
  await page.evaluate(({ id, fill, file }) => {
    for (const [page, elements] of Object.entries(fill)) window.notesHarness.fill(+page, elements);
    for (const [page, subject] of Object.entries(file)) window.notesHarness.file(+page, subject);
    location.hash = `#notes/${id}`;
  }, { id, fill, file });
  await page.waitForFunction((id) => window.notesHarness.shown?.id === id, id);
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas(page).focus();
  await picture(page);
  t.after(() => assert.deepEqual(problems, []));
  /** What desktop/src/pen.rs hands the page. */
  const give = async (samples) => {
    await canvas(page).evaluate((node, samples) => {
      const box = node.getBoundingClientRect(), now = performance.now();
      dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => [now + t, box.left + x, box.top + y, ...more]) } }));
    }, samples);
    await picture(page);
  };
  return { page, give, context };
}
export const along = (from, to, n = 30, p = 0.5) => Array.from({ length: n }, (_, i) => [i * 8, from[0] + ((to[0] - from[0]) * i) / (n - 1), from[1] + ((to[1] - from[1]) * i) / (n - 1), p + (i % 2) * 0.002, 0, 0, 1]);
export const lifted = (samples) => { const [t, x, y] = samples.at(-1); return [...samples, [t + 8, x, y, 0, 0, 0, 0]]; };
export async function saved(page, id = 2) {
  await canvas(page).focus();
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => window.notesHarness.status?.state === "saved");
  return page.evaluate((id) => window.notesHarness.saved(id).document, id);
}
/** A pixel of the page's own canvas. */
export const drawn = (page, x, y) => canvas(page).evaluate((node, [x, y]) => [...node.getContext("2d").getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);
/** The pen is taken away: until then the mouse is its double, and the page does not hear it. */
export const gone = (page) => page.evaluate(() => { dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: [[performance.now()]] } })); });
