// Motion: Lively (the Animations module, ui.animations.on): a page rises into place once, the marker of where you are
// slides to the new place, and nothing moves when Motion is off.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, goTo, reachBar, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

async function open(appearance = {}) {
  const opened = await app.open("goals", { viewport: DESKTOP, build: { ui: { animations: { on: true }, appearance } } });
  await opened.page.waitForFunction(() => document.documentElement.dataset.anim === "on");
  // Goals itself, not what stands in its place while it loads: it rises too.
  await opened.page.locator(".page-body > .goals").waitFor();
  await opened.page.evaluate(() => Promise.all(document.querySelector(".page-body > .goals").getAnimations().map((animation) => animation.finished)));
  // Everything that starts moving from here on, by what it is and what moves.
  await opened.page.evaluate(() => {
    window.__moved = [];
    document.addEventListener("animationstart", (event) => window.__moved.push([event.animationName, event.target.matches(".page-body > *"), `${event.target.className} ${event.target.getAttribute("aria-label")}`]), true);
  });
  return opened;
}
const place = (page, name) => page.getByRole("navigation", { name: "Places" }).getByRole("link", { name, exact: true });
/** What still moves in the page or the sidebar, endless loops aside. */
const moving = (page) => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running" &&
  animation.effect?.getComputedTiming().endTime !== Infinity && animation.effect.target?.closest?.("main, .side")).length);

test("a page rises into place once, and then nothing on it moves", async () => {
  const { page, problems, context } = await open();
  await goTo(page, "Flashcards");
  await page.getByRole("heading", { level: 1, name: "Flashcards" }).waitFor();
  await page.waitForFunction(() => window.__moved.some(([name, isPage]) => isPage && name === "anim-rise"));
  await page.waitForTimeout(900);
  const rises = (await page.evaluate(() => window.__moved)).filter(([name, isPage]) => isPage && name === "anim-rise");
  assert.equal(rises.length, 1, `the page arrived ${rises.length} times: ${rises.map(([, , what]) => what).join(", ")}`);
  assert.equal(await moving(page), 0, "something is still moving after the page arrived");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the marker of where you are slides to the new place, then is that place's own again", async () => {
  const { page, problems, context } = await open();
  await reachBar(page);
  const target = await place(page, "Math").evaluate((node) => node.getBoundingClientRect().top);
  await page.evaluate(() => {
    window.__slides = [];
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes])) if (node.classList?.contains("anim-pill")) window.__slides.push(node.getBoundingClientRect().top);
    }).observe(document.querySelector(".side"), { childList: true, subtree: true });
  });
  await place(page, "Math").click();
  await page.waitForFunction(() => window.__slides.length > 0);
  assert.ok(await page.evaluate(() => window.__slides[0]) < target - 100, "the marker did not start from the place before");
  await page.waitForFunction(() => !document.querySelector(".anim-pill, .anim-bare, .anim-rail"));
  assert.notEqual(await place(page, "Math").evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)", "the new place has no fill of its own");
  assert.deepEqual(problems, []);
  await context.close();
});

test("with Motion off nothing moves, and pages open all the same", async () => {
  const { page, problems, context } = await open({ motion: "reduced" });
  await goTo(page, "Flashcards");
  await page.getByRole("heading", { level: 1, name: "Flashcards" }).waitFor();
  await page.waitForTimeout(300);
  assert.equal(await moving(page), 0);
  assert.equal(await page.locator(".anim-pill").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});
