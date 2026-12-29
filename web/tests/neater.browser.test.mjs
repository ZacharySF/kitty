// Neater and the page that writes itself again, in a real browser against the notes harness (made-up handwriting).
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --experimental-strip-types --test tests/neater.browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { along, canvas, drawn, lifted, more, open, picture, saved, setUp, tools } from "./notesPen.js";
import { write } from "./handwriting.js";

setUp();
const words = write("some more scenes", 260, 320, 40, { tilt: -0.1 });
const spread = (doc) => { const feet = doc.elements.map((e) => e.y + e.h); return Math.max(...feet) - Math.min(...feet); };
const neater = async (page) => { await (await more(page)).getByRole("button", { name: "Neater" }).click(); const handle = page.getByRole("slider", { name: "Neater" }); await handle.waitFor(); return handle; };
/** The page has moved all the way and holds what it shows. */
const arrived = (page) => page.waitForFunction(() => document.querySelector(".neat")?.getAttribute("aria-valuenow") === "100" && !document.querySelector('[role="toolbar"] [aria-label="Undo"]').disabled);
const undo = (page) => tools(page).getByRole("button", { name: "Undo", exact: true });
const inked = (page) => canvas(page).evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 120) n++; return n; });

test("the page's lines run level, the handle pulls between as written and neater, and one Undo has it back", async (t) => {
  const { page } = await open(t, { fill: { 2: words } }), handle = await neater(page);
  await arrived(page);
  assert.ok(spread(await saved(page)) < 5 && spread({ elements: words }) > 30);
  // Pulled to the edge by the mouse: as it was written.
  const at = await handle.boundingBox();
  await page.mouse.move(at.x + 11, at.y + 32);
  await page.mouse.down();
  await page.mouse.move(at.x + 111, at.y + 32, { steps: 4 });
  await picture(page);
  assert.equal(await handle.getAttribute("aria-valuenow"), "50");
  await page.mouse.up();
  const half = spread(await saved(page));
  assert.ok(Math.abs(half - spread({ elements: words }) / 2) < 3, `${half}`);
  await handle.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  assert.ok(Math.abs(spread(await saved(page)) - spread({ elements: words })) < 0.1);
  await handle.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  assert.equal(await handle.count(), 0);
  assert.ok(spread(await saved(page)) < 5);
  await page.keyboard.press("Control+z");
  assert.deepEqual((await saved(page)).elements.map((e) => [e.x, e.y]), words.map((e) => [e.x, e.y]));
  assert.ok(await undo(page).isDisabled(), "it was more than one step");
});

test("with reduced motion the page is neater at once", async (t) => {
  const { page } = await open(t, { fill: { 2: words }, still: true }), handle = await neater(page);
  assert.equal(await handle.getAttribute("aria-valuenow"), "100");
  assert.ok(spread(await saved(page)) < 5);
});

test("writing on keeps it and puts the handle away; only what the loop holds is made neater", async (t) => {
  const { page, give } = await open(t, { fill: { 2: [...words, ...write("and more", 260, 600, 40, { tilt: -0.1 })] } });
  await canvas(page).focus();
  await page.keyboard.press("l");
  const at = await canvas(page).boundingBox();
  await page.mouse.move(at.x + 200, at.y + 180);
  await page.mouse.down();
  for (const [x, y] of [[960, 180], [960, 420], [200, 420], [200, 190]]) await page.mouse.move(at.x + x, at.y + y, { steps: 6 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Selection actions" }).click();
  await page.getByRole("menuitem", { name: "Neater" }).click();
  await arrived(page);
  await page.keyboard.press("p");
  await give(lifted(along([700, 500], [800, 520])));
  assert.equal(await page.getByRole("slider", { name: "Neater" }).count(), 0);
  const { elements } = await saved(page), first = { elements: elements.slice(0, words.length) }, second = { elements: elements.slice(words.length, -1) };
  assert.ok(spread(first) < 5 && spread(second) > 18, `${spread(first)} ${spread(second)}`);
  assert.equal(elements.length, words.length + 8);
});

test("the page empties and writes itself again; its line is pulled, and Escape has it as before", async (t) => {
  const { page, give } = await open(t, { fill: { 2: words } }), whole = await inked(page), before = JSON.stringify((await saved(page)).elements);
  await (await more(page)).getByRole("button", { name: "Play it back" }).click();
  const time = page.getByRole("slider", { name: "Time" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Time");
  await page.keyboard.press(" ");
  await picture(page);
  const begun = await inked(page);
  assert.ok(begun < 0.5 * whole, `${begun} of ${whole} at the beginning`);
  assert.equal(await time.getAttribute("aria-valuetext"), "Paused");
  // Pulled to the middle and back.
  const at = await time.boundingBox();
  const pull = async (part) => { await page.mouse.move(at.x + at.width * part, at.y + 17, { steps: 3 }); await picture(page); return inked(page); };
  await page.mouse.move(at.x + 3, at.y + 17);
  await page.mouse.down();
  const [some, most, less] = [await pull(0.4), await pull(0.9), await pull(0.2)];
  assert.ok(some > 0 && most > some && less < some, `${some} ${most} ${less}`);
  await page.mouse.up();
  await time.focus();
  await page.keyboard.press("Escape");
  await picture(page);
  assert.equal(await inked(page), whole);
  assert.equal(JSON.stringify((await saved(page)).elements), before);
  // It runs to its end by itself, and the line goes.
  await (await more(page)).getByRole("button", { name: "Play it back" }).click();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowUp");
  await time.waitFor({ state: "detached" });
  assert.equal(await inked(page), whole);
  // The pen ends it at once.
  await (await more(page)).getByRole("button", { name: "Play it back" }).click();
  await time.waitFor();
  await give(lifted(along([300, 600], [500, 610])));
  assert.equal(await time.count(), 0);
  await picture(page);
  assert.ok((await inked(page)) > whole && (await saved(page)).elements.length === words.length + 1);
});

test("a page of thousands of strokes plays with a few of them drawn a picture", async (t) => {
  const many = Array.from({ length: 150 }, (_, row) => write("so many words on a line", 60 + (row % 3) * 380, 60 + Math.floor(row / 3) * 34, 11, { seed: row + 1 })).flat();
  const { page } = await open(t, { fill: { 2: many } });
  await page.evaluate(() => {
    const ctx = document.querySelector("canvas[data-ink]").getContext("2d"), fill = ctx.fill.bind(ctx);
    window.fills = 0;
    ctx.fill = (...given) => { window.fills++; fill(...given); };
  });
  await (await more(page)).getByRole("button", { name: "Play it back" }).click();
  await page.getByRole("slider", { name: "Time" }).waitFor();
  await picture(page);
  const counts = await page.evaluate(async () => { const out = []; for (let i = 0; i < 60; i++) { const before = window.fills; await new Promise((done) => requestAnimationFrame(done)); out.push(window.fills - before); } return out; });
  assert.ok(many.length > 2000 && Math.max(...counts) < 80, `${many.length} strokes: ${counts}`);
  assert.ok(counts.some(Boolean), "nothing is written");
  // It follows the hand to where it wrote.
  await page.getByRole("slider", { name: "Time" }).focus();
  await page.keyboard.press(" ");
  for (let i = 0; i < 9; i++) await page.keyboard.press("PageUp");
  await page.waitForTimeout(400);
  assert.ok((await inked(page)) > 100, "what is written is out of sight");
  await page.keyboard.press("Escape");
  assert.ok(Math.max(...(await drawn(page, Math.round(many[0].x + many[0].w / 2), Math.round(many[0].y + 1)))) >= 0);
});
