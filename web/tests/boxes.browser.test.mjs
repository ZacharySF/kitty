// A box around a formula, from the pen to the class's sheet and to paper, in a real browser against the notes harness
// (made-up handwriting). PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --experimental-strip-types --test tests/boxes.browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { along, canvas, drawn, gone, lifted, open, picture, saved, setUp, stage, tool } from "./notesPen.js";
import { box, write } from "./handwriting.js";

setUp();
const sheet = (page) => page.getByRole("region", { name: "Formula sheet" });
const edge = (page) => page.locator("button.edge");
/** To the short line at the right edge, as a hand goes there: it still moves while the sheet slides out under it. */
const pointAt = async (page) => { const { x, y, width, height } = await edge(page).boundingBox(); await page.mouse.move(x - 40, y); await page.mouse.move(x + width / 2, y + height / 2, { steps: 3 }); for (let i = 1; i <= 8; i++) { await page.mouse.move(x + width / 2, y + height / 2 + 2 * i); await page.waitForTimeout(30); } await sheet(page).waitFor(); await page.waitForTimeout(350); };
const kinds = (doc) => doc.elements.map((e) => e.kind);
/** The samples of a box drawn by hand around (l, t, r, b). */
const boxing = (l, t, r, b) => {
  const corners = [[l + 2, t + 3], [r - 2, t - 2], [r + 3, b + 2], [l - 2, b + 3], [l, t - 1]], out = [];
  corners.slice(1).forEach((to, i) => { const from = corners[i]; for (let k = i ? 1 : 0; k <= 20; k++) out.push([out.length * 8, from[0] + ((to[0] - from[0]) * k) / 20, from[1] + ((to[1] - from[1]) * k) / 20, 0.5, 0, 0, 1]); });
  return lifted(out);
};
const formula = write("F=ma", 300, 300, 40);

test("a box around a formula puts it on the class's sheet, and one Undo takes only that back", async (t) => {
  const { page, give } = await open(t, { fill: { 2: formula }, file: { 2: 7 } });
  assert.equal(await edge(page).count(), 0, "a page without a box shows something of the sheet");
  await give(boxing(280, 210, 600, 320));
  await sheet(page).waitFor();
  assert.equal(await sheet(page).getByRole("heading").textContent(), "PHYS 206");
  const one = sheet(page).getByRole("button", { name: "Formula 1 on Raft notes" });
  await page.waitForFunction(() => !document.querySelector(".flight"));
  assert.ok(Math.abs((await stage(page, one)).x - (await stage(page, sheet(page))).x - 17) < 4);
  let doc = await saved(page);
  assert.deepEqual(kinds(doc), [...formula.map(() => "pen"), "box"]);
  const made = doc.elements.at(-1);
  for (const [is, was] of [[made.x, 280], [made.y, 210], [made.x + made.w, 600], [made.y + made.h, 320]]) assert.ok(Math.abs(is - was) < 5, `${is} for ${was}`);
  // Its line is on the page, where the hand drew it.
  assert.ok(Math.max(...(await drawn(page, 440, Math.round(made.y)))) > 90);
  await canvas(page).focus();
  await page.keyboard.press("Control+z");
  doc = await saved(page);
  assert.deepEqual(kinds(doc), [...formula.map(() => "pen"), "pen"], "the rectangle went, too");
  assert.equal(await sheet(page).count(), 0);
  await page.keyboard.press("Control+y");
  assert.equal(kinds(await saved(page)).at(-1), "box");
});

test("with reduced motion the formula is on the sheet at once, and nothing flies", async (t) => {
  const { page, give } = await open(t, { fill: { 2: formula }, still: true });
  await give(boxing(280, 210, 600, 320));
  assert.equal(await page.locator(".flight").count(), 0);
  assert.equal(await sheet(page).locator("canvas").count(), 1);
  assert.equal(await sheet(page).evaluate((node) => node.getAnimations().length), 0);
});

test("a rectangle around something else stays a rectangle", async (t) => {
  const { page, give } = await open(t, { fill: { 2: write("m", 400, 300, 30) } });
  await give(boxing(340, 220, 520, 340));
  await picture(page);
  assert.deepEqual(kinds(await saved(page)), ["pen", "pen"]);
  assert.equal(await edge(page).count(), 0);
});

test("what changes on the page changes on the sheet: written into, moved, erased", async (t) => {
  const { page, give } = await open(t, { fill: { 2: [...formula, { id: "box", kind: "box", layer: "default", x: 280, y: 210, w: 330, h: 110, color: "#beafea", fill: "none", width: 2.2, at: 5 }] } });
  await pointAt(page);
  const wide = async () => (await sheet(page).locator("canvas").boundingBox()).width;
  const before = await wide();
  await give(lifted(along([560, 240], [600, 300])));
  await sheet(page).waitFor({ state: "hidden" });
  await canvas(page).focus();
  await page.keyboard.press("f");
  await sheet(page).waitFor();
  assert.ok((await wide()) > before - 1 && (await sheet(page).locator("canvas").count()) === 1);
  // Its line picks it up, and what it holds comes along.
  await gone(page);
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  const at = await canvas(page).boundingBox();
  await page.mouse.move(at.x + 450, at.y + 210);
  await page.mouse.down();
  await page.mouse.move(at.x + 480, at.y + 260, { steps: 4 });
  await page.mouse.up();
  const doc = await saved(page);
  assert.deepEqual([doc.elements[0].x - formula[0].x, doc.elements[0].y - formula[0].y], [30, 50]);
  // The eraser on its line takes the box and leaves the formula.
  await page.keyboard.press("e");
  await page.mouse.move(at.x + 480, at.y + 240);
  await page.mouse.down();
  await page.mouse.move(at.x + 480, at.y + 270, { steps: 6 });
  await page.mouse.up();
  assert.ok(!kinds(await saved(page)).includes("box"));
  assert.equal(await edge(page).count(), 0);
});

test("the sheet holds the class's other pages, goes to them, and takes a box off with an Undo, by mouse and by keys", async (t) => {
  const boxOf = (id, at) => ({ id, kind: "box", layer: "default", x: 280, y: 210, w: 330, h: 110, color: "#beafea", fill: "none", width: 2.2, at });
  const { page } = await open(t, { fill: { 2: [...write("x=2", 300, 300, 40), boxOf("late", 9)], 3: [...formula, boxOf("early", 3)] }, file: { 2: 7, 3: 7 } });
  await canvas(page).focus();
  await page.keyboard.press("f");
  const all = sheet(page).locator(".formula");
  await page.waitForFunction(() => document.querySelectorAll(".sheet .formula").length === 2);
  assert.deepEqual(await all.evaluateAll((nodes) => nodes.map((node) => node.title)), ["Designing data-intensive applications", "Raft notes"]);
  assert.ok(await all.first().evaluate((node) => node === document.activeElement));
  await page.keyboard.press("Delete");
  await sheet(page).getByText("Taken off").waitFor();
  assert.ok(!(await page.evaluate(() => window.notesHarness.saved(3).document.elements)).some((e) => e.kind === "box"));
  await sheet(page).getByRole("button", { name: "Undo" }).click();
  await page.waitForFunction(() => window.notesHarness.saved(3).document.elements.some((e) => e.kind === "box") && document.querySelectorAll(".sheet .formula").length === 2);
  await all.first().click();
  await page.waitForFunction(() => window.notesHarness.shown?.id === 3);
  await canvas(page).waitFor();
  await picture(page);
  // In the middle of the screen, with its page's own box.
  const size = await canvas(page).boundingBox(), box = [Math.round(size.width / 2), Math.round(size.height / 2 - 55)];
  assert.ok(Math.max(...(await drawn(page, ...box))) > 90, `no box at ${box}`);
});

test("it is saved as one letter page, dark ink on white, and printed alone", async (t) => {
  const { page } = await open(t, { fill: { 2: [...formula, { id: "box", kind: "box", layer: "default", x: 280, y: 210, w: 330, h: 110, color: "#beafea", fill: "none", width: 2.2, at: 5 }] } });
  await pointAt(page);
  await sheet(page).getByRole("button", { name: "Formula sheet actions" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save as PDF" }).click()]);
  assert.equal(download.suggestedFilename(), "Formulas.pdf");
  const sent = await page.evaluate(() => window.notesHarness.calls.find((call) => call.path.endsWith("/notes/slides/export")).body);
  assert.deepEqual([sent.paper, sent.pages.length, sent.pages[0].w, sent.pages[0].h, sent.pages[0].slides], ["#ffffff", 1, 816, 1056, []]);
  const fills = [...sent.pages[0].ink.matchAll(/<path[^>]* fill="(#[0-9a-f]{6})"/g)].map((found) => found[1]);
  assert.equal(fills.length, formula.length);
  assert.ok(fills.every((fill) => parseInt(fill.slice(1, 3), 16) < 90), `${fills}`);
  await page.evaluate(() => { window.print = () => { window.printed = getComputedStyle(document.querySelector(".kitty-print")).display; }; });
  await pointAt(page);
  await sheet(page).getByRole("button", { name: "Formula sheet actions" }).click();
  await page.getByRole("menuitem", { name: "Print…" }).click();
  await page.waitForFunction(() => window.printed === "none");
  await page.emulateMedia({ media: "print" });
  assert.deepEqual(await page.evaluate(() => [...document.body.children].filter((node) => getComputedStyle(node).display !== "none").map((node) => node.className)), ["kitty-print"]);
});
