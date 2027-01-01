import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const LEFT = ".walking-word, .page-goes";
/** Notes every word that walks and every page that goes, as they come. */
const watch = (page) => page.evaluate(() => {
  window.walked = [];
  window.went = 0;
  new MutationObserver((records) => {
    for (const { addedNodes } of records) for (const node of addedNodes) {
      if (node.classList?.contains("walking-word")) window.walked.push([...node.children].map((one) => one.dataset.word).join(" > "));
      if (node.classList?.contains("page-goes")) window.went += 1;
    }
  }).observe(document.querySelector(".shell"), { childList: true });
  // Where the word was last, and where the page's name is.
  const left = (element) => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().left; };
  (function look() {
    const word = document.querySelector(".walking-word > span:last-child"), name = document.querySelector("main:not(.page-goes) .page-head [data-calls-sidebar]");
    if (word && name) window.ended = [word.getBoundingClientRect().left, left(name)];
    requestAnimationFrame(look);
  })();
});
const nothingLeft = (page) => page.waitForFunction((left) => !document.querySelector(left), LEFT, { timeout: 5000 });
const name = (page) => page.locator("main:not(.page-goes) .page-head [data-calls-sidebar]");
const shows = (locator) => locator.evaluate((one) => getComputedStyle(one).opacity);
const place = (page, label) => page.locator(".side .place", { hasText: label }).first();
const bar = async (page) => {
  await page.mouse.move(600, 300);
  await page.mouse.move(8, 300, { steps: 5 });
  await page.locator(".side.out").waitFor();
};

test("the word pressed in the sidebar becomes the page's name, the page takes keys at once, and nothing of it stays", async () => {
  const { page, problems, context } = await app.open("notes");
  await name(page).waitFor();
  await watch(page);
  await bar(page);
  await place(page, "Goals").click();
  // While the word is on its way: one page to find, and it is the new one.
  assert.equal(await page.evaluate(() => document.activeElement?.closest("main:not(.page-goes)")?.id), "main-content", "the new page did not take the keys");
  await nothingLeft(page);
  assert.equal((await page.evaluate(() => window.walked)).at(-1), "Goals > Goals");
  const [word, title] = await page.evaluate(() => window.ended);
  assert.ok(Math.abs(word - title) < 3, `the word ended at ${word}, the name stands at ${title}`);
  assert.equal(await shows(name(page)), "1", "the page's name stayed hidden");
  // Another page pressed on the way: one word, and it ends as the last one's name.
  await bar(page);
  await place(page, "Notes").click();
  await page.evaluate(() => { location.hash = "#goals"; });
  await name(page).filter({ hasText: "Goals" }).waitFor();
  await nothingLeft(page);
  assert.equal(await shows(name(page)), "1");
  // A page reached another way only fades.
  const before = await page.evaluate(() => [window.walked.length, window.went]);
  await page.evaluate(() => { location.hash = "#notes"; });
  await name(page).filter({ hasText: "Notes" }).waitFor();
  await nothingLeft(page);
  assert.deepEqual(await page.evaluate(() => [window.walked.length, window.went]), [before[0], before[1] + 1]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("the page's name goes into its row when it calls the sidebar, and comes back when that goes", async () => {
  const { page, problems, context } = await app.open("goals");
  await name(page).waitFor();
  await watch(page);
  await name(page).click();
  await page.locator(".side.out").waitFor();
  await nothingLeft(page);
  assert.equal(await shows(name(page)), "0", "the name stood in the page and in the sidebar");
  assert.equal(await shows(page.locator('.side [aria-current="page"] .label')), "1");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.walked.length === 2);
  await nothingLeft(page);
  assert.equal(await shows(name(page)), "1", "the name did not come back");
  assert.deepEqual(problems, []);
  await context.close();
});

test("with less motion a page changes at once", async () => {
  const { page, problems, context } = await app.open("notes", { reducedMotion: "reduce" });
  await name(page).waitFor();
  await watch(page);
  await bar(page);
  await place(page, "Goals").click();
  await name(page).filter({ hasText: "Goals" }).waitFor();
  assert.deepEqual(await page.evaluate(() => [window.walked.length, window.went]), [0, 0]);
  await name(page).click();
  await page.locator(".side.out").waitFor();
  assert.equal(await shows(name(page)), "1");
  assert.deepEqual(problems, []);
  await context.close();
});
