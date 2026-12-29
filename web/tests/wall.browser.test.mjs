// The page he draws on, large on his other screen: two windows of rika! against one server, as the desktop app opens them.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";

let app, book;
before(async () => {
  app = await startApp();
  book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic" })).id;
});
after(() => app?.stop());

const LAPTOP = { width: 1536, height: 960 }, BIG = { width: 1920, height: 1080 };
/** What desktop/src/wall.rs tells the page. */
const tell = (page, there, on) => page.evaluate((detail) => { window.__KITTY_WALL__ = detail; dispatchEvent(new CustomEvent("kitty:wall", { detail })); }, { there, on });
const picture = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
/** How bright the wall is around a place on it, both of its canvases together. */
const bright = (wall, x, y) => wall.evaluate(([x, y]) => [...document.querySelectorAll("main canvas")].map((node) => {
  const top = node.getBoundingClientRect().top, { data } = node.getContext("2d").getImageData(x - 3, Math.round(y - top) - 3, 7, 7);
  return Math.max(...data.filter((_, i) => i % 4 === 0));
}).reduce((a, b) => Math.max(a, b)), [x, y]);
async function lit(wall, x, y, yes, what) {
  for (let i = 0; i < 100; i++) { if ((await bright(wall, x, y)) > 120 === yes) return; await wall.waitForTimeout(30); }
  assert.fail(what);
}
async function openDrawing(t, titles) {
  const asked = [], ids = [];
  for (const title of titles) ids.push((await app.kitty.request("/notes/pages", { notebook_id: book, title })).id);
  const { page, problems, context } = await app.open(`notes/${ids[0]}`, { viewport: LAPTOP, setup: (context) => context.route("**/api/desktop/command", (route) => { asked.push(route.request().postDataJSON().command); return route.fulfill({ json: { ok: true } }); }) });
  t.after(async () => { assert.deepEqual(problems, []); await context.close(); });
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas(page).waitFor();
  await page.keyboard.press("Control+f");
  await page.waitForFunction(() => document.querySelector("canvas[data-ink]").getBoundingClientRect().width === innerWidth);
  const wall = await context.newPage();
  await wall.setViewportSize(BIG);
  wall.on("pageerror", (error) => problems.push(error.message));
  await tell(page, true, true);
  await wall.goto(new URL("#wall", app.base).href);
  await wall.locator("main canvas").first().waitFor();
  return { page, wall, asked, ids };
}
const menu = async (page) => { await page.getByRole("button", { name: "More canvas tools" }).click(); return page.getByRole("dialog", { name: "Canvas options" }); };

test("the stroke under the pen is on the wall before it lifts, five fourths as large, and stays there dry", async (t) => {
  const { page, wall } = await openDrawing(t, ["Wall one"]);
  assert.equal(await wall.evaluate(() => document.body.innerText.trim()), "", "something is written there");
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 12 });
  await lit(wall, 600 * 1.25, 300 * 1.25, true, "the line under the pen is not there");
  assert.equal(await bright(wall, 600 * 1.25, 420 * 1.25) > 60, false);
  await page.mouse.move(700, 400, { steps: 6 });
  await lit(wall, 700 * 1.25, 380 * 1.25, true, "it does not go on");
  await page.mouse.up();
  await picture(page);
  await picture(wall);
  await lit(wall, 600 * 1.25, 300 * 1.25, true, "dry it is gone");
  assert.equal(await wall.evaluate(() => { const over = document.querySelectorAll("main canvas")[1]; return over.getContext("2d").getImageData(0, 0, over.width, over.height).data.some(Boolean); }), false, "it lies there twice");
  await page.keyboard.press("Control+z");
  await lit(wall, 600 * 1.25, 300 * 1.25, false, "what was undone is still there");
});

test("it follows the pen down the page and moves with it", async (t) => {
  const { page, wall } = await openDrawing(t, ["Wall two"]);
  const top = () => wall.evaluate(() => document.querySelector("main canvas").getBoundingClientRect().top);
  const settled = async (at, what) => { for (let i = 0; i < 100; i++) { if (Math.abs((await top()) - at) < 1) return; await wall.waitForTimeout(30); } assert.equal(await top(), at, what); };
  const draw = async (y) => { await page.mouse.move(400, y); await page.mouse.down(); await page.mouse.move(700, y, { steps: 6 }); await page.mouse.up(); };
  await draw(100);
  await settled(0, "at the head of the page it shows the head");
  // 960 of his px are 1200 there, and the screen has 1080.
  await draw(900);
  await settled(-120, "it did not come down with the pen");
  await lit(wall, 600 * 1.25, 900 * 1.25 - 120, true, "the line at the foot is not in sight");
  await page.mouse.move(700, 480);
  await settled(-60, "it did not follow the pen in the air");
  await page.mouse.wheel(0, 200);
  await lit(wall, 600 * 1.25, 700 * 1.25 - 60, true, "the page moved here and not there");
});

test("another page takes it along, a typed one ends it", async (t) => {
  const { page, wall, asked, ids: [, second] } = await openDrawing(t, ["Wall three", "Wall four"]);
  await page.mouse.move(400, 300); await page.mouse.down(); await page.mouse.move(700, 300, { steps: 6 }); await page.mouse.up();
  await lit(wall, 600 * 1.25, 375, true, "nothing is there");
  await page.evaluate((id) => { location.hash = `#notes/${id}`; }, second);
  await lit(wall, 600 * 1.25, 375, false, "the page before is still there");
  await page.keyboard.press("Control+f");
  await page.waitForFunction(() => document.querySelector("canvas[data-ink]").getBoundingClientRect().width === innerWidth);
  // Going to full screen ends a stroke that is under way.
  await page.waitForTimeout(300);
  await page.mouse.move(400, 400); await page.mouse.down(); await page.mouse.move(700, 400, { steps: 6 });
  await lit(wall, 600 * 1.25, 500, true, "the wall did not go along");
  await page.mouse.up();
  assert.deepEqual(asked.filter((command) => command.startsWith("wall")), []);
  await page.keyboard.press("Control+f");
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Text", exact: true }).click();
  await page.waitForTimeout(200);
  assert.deepEqual(asked.filter((command) => command.startsWith("wall")), ["wall-off"]);
});

test("the ⋯ menu has it only while there is another screen, and turns it on and off; so does Escape there", async (t) => {
  const { page, wall, asked } = await openDrawing(t, ["Wall five"]), walls = () => asked.filter((command) => command.startsWith("wall"));
  await tell(page, false, false);
  let options = await menu(page);
  assert.equal(await options.getByRole("button", { name: "Show on the other screen" }).count(), 0);
  await tell(page, true, false);
  await options.getByRole("button", { name: "Show on the other screen", pressed: false }).click();
  const before = walls().length;
  assert.equal(walls().at(-1), "wall-on");
  await tell(page, true, true);
  options = await menu(page);
  await options.getByRole("button", { name: "Show on the other screen", pressed: true }).click();
  await page.waitForTimeout(100);
  assert.deepEqual(walls().slice(before), ["wall-off"]);
  await wall.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.deepEqual(walls().slice(before), ["wall-off", "wall-off"]);
});
