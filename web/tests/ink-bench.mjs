// What writing costs, in Chromium: samples kept, sample to picture, work a picture, size of the page.
// node tests/ink-bench.mjs [root]   (root: another checkout's web folder, to compare; browser variables as for the tests)
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { page as pageOf, pointsElement, word } from "./inkStrokes.js";

const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch();
const p50 = (v) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0, p95 = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.95)] ?? 0;
const ms = (v) => `${p50(v).toFixed(1)} / ${p95(v).toFixed(1)} ms`;

async function open(elements) {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1200 } })).newPage();
  await page.addInitScript(() => {
    // Each picture's work, and how old its newest sample is once it is drawn.
    const real = window.requestAnimationFrame.bind(window), log = (window.inkLog = { work: [], age: [], newest: 0 });
    let batch = 0, began = 0;
    window.requestAnimationFrame = (run) => real((time) => {
      if (batch !== time) { batch = time; began = performance.now(); setTimeout(() => { if (!log.on) return; log.work.push(log.end - began); if (log.newest) { log.age.push(log.end - log.newest); log.newest = 0; } }); }
      run(time);
      log.end = performance.now();
    });
    addEventListener("pointermove", (e) => { if (log.on) log.newest = e.timeStamp; }, true);
  });
  await page.goto(new URL("tests/notes-harness.html?page=2", server.resolvedUrls.local[0]).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.notesHarness, null, { timeout: 60000 });
  if (elements) {
    await page.evaluate((elements) => window.notesHarness.fill(3, elements), elements);
    await page.evaluate(() => { location.hash = "#notes/3"; });
    await page.waitForTimeout(500);
  }
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await page.waitForTimeout(800);
  const box = await page.getByLabel(/^Infinite drawing canvas/).boundingBox();
  return { page, box, cdp: await page.context().newCDPSession(page) };
}
const pen = (cdp, type, x, y, force = 0, tiltX = 0, tiltY = 0) => cdp.send("Input.dispatchMouseEvent", { type, x, y, force, tiltX, tiltY, pointerType: "pen",
  button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : force ? 1 : 0, clickCount: 1 });
async function write({ cdp, box }, samples, rate) {
  const at = (s) => [box.x + s[1], box.y + s[2], s[3], Math.round(s[4]), Math.round(s[5])];
  await pen(cdp, "mousePressed", ...at(samples[0]));
  const began = performance.now(), sent = [];
  for (let i = 1; i < samples.length; i++) {
    const wait = began + (i * 1000) / rate - performance.now();
    if (wait > 1) await new Promise((r) => setTimeout(r, wait));
    sent.push(pen(cdp, "mouseMoved", ...at(samples[i])));
  }
  await Promise.all(sent);
  await pen(cdp, "mouseReleased", ...at(samples.at(-1)));
}
const measured = async (page, act) => {
  await page.evaluate(() => { Object.assign(window.inkLog, { on: true, work: [], age: [], newest: 0 }); });
  await act();
  await page.waitForTimeout(100);
  return page.evaluate(() => { window.inkLog.on = false; return { work: window.inkLog.work, age: window.inkLog.age }; });
};
const pointsOf = (page, id) => page.evaluate((id) => window.notesHarness.saved(id).document.elements.map((e) => window.notesHarness.countInk(e)), id);

for (const rate of [133, 240]) {
  const run = await open(), words = [0, 1, 2, 3].map((i) => word(200 + i * 300, 400, { letters: 6, size: 40, rate, seed: i + 3 }));
  const { age, work } = await measured(run.page, async () => { for (const w of words) await write(run, w, rate); });
  await run.page.keyboard.press("Control+s");
  await run.page.waitForTimeout(500);
  const kept = (await pointsOf(run.page, 2)).reduce((a, b) => a + b, 0), given = words.reduce((a, w) => a + w.length, 0);
  console.log(`${rate}/s, empty page: kept ${kept} of ${given} samples; sample to picture ${ms(age)}; work a picture ${ms(work)}`);
  await run.page.context().close();
}
const full = pageOf(3000), run = await open(full.map((samples, i) => pointsElement(samples, i)));
console.log(`3,000 strokes, ${full.reduce((a, w) => a + w.length, 0)} samples, as points: ${(await run.page.evaluate(() => JSON.stringify(window.notesHarness.saved(3).document).length) / 1048576).toFixed(2)} MB`);
let { work, age } = await measured(run.page, () => write(run, word(300, 500, { letters: 8, size: 40, rate: 133 }), 133));
console.log(`  writing on it: work a picture ${ms(work)}; sample to picture ${ms(age)}`);
({ work } = await measured(run.page, async () => { await run.page.mouse.move(900, 600); for (let i = 0; i < 40; i++) { await run.page.mouse.wheel(3, 12); await run.page.waitForTimeout(12); } }));
console.log(`  panning: work a picture ${ms(work)}`);
await run.page.keyboard.down("Control");
({ work } = await measured(run.page, async () => { for (let i = 0; i < 40; i++) { await run.page.mouse.wheel(0, i < 20 ? 6 : -6); await run.page.waitForTimeout(12); } }));
await run.page.keyboard.up("Control");
console.log(`  zooming: work a picture ${ms(work)}`);
{
  const size = await run.page.evaluate(() => JSON.stringify(window.notesHarness.packInk(window.notesHarness.saved(3).document)).length);
  console.log(`  packed: ${(size / 1048576).toFixed(2)} MB`);
}
await browser.close();
await server.close();
