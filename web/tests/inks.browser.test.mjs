// The four pens, the marker, fresh ink and what lies under them, in a real browser against the notes harness (synthetic data).
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/inks.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { STRIDE, unpack } from "../src/lib/ink/samples.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
let server, browser;
before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
const picture = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
async function open(t, id = 2, before = "") {
  const context = await browser.newContext({ viewport: { width: 1536, height: 830 } });
  t.after(() => context.close());
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => problems.push(error.message));
  if (before) await page.addInitScript(before);
  await page.goto(new URL(`tests/notes-harness.html?page=${id}`, server.resolvedUrls.local[0]).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.notesHarness, null, { timeout: 60000 });
  await draws(page);
  t.after(() => assert.deepEqual(problems, []));
  return page;
}
async function draws(page) {
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas(page).focus();
  await picture(page);
}
const tools = (page) => page.getByRole("toolbar", { name: "Drawing tools" });
const tool = (page, name) => tools(page).getByRole("button", { name, exact: true });
/** What desktop/src/pen.rs hands the page. */
const give = (page, samples) => canvas(page).evaluate((node, samples) => {
  const box = node.getBoundingClientRect(), now = performance.now();
  dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => [now + t, box.left + x, box.top + y, ...more]) } }));
}, samples);
const along = (from, to, n = 30, p = 0.5) => Array.from({ length: n }, (_, i) => [i * 8, from[0] + ((to[0] - from[0]) * i) / (n - 1), from[1] + ((to[1] - from[1]) * i) / (n - 1), p + (i % 2) * 0.002, 0, 0, 1]);
const lifted = (samples) => { const [t, x, y] = samples.at(-1); return [...samples, [t + 8, x, y, 0, 0, 0, 0]]; };
const write = async (page, from, to, n, p) => { await give(page, lifted(along(from, to, n, p))); await picture(page); };
const saved = async (page, id = 2) => {
  await canvas(page).focus();
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => window.notesHarness.status?.state === "saved");
  return page.evaluate((id) => window.notesHarness.saved(id).document, id);
};
/** The colour of a pixel as it is seen: the page and the wet ink over it. */
async function seen(page, x, y) {
  const box = await canvas(page).boundingBox(), shot = await page.screenshot({ clip: { x: box.x + x, y: box.y + y, width: 1, height: 1 } });
  return page.evaluate(async (data) => { const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))])), ctx = new OffscreenCanvas(1, 1).getContext("2d"); ctx.drawImage(image, 0, 0); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); }, shot.toString("base64"));
}
/** The same from the page's own canvas, where a screenshot would be too slow. */
const drawn = (page, x, y) => canvas(page).evaluate((node, [x, y]) => [...node.getContext("2d").getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);
const more = async (page) => { await tool(page, "More canvas tools").click(); const menu = page.getByRole("dialog", { name: "Canvas options" }); await menu.waitFor(); return menu; };

test("the pen pressed again offers exactly the four pens, and each keeps its size", async (t) => {
  const page = await open(t);
  await tool(page, "Pen").click();
  const menu = page.getByRole("dialog", { name: "Pen" });
  assert.deepEqual((await menu.getByRole("button").allTextContents()).map((text) => text.trim()), ["Even line", "Fountain pen", "Brush", "Fresh ink"]);
  assert.equal(await menu.getByRole("button", { name: "Even line" }).getAttribute("aria-pressed"), "true");
  await menu.getByRole("button", { name: "Brush" }).click();
  await tool(page, "Stroke size 3").click();
  await tool(page, "Pen").click();
  await menu.getByRole("button", { name: "Fountain pen" }).click();
  await tool(page, "Stroke size 3").waitFor();
  await write(page, [300, 300], [500, 300]);
  await tool(page, "Highlight").click();
  await tool(page, "Stroke size 17").waitFor();
  await page.reload();
  await page.waitForFunction(() => !!window.notesHarness);
  await draws(page);
  await tool(page, "Stroke size 3").waitFor();
  await tool(page, "Pen").click();
  await menu.getByRole("button", { name: "Brush" }).click();
  await tool(page, "Stroke size 4").waitFor();
  await write(page, [300, 400], [500, 400]);
  const { nib, width } = (await saved(page)).elements.at(-1);
  assert.deepEqual([nib, width], ["brush", 4]);
});

test("the words stay white under the marker, while it is drawn and after, and a nearly straight band pulls itself straight", async (t) => {
  const page = await open(t);
  await tools(page).getByRole("group", { name: /colours/ }).getByRole("button").first().click();
  await write(page, [400, 200], [400, 400], 30);
  const white = await seen(page, 400, 300);
  assert.ok(Math.min(...white) > 200, `${white}`);
  await tool(page, "Highlight").click();
  await tools(page).getByRole("group", { name: /colours/ }).getByRole("button").nth(1).click();
  const wavy = along([300, 300], [520, 306], 40).map(([time, x, y, ...rest], i) => [time, x, y + 3 * Math.sin(i / 4), ...rest]);
  await give(page, wavy);
  await picture(page);
  assert.deepEqual(await seen(page, 400, 303), white, "the word is tinted while the band is drawn");
  assert.ok(Math.max(...(await seen(page, 350, 301))) > 40, "there is no band yet");
  await give(page, [[330, 520, 306, 0, 0, 0, 0]]);
  await page.waitForTimeout(250);
  await picture(page);
  assert.deepEqual(await seen(page, 400, 303), white, "the word is tinted after");
  const [word, band] = (await saved(page)).elements;
  assert.deepEqual([word.kind, band.kind, band.nib, band.width], ["pen", "highlighter", "band", 17]);
  const line = unpack(band.ink).samples;
  assert.ok(line.every((value, i) => i % STRIDE !== 1 || value === line[1]), "the band is not level");
  // The page shows it where the hand left it, with ends cut straight.
  const beside = await drawn(page, 296, 303), inside = await drawn(page, 304, 303);
  assert.ok(Math.max(...beside) < 5 && Math.max(...inside) > 40, `${beside} ${inside}`);
});

test("a stroke that begins while a band still pulls itself straight loses nothing", async (t) => {
  const page = await open(t);
  await tool(page, "Highlight").click();
  await give(page, lifted(along([300, 300], [520, 306], 40).map(([time, x, y, ...rest], i) => [time, x, y + 3 * Math.sin(i / 4), ...rest])));
  await give(page, along([300, 500], [520, 700], 40));
  await picture(page);
  assert.ok(Math.max(...(await drawn(page, 400, 303))) > 40, "the first band is gone");
  await give(page, [[330, 520, 700, 0, 0, 0, 0]]);
  const { elements } = await saved(page);
  assert.equal(elements.length, 2);
  // Straight from its first point to its last: that is all it needs.
  assert.equal(unpack(elements[0].ink).samples.length, 2 * STRIDE);
});

test("fresh ink settles into grey over a minute without drawing the page again, and has settled when the page is opened again", async (t) => {
  // The page's own clock, which the test moves on.
  const page = await open(t, 2, "{ const real = performance.now.bind(performance); window.later = 0; performance.now = () => real() + window.later; }");
  await tools(page).getByRole("group", { name: /colours/ }).getByRole("button").first().click();
  await tool(page, "Pen").click();
  await page.getByRole("dialog", { name: "Pen" }).getByRole("button", { name: "Fresh ink" }).click();
  await write(page, [300, 300], [600, 300], 30, 0.9);
  const shade = async () => (await drawn(page, 450, 300))[0], first = await shade();
  assert.ok(first > 245, `it begins at ${first}`);
  const ages = [first];
  await page.evaluate(() => {
    const ctx = document.querySelector("canvas[data-ink]").getContext("2d"), fill = ctx.fillRect.bind(ctx), clip = ctx.rect.bind(ctx);
    window.cleared = [];
    ctx.rect = (x, y, w, h) => { window.cleared.push(w * h); clip(x, y, w, h); };
    ctx.fillRect = fill;
  });
  for (const later of [20_000, 40_000, 61_000]) {
    await page.evaluate((later) => { window.later = later; }, later);
    await page.waitForTimeout(1300);
    ages.push(await shade());
  }
  assert.deepEqual([...ages].sort((a, b) => b - a), ages);
  assert.ok(ages[1] < 240 && ages[1] > 170 && ages[3] < 160, `${ages}`);
  const cleared = await page.evaluate(() => window.cleared);
  assert.ok(cleared.length <= 8 && Math.max(...cleared) < 330 * 40, `it drew ${cleared}`);
  await page.waitForTimeout(1300);
  assert.equal(await page.evaluate(() => window.cleared.length), cleared.length, "settled ink is still drawn again");
  const [e] = (await saved(page)).elements;
  assert.deepEqual(Object.keys(e).filter((key) => /at|age|born/.test(key)), [], "its age was saved");
  // Written again and left at once: it comes back settled.
  await write(page, [300, 400], [600, 400], 30, 0.9);
  assert.ok((await drawn(page, 450, 400))[0] > 245);
  await saved(page);
  await page.evaluate(() => { location.hash = "#notes/3"; });
  await page.waitForFunction(() => window.notesHarness.shown?.id === 3);
  await page.evaluate(() => { location.hash = "#notes/2"; });
  await page.waitForFunction(() => window.notesHarness.shown?.id === 2);
  await picture(page);
  assert.ok((await drawn(page, 450, 400))[0] < 160, "it is fresh again after reopening");
});

test("on the engineering pad a line that is held at its end catches on the squares", async (t) => {
  const page = await open(t), menu = await more(page);
  assert.equal((await menu.getByRole("combobox", { name: "Paper" }).textContent()).trim(), "Plain");
  await menu.getByRole("combobox", { name: "Paper" }).click();
  await page.getByRole("option", { name: "Engineering pad" }).click();
  await page.keyboard.press("Escape");
  await picture(page);
  assert.deepEqual([await drawn(page, 13, 260), await drawn(page, 13, 286), await drawn(page, 13, 270)], [[28, 68, 48], [15, 36, 24], [0, 0, 0]]);
  const held = along([265, 254], [525, 263], 30);
  await give(page, held);
  await page.waitForTimeout(650);
  await give(page, [[1000, 525, 263, 0, 0, 0, 0]]);
  const { elements: [line], background } = await saved(page);
  assert.equal(background, "engineering");
  assert.deepEqual([line.x, line.y, line.w, line.h], [260, 260, 260, 0]);
});

test("a new page is plain", async (t) => {
  const page = await open(t);
  await page.evaluate(() => { const real = window.fetch; window.fetch = (input, init) => (/\/notes\/pages$/.test(String(input)) && init?.method === "POST" ? real("/api/notes/pages/3") : real(input, init)); });
  await page.keyboard.press("Control+Alt+n");
  await page.waitForFunction(() => window.notesHarness.shown?.id === 3);
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.notesHarness.saved(3).document.background), undefined);
});

const pdf = { name: "Lecture.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-made up") };
const asked = (page) => page.evaluate(() => window.notesHarness.calls.filter((call) => /\/notes\/slides\/a+\/\d+\?/.test(call.path)).map((call) => call.path));

test("a PDF lies under the pen as slides, only those in sight are drawn, and nothing picks them up or erases them", async (t) => {
  const page = await open(t);
  await page.evaluate(() => { window.notesHarness.deck = 60; });
  const menu = await more(page);
  await menu.getByRole("combobox", { name: "Paper" }).click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("option", { name: "Slides…" }).click()]);
  await chooser.setFiles(pdf);
  await page.waitForFunction(() => document.querySelector("canvas[data-ink]").getContext("2d").getImageData(500, 230, 1, 1).data[0] === 255);
  assert.deepEqual(await drawn(page, 500, 400), [0, 0, 0]);
  const first = await asked(page);
  assert.ok(first.length <= 4 && first.every((path) => path.includes("dark=1") && path.includes("width=934")), `${first}`);
  let doc = await saved(page);
  assert.equal(doc.slides.length, 60);
  assert.deepEqual([doc.slides[0].x, doc.slides[0].y, doc.slides[0].w], [48, 58, 934]);
  // Written on, erased over, picked at: the slide stays.
  await write(page, [200, 500], [500, 500]);
  await page.keyboard.press("e");
  await write(page, [350, 450], [350, 550]);
  await page.keyboard.press("v");
  await canvas(page).click({ position: { x: 500, y: 230 } });
  assert.equal(await page.getByRole("group", { name: "Selected element actions" }).count(), 0);
  doc = await saved(page);
  assert.deepEqual([doc.elements.length, doc.slides.length], [0, 60]);
  // Through all sixty, and the last one is there.
  for (let i = 0; i < 60; i++) { await canvas(page).evaluate((node) => node.dispatchEvent(new WheelEvent("wheel", { deltaY: 740, bubbles: true, cancelable: true }))); await page.waitForTimeout(16); }
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => /\/60\?width=934&dark=1$/.test(call.path)));
  assert.equal(new Set(await asked(page)).size, (await asked(page)).length, "a slide was drawn twice");
  // Undo takes the slides away again.
  await page.keyboard.press("0");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  assert.equal((await saved(page)).slides, undefined);
});

test("a slide let go on the page is sharp at the zoom it is read at, and can have its own colours back", async (t) => {
  const page = await open(t);
  await canvas(page).evaluate((node) => {
    const data = new DataTransfer();
    data.items.add(new File(["%PDF-made up"], "Lecture.pdf", { type: "application/pdf" }));
    for (const type of ["dragover", "drop"]) node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  await page.waitForFunction(() => document.querySelector("canvas[data-ink]").getContext("2d").getImageData(500, 230, 1, 1).data[0] === 255);
  await tools(page).waitFor();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => call.path.includes("width=1168")));
  // Far in, only the parts in sight.
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => call.path.includes("&left=")));
  await page.waitForTimeout(300);
  const parts = (await asked(page)).filter((path) => path.includes("&left="));
  const each = Map.groupBy(parts, (path) => /width=(\d+)/.exec(path)[1]);
  for (const [wide, all] of each) assert.ok(all.length <= 6 && new Set(all).size === all.length, `${all.length} parts of ${wide}`);
  await page.keyboard.press("0");
  await page.getByRole("button", { name: "Fit to content" }).click();
  await page.keyboard.press("0");
  await canvas(page).evaluate((node) => node.dispatchEvent(new WheelEvent("wheel", { deltaY: 1, bubbles: true, cancelable: true })));
  let menu = await more(page);
  const turn = menu.getByRole("checkbox", { name: /^Slide \d in its own colours$/ }), before = (await asked(page)).filter((path) => !path.includes("dark=1")).length;
  assert.equal(before, 0);
  await turn.check();
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => /\/notes\/slides\/a+\/\d\?width=\d+$/.test(call.path)));
  const doc = await saved(page);
  assert.equal(doc.slides.filter((slide) => slide.own).length, 1);
  menu = await more(page);
  await menu.getByRole("combobox", { name: "Paper" }).click();
  await page.getByRole("option", { name: "Plain" }).click();
  assert.equal((await saved(page)).slides, undefined);
});

test("slides are exported as a PDF with the ink on them", async (t) => {
  const page = await open(t);
  await page.locator('input[aria-label="Slides"]').setInputFiles(pdf);
  await page.waitForFunction(() => window.notesHarness.calls.some((call) => call.path.includes("dark=1")));
  await write(page, [1100, 200], [1300, 300]);
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export as PDF" }).click()]);
  assert.match(download.suggestedFilename(), /\.pdf$/);
  const sent = await page.evaluate(() => window.notesHarness.calls.find((call) => call.path.endsWith("/notes/slides/export")).body);
  assert.equal(sent.paper, "#000000");
  assert.deepEqual(sent.pages.map((sheet) => [sheet.slides.length, sheet.ink.includes("<path")]), [[1, true], [1, false], [1, false]]);
});
