// rika!'s own dividers keep up with the hand, however much is beside them: a step of a drag touches what moves, not the page.
// Counted, not timed: how many elements the browser works out the style of again at a step.
// Run as every browser test is (app.mjs).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, rect, startApp } from "./app.mjs";

let app;
before(async () => {
  app = await startApp();
  const { notebooks } = await app.kitty.request("/notes");
  const part = (n) => `## Part ${n}\n\nSome **bold** words, a [link](https://example.com) and $x_{${n}}^2$ in a line that wraps at most widths of the pane it is shown in.\n\n- one\n- two`;
  await app.kitty.request("/documents", { title: "Long", content: Array.from({ length: 80 }, (_, n) => part(n)).join("\n\n"), format: "markdown", notebook_id: notebooks[0].id });
});
after(() => app?.stop());

/** A computer on which every picture comes late: what is beside a divider is held (src/lib/pace.ts), whatever runs these tests. */
const slow = (context) => context.addInitScript(() => {
  const now = performance.now.bind(performance);
  let late = 0;
  performance.now = () => now() + late;
  const next = () => { late += 50; requestAnimationFrame(next); };
  requestAnimationFrame(next);
});
/** A long document, its source beside its preview. */
async function long(page) {
  await page.evaluate(() => (location.hash = "#documents"));
  await page.getByRole("navigation", { name: "Everything written", includeHidden: true }).getByRole("button", { name: /^Long/, includeHidden: true }).first().evaluate((row) => row.click());
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Source and preview", exact: true }).click();
  await page.getByRole("region", { name: "Document preview" }).getByRole("heading", { name: "Part 79" }).waitFor();
}
/** Drags a divider `by` px in steps, a picture each; `now` runs before it is let go. The elements restyled at a step, and all there are. */
async function drag(page, divider, by, now = async () => {}) {
  const box = await rect(divider);
  const [x, y] = [box.left + box.width / 2, box.top + 200];
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 10, y);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await cdp.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline"] } });
  for (let step = 2; step <= 10; step += 1) {
    await page.mouse.move(x + (by * step) / 10, y);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  await done;
  await now(x + by);
  await page.mouse.up();
  const restyled = events.filter((event) => event.name === "UpdateLayoutTree").reduce((sum, event) => sum + (event.args.elementCount ?? 0), 0);
  return { step: Math.round(restyled / 9), all: await page.evaluate(() => document.querySelectorAll("*").length), selected: await page.evaluate(() => String(getSelection())) };
}

test("a document's source and preview", async () => {
  const { page, problems, context } = await app.open("documents", { viewport: DESKTOP, setup: slow });
  await long(page);
  const divider = page.getByRole("separator", { name: "Resize source and preview" });
  /** The preview's text is as wide as its pane has room for. */
  const wrapped = () => page.waitForFunction(() => {
    const pane = document.querySelector(".preview"), { paddingLeft, paddingRight } = getComputedStyle(pane);
    return document.querySelector(".preview .paper").offsetWidth === Math.min(680, pane.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
  });
  const { step, all, selected } = await drag(page, divider, 180, async (x) => {
    const box = await rect(divider);
    assert.ok(Math.abs(box.left + box.width / 2 - x) < 16, `the divider is at ${box.left}, the pointer at ${x}`);
    await wrapped();
  });
  assert.ok(step < all / 4, `${step} of ${all} elements restyled at a step`);
  assert.equal(selected, "");
  await wrapped();
  // The arrow keys, a step at a time.
  const share = Number(await divider.getAttribute("aria-valuenow"));
  await divider.press("ArrowLeft");
  assert.equal(Number(await divider.getAttribute("aria-valuenow")), share - 4);
  await wrapped();
  assert.deepEqual(problems, []);
  await context.close();
});

test("the build editor beside the app, which makes room where the hand rests", async () => {
  const { page, problems, context } = await app.open("settings/build", { viewport: DESKTOP, setup: slow });
  const shell = page.locator(".shell");
  const wide = (await rect(shell)).right;
  await page.getByRole("button", { name: "Open build editor" }).click();
  const editor = page.getByRole("complementary", { name: "Build editor" });
  const together = async () => Math.abs((await rect(shell)).right - (await rect(editor)).left) < 1;
  assert.ok(await together(), "the app ends where the editor begins");
  await long(page);
  const { step, all, selected } = await drag(page, page.getByRole("separator", { name: "Resize build editor" }), -180, async (x) => {
    assert.ok(Math.abs((await rect(editor)).left - x) < 12, `the editor begins at ${(await rect(editor)).left}, the pointer is at ${x}`);
    await page.waitForFunction(() => Math.abs(document.querySelector(".shell").getBoundingClientRect().right - document.querySelector(".build-editor").getBoundingClientRect().left) < 1);
  });
  assert.ok(step < all / 4, `${step} of ${all} elements restyled at a step`);
  assert.equal(selected, "");
  assert.ok(await together(), "let go, the app ends where the editor begins");
  // The arrow keys, a step at a time.
  const before = (await rect(editor)).width;
  await page.getByRole("separator", { name: "Resize build editor" }).press("ArrowRight");
  await page.waitForFunction((width) => document.querySelector(".build-editor").getBoundingClientRect().width === width - 24, before);
  await page.waitForFunction(() => Math.abs(document.querySelector(".shell").getBoundingClientRect().right - document.querySelector(".build-editor").getBoundingClientRect().left) < 1);
  await page.getByRole("button", { name: "Close build editor" }).click();
  await page.waitForFunction((right) => document.querySelector(".shell").getBoundingClientRect().right === right, wide);
  assert.deepEqual(problems, []);
  await context.close();
});
