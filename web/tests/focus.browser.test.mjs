// Home while the study timer runs: begun from its line, paused, ended and taken back, and how its end is told.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, startApp } from "./app.mjs";
import { fakeTimer } from "./fakeTimer.mjs";
import { dotsAt } from "../src/lib/home/focusFace.ts";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const DOTS = 11854;
const line = (page) => page.getByRole("textbox", { name: "Find, write down, plan or ask" });
const word = (page) => page.locator(".drawn button");
const black = (page) => page.locator(".focus:not(.leaves)");
const modes = (page) => page.getByRole("navigation", { name: "Modes" });
const study = () => app.kitty.request("/study/timer");
const post = (action, timer) => app.kitty.request("/study/timer", { action, revision: timer.revision, request_id: crypto.randomUUID() });
const toast = (page) => page.getByRole("list", { name: "Study timer" });
async function becomes(read, want, what) {
  for (let tries = 0; tries < 100; tries += 1) {
    if ((await read()) === want) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(await read(), want, what);
}
/** As if time had gone by until `left`, and the page had asked. */
async function jump(fake, page, left) {
  fake.jump(left);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
}
/** How many of her dots are lit. */
const lit = (page) => page.evaluate(() => {
  const canvas = document.querySelector(".focus canvas"), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 3] === 255) count += 1;
  return Math.round(count / Math.floor(canvas.width / 340) ** 2);
});
const light = (page) => page.evaluate(() => Number(getComputedStyle(document.querySelector(".focus > i")).opacity));
const open = (timer, options = {}) => app.open(options.hash ?? "today", { viewport: DESKTOP, ...options, setup: timer?.setup });

beforeEach(async () => {
  const { timer, settings } = await study();
  if (timer.status !== "idle") await post("stop", timer);
  if (settings.focus_seconds !== 1500) await app.kitty.request("/study/settings", { ...(await study()).settings, focus_seconds: 1500 });
});

test("a focus begins from the line with its length and its class, Home gives way, and Ctrl Z takes all of it back", async () => {
  const { item } = await app.kitty.request("/study/subjects", { action: "save", name: "MATH 152", color: "#4c9be8" });
  const { page, problems, context } = await open();
  await line(page).fill("focus");
  await page.waitForFunction(() => document.querySelector(".drawn button")?.textContent === "25 min");
  await line(page).fill("focus math 152 50");
  await page.waitForFunction(() => document.querySelector(".drawn button")?.textContent === "50 min");
  await page.keyboard.press("Enter");
  await black(page).waitFor();
  const { timer, settings } = await study();
  assert.deepEqual([timer.status, timer.phase, timer.duration_seconds, timer.subject_id, settings.focus_seconds], ["running", "focus", 3000, item.id, 3000]);
  await modes(page).waitFor({ state: "hidden" });
  assert.equal(await page.getByRole("button", { name: "Rika", exact: true }).count(), 0, "the small cat is still there");
  await page.keyboard.press("Control+z");
  await modes(page).waitFor();
  await page.locator(".focus").waitFor({ state: "detached" });
  assert.equal(await line(page).inputValue(), "focus math 152 50");
  await becomes(async () => (await study()).timer.status, "idle");
  await becomes(async () => (await study()).settings.focus_seconds, 1500);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a focus begins on a to-do from its row, which is not there meanwhile", async () => {
  const day = new Date().toLocaleDateString("en-CA"), title = "Learn the amines";
  await app.kitty.request("/calendar/tasks", { title, due: day, timezone: "UTC", priority: "normal", status: "todo", tags: [], project: "", description: "", calendar_id: "personal" });
  const { page, problems, context } = await open();
  const row = page.getByRole("list", { name: "Today" }).locator("li", { hasText: title });
  await row.hover();
  await row.getByText("focus", { exact: true }).click();
  await black(page).waitFor();
  const { timer } = await study();
  assert.deepEqual([timer.status, timer.notes, timer.duration_seconds], ["running", title, 1500]);
  await row.waitFor({ state: "hidden" });
  // Neither the arrows nor Enter reach it.
  for (const key of ["ArrowUp", "Enter", "ArrowDown"]) await page.keyboard.press(key);
  assert.equal((await study()).timer.status, "running");
  await page.keyboard.press("Control+z");
  await row.waitFor();
  await becomes(async () => (await study()).timer.status, "idle");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a tap of Space pauses and shows the minutes, another goes on; Escape ends it without a question, and for four seconds Ctrl Z goes on", async () => {
  const { page, problems, context } = await open();
  page.on("dialog", (dialog) => { problems.push(dialog.message()); void dialog.dismiss(); });
  const minutes = page.getByRole("timer"), status = async () => (await study()).timer.status;
  const shown = (on) => page.waitForFunction((on) => getComputedStyle(document.querySelector(".focus p")).opacity === on, on);
  await line(page).fill("25 min");
  await page.keyboard.press("Enter");
  await black(page).waitFor();
  const { phase_id } = (await study()).timer;
  await shown("0");
  await page.mouse.move(500, 300);
  await page.mouse.move(520, 310);
  await shown("1");
  await shown("0");
  await page.keyboard.press(" ");
  await becomes(status, "paused");
  await shown("1");
  assert.match(await minutes.innerText(), /^24:5\d$/);
  await page.keyboard.press(" ");
  await becomes(status, "running");
  await shown("0");
  // Ended: Home is there at once, and the timer stands still until it cannot be taken back.
  await page.keyboard.press("Escape");
  await page.locator(".focus").waitFor({ state: "detached", timeout: 2000 });
  await modes(page).waitFor();
  await becomes(status, "paused");
  await page.keyboard.press("Control+z");
  await black(page).waitFor();
  await becomes(status, "running");
  assert.equal((await study()).timer.phase_id, phase_id, "another focus began");
  await page.keyboard.press("Escape");
  await becomes(status, "paused");
  await page.waitForTimeout(4500);
  await becomes(status, "idle");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  assert.equal(await status(), "idle");
  assert.equal(await page.locator(".focus").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("coming to Home in the middle shows as much of her as is due; the same number comes every second, and nothing is drawn elsewhere", async () => {
  const fake = fakeTimer({ left: 840 });
  const { page, problems, context } = await open(fake, { hash: "goals" });
  await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
  await page.evaluate(() => { window.drawn = 0; const put = CanvasRenderingContext2D.prototype.putImageData; CanvasRenderingContext2D.prototype.putImageData = function (...all) { window.drawn += 1; return put.apply(this, all); }; location.hash = "#today"; });
  await page.waitForFunction(() => window.drawn > 0);
  const near = async () => { const left = fake.timer.remaining - (Date.now() - began) / 1000; return Math.abs((await lit(page)) - dotsAt(left, 1500, DOTS)); };
  const began = Date.now();
  await jump(fake, page, 700);
  await page.waitForTimeout(1200);
  assert.ok(await near() <= 17, `${await near()} dots too many or too few`);
  const before = await page.evaluate(() => window.drawn);
  await page.waitForTimeout(4000);
  const often = (await page.evaluate(() => window.drawn)) - before;
  assert.ok(often >= 3 && often <= 5, `drawn ${often} times in four seconds`);
  assert.ok(await near() <= 17);
  await page.evaluate(() => { location.hash = "#goals"; });
  await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
  const left = await page.evaluate(() => window.drawn);
  await page.waitForTimeout(2200);
  assert.equal(await page.evaluate(() => window.drawn), left);
  assert.deepEqual(problems, []);
  await context.close();
});

test("what is typed lands in the line over her, and she steps back until it is empty again", async () => {
  const { page, problems, context } = await open(fakeTimer({ left: 840 }));
  await black(page).waitFor();
  const stands = (want) => page.waitForFunction((want) => Number(getComputedStyle(document.querySelector(".focus canvas").parentElement).opacity) === want, want);
  const shown = () => page.locator(".stand > .line").evaluate((node) => Number(getComputedStyle(node).opacity));
  await stands(1);
  await becomes(shown, 0);
  await page.keyboard.type("gym");
  await stands(0.25);
  await becomes(shown, 1);
  assert.equal(await line(page).inputValue(), "gym");
  assert.equal(await word(page).innerText(), "Today");
  await page.keyboard.press("Escape");
  await stands(1);
  await black(page).waitFor();
  assert.equal(await line(page).inputValue(), "");
  assert.deepEqual(problems, []);
  await context.close();
});

test("at the end it is light on Home and no window says a word; a key brings the night back, and the next focus begins with no dots", async () => {
  const fake = fakeTimer({ left: 300 });
  const { page, problems, context } = await open(fake);
  const other = await context.newPage();
  await other.goto(new URL("#goals", app.base).href);
  await other.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
  await page.bringToFront();
  await black(page).waitFor();
  assert.equal(await light(page), 0);
  await jump(fake, page, 6);
  await page.waitForTimeout(2500);
  const dawn = await light(page);
  assert.ok(dawn > 0.85 && dawn < 1, `so light just before the end: ${dawn}`);
  await becomes(async () => fake.timer.phase, "short_break");
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".focus > i")).opacity === "1");
  await page.waitForTimeout(2500);
  for (const one of [page, other]) assert.equal(await toast(one).getByText("Focus saved").count(), 0);
  const told = () => page.evaluate(() => ["sound", "notification"].map((kind) => localStorage.getItem(`kitty-study-last-${kind}`)));
  assert.deepEqual(await told(), [null, null]);
  assert.equal(await light(page), 1, "it did not stay light");
  // This press is for the light alone.
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".focus > i")).opacity === "0");
  await black(page).waitFor();
  assert.equal(fake.timer.status, "running");
  assert.deepEqual(fake.asked, []);
  fake.jump(0);
  await becomes(async () => fake.timer.phase, "focus");
  // Her head sinks first, then the dots begin.
  await becomes(async () => (await lit(page)) < 100, true, "the dark did not take her");
  await toast(page).getByText("Break over").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("on another page the end is told as ever, and Home is dark for who comes to it in the break", async () => {
  const fake = fakeTimer({ left: 300 });
  const { page, problems, context } = await open(fake, { hash: "goals" });
  await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
  await jump(fake, page, 1);
  await toast(page).getByText("Focus saved. Take your break.").waitFor();
  assert.notEqual(await page.evaluate(() => localStorage.getItem("kitty-study-last-notification")), null);
  await page.evaluate(() => { window.most = 0; const look = () => { const i = document.querySelector(".focus > i"); if (i) window.most = Math.max(window.most, Number(getComputedStyle(i).opacity)); requestAnimationFrame(look); }; look(); location.hash = "#today"; });
  await black(page).waitFor();
  await becomes(async () => (await lit(page)) > 10_000, true, "she is not awake");
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.most), 0, "a flash");
  assert.deepEqual(problems, []);
  await context.close();
});

test("with less motion the dots and the light stay, and her head is up at once", async () => {
  const fake = fakeTimer({ left: 300 });
  const { page, problems, context } = await open(fake, { reducedMotion: "reduce" });
  await black(page).waitFor();
  await page.waitForFunction(() => { const canvas = document.querySelector(".focus canvas"); return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean); });
  await jump(fake, page, 1);
  await becomes(async () => fake.timer.phase, "short_break");
  await page.waitForTimeout(500);
  assert.equal(await light(page), 1);
  const before = await lit(page);
  assert.notEqual(before, DOTS, "she still lies there");
  await page.waitForTimeout(1500);
  assert.equal(await lit(page), before, "she moves");
  assert.deepEqual(problems, []);
  await context.close();
});
