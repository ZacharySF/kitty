// Rika shows instead of saying, in the real app on the demo: the place comes up dark but for what answers, without a model.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";
import { ask, homeLine, lit, rocketPage, term, termSoon } from "./shownHands.mjs";

const VIEW = { width: 1536, height: 830 }, soon = termSoon();
let app, rocket;
before(async () => {
  app = await startApp();
  await term(app.kitty, soon);
  rocket = await rocketPage(app.kitty);
});
after(() => app?.stop());
async function open(t, hash = "today", options = {}) {
  const { page, problems, context } = await app.open(hash, { viewport: VIEW, timezoneId: "America/Chicago", ...options });
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  return page;
}
/** An element's box in whole pixels, without what it shares with its neighbour. */
const round = ({ x, y, width, height }) => [Math.round(x), Math.round(y), Math.floor(x + width) - Math.round(x), Math.floor(y + height) - Math.round(y)];
/** What lights up, as boxes of the window. */
const holes = (page) => page.locator(".not-yet").evaluateAll((all) => all.map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height].map(Math.round); }));
const gone = (page) => page.locator(".veil").waitFor({ state: "detached" });
const view = (page) => page.evaluate(() => location.hash);

describe("she shows him", () => {
  test("a class: its three hours of the week stay lit, one after the other; a key lights the page and does nothing else", async (t) => {
    const page = await open(t);
    await ask(page, "when do i have physics");
    await page.locator("[data-shown]").waitFor({ state: "attached" });
    assert.deepEqual(await page.locator(".not-yet").evaluateAll((all) => all.map((one) => getComputedStyle(one).animationDelay)), ["0.3s", "0.55s", "0.8s"]);
    await lit(page);
    const hours = await page.getByRole("region", { name: "Week calendar" }).getByRole("group", { name: "PHYS 206", exact: true }).all();
    assert.equal(hours.length, 3);
    assert.deepEqual(await holes(page), await Promise.all(hours.map(async (one) => round(await one.boundingBox()))));
    assert.equal(await page.getByText("when do i have physics").count(), 1);
    assert.equal(await page.locator(".veil").evaluate((one) => getComputedStyle(one).opacity), "0.84");
    assert.equal(await page.locator(".toast").count(), 0, "she said something as well");
    await page.keyboard.press("t");
    await gone(page);
    // The page's own line takes letters: this one it never saw.
    assert.equal(await page.getByRole("textbox", { name: "Write what you want" }).inputValue().catch(() => ""), "");
    assert.equal(await page.getByRole("region", { name: "Week calendar" }).count(), 1);
    await page.goBack();
    await homeLine(page).waitFor();
  });

  test("exams: the days of the month, and a press only lights it", async (t) => {
    const page = await open(t), name = new Date(`${soon.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
    await ask(page, `when are my exams in ${name.toLowerCase()}`);
    await lit(page);
    const days = [11, 12, 15, 18].map((day) => page.locator(`[data-date="${soon.month}-${day}"]`));
    assert.deepEqual(await holes(page), await Promise.all(days.map(async (one) => round(await one.boundingBox()))));
    assert.deepEqual(await page.locator("b.day").allTextContents(), ["11MATH 152 exam", "12PHIL 330 quiz", "15PHYS 206 exam", "18CSCE 222 exam"]);
    await days[0].click({ force: true });
    await gone(page);
    assert.equal(await page.getByRole("region", { name: "Month calendar" }).count(), 1, "the press opened the day");
  });

  test("a line on a page; Escape leads back to Home as it was before he asked", async (t) => {
    const page = await open(t);
    await ask(page, "find the page with the rocket equation");
    await lit(page);
    assert.equal(await view(page), `#notes/${rocket.id}`);
    // One thing alone never goes dark: there is a hole in the veil where it stands.
    const { x, y, width, height } = await page.locator(`[data-block-id="${rocket.line}"] [contenteditable]`).boundingBox();
    const inside = (x, y) => page.locator(".around").evaluate((one, [x, y]) => {
      const path = new Path2D(one.style.clipPath.match(/"(.*)"/)[1]);
      return document.createElement("canvas").getContext("2d").isPointInPath(path, x, y, "evenodd");
    }, [x, y]);
    assert.deepEqual([await inside(x + 60, y + height / 2), await inside(x + 60, y - 12), await inside(x + 60, y + height + 12), await inside(x + width - 4, y + height / 2)], [false, true, true, true]);
    await page.keyboard.press("Escape");
    await gone(page);
    await homeLine(page).waitFor();
    assert.equal(await view(page), "#today");
    assert.equal((await homeLine(page).inputValue().catch(async () => homeLine(page).textContent()))?.trim(), "");
    // He can go on asking there.
    await ask(page, "when is phil");
    await lit(page);
  });

  test("a job stands first among all of them, and what he applied to is on Track", async (t) => {
    const page = await open(t);
    await ask(page, "find the seagrass job");
    await lit(page);
    assert.equal(await view(page), "#jobs");
    const row = page.locator("[data-job-id]").first();
    assert.match(await row.textContent(), /Seagrass/);
    await page.keyboard.press("Escape");
    await gone(page);
    await ask(page, "where is my blue harbor application");
    await lit(page);
    assert.equal(await view(page), "#pipeline");
    // The river: its dot with its name over it, and its course up to there.
    assert.match((await page.locator(".says").allTextContents()).join(), /^Blue Harbor Trading/);
    const inside = (x, y) => page.locator(".around").first().evaluate((one, [x, y]) => document.createElement("canvas").getContext("2d").isPointInPath(new Path2D(one.style.clipPath.match(/"(.*)"/)[1]), x, y, "evenodd"), [x, y]);
    const dot = await page.getByRole("button", { name: /^Blue Harbor/ }).boundingBox(), name = await page.locator(".says").boundingBox();
    assert.deepEqual([await inside(dot.x + 12, dot.y + 12), await inside(name.x + 20, name.y + 10), await inside(dot.x + 200, dot.y + 12)], [false, false, true]);
  });

  test("asked beside another page, she comes back with it", async (t) => {
    const page = await open(t, `notes/${rocket.id}`);
    await page.locator(`[data-block-id="${rocket.line}"]`).waitFor();
    await page.keyboard.press("Control+r");
    const field = page.locator(".dock textarea");
    await field.fill("when do i have physics");
    await field.press("Enter");
    await lit(page);
    assert.match(await view(page), /^#calendar/);
    await page.keyboard.press("Escape");
    await gone(page);
    assert.equal(await view(page), `#notes/${rocket.id}`);
    await field.waitFor();
  });

  test("with less motion all of it is there at once", async (t) => {
    const page = await open(t, "today", { reducedMotion: "reduce" });
    await ask(page, "when do i have physics");
    await page.locator("[data-shown]").waitFor({ state: "attached" });
    assert.deepEqual(await page.locator(".veil").evaluate((one) => [getComputedStyle(one).opacity, one.getAnimations({ subtree: true }).length]), ["0.84", 0]);
    await page.keyboard.press("t");
    assert.equal(await page.locator(".veil").count(), 0);
  });

  test("what is in doubt she answers in words, on Home", async (t) => {
    const page = await open(t);
    await ask(page, "when am i free on friday");
    await page.waitForTimeout(1500);
    assert.equal(await page.locator(".veil").count(), 0);
    assert.equal(await view(page), "#today");
  });
});
