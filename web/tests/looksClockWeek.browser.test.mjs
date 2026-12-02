// The Clock and This week looks on home's board in a real browser against the disposable
// synthetic backend (`kitty-web --demo`): the default looks (Classes on the dial, Day rings)
// show the time and the week's events, and every look of both widgets draws in a half and a
// full tile without leaving it. Calendar answers are synthetic and fixed here.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksClockWeek.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";
import { LOOKS as CLOCK } from "../src/lib/home/looks/clock/index.ts";
import { LOOKS as WEEK } from "../src/lib/home/looks/week/index.ts";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };
const HOME = {
  columns: [["week", "clock", "focus"], ["pipeline", "goals"]],
  hidden: ["agents", "session", "agenda", "note", "next", "cards"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: ["week:c3", "clock:c2"],
  heights: [],
};

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

/** A synthetic timed event `days` from today at `hour` (local), `minutes` long. */
function event(title, days, hour, minutes = 60, calendar = "study") {
  const start = new Date();
  start.setDate(start.getDate() + days);
  start.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return { id: title, title, start: start.toISOString(), end: new Date(start.getTime() + minutes * 60_000).toISOString(), all_day: false, calendar_id: calendar, location: "" };
}
// Today's two events start within the hours left today (and the dial's twelve), whenever this runs.
const hour = new Date().getHours() + new Date().getMinutes() / 60;
const EVENTS = [
  event("Chemistry lecture", 0, Math.min(hour + 0.5, 23.25), 30),
  event("Recitation", 0, Math.min(hour + 2, 23.5), 20, "club"),
  event("Seminar", 1, 9),
  event("Lab", 2, 9),
  event("Quiz", 2, 13),
];
const CALENDARS = [{ id: "study", color: "c1" }, { id: "club", color: "c4" }];

/** A returning user's home; `looks` (as `widget:look`) turns the Widget looks module on. */
async function open({ home = HOME, looks = [], viewport = DESKTOP, events = EVENTS, theme = "kitty" } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, { theme: { base: theme }, ui: { home: { ...home, looks }, looks: { on: looks.length > 0 } } });
  await context.route("**/api/calendar?*", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { events, calendars: CALENDARS } }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const answered = page.waitForResponse((response) => response.url().includes("/api/calendar?"));
  await page.goto(new URL("#today", base).href);
  // Classic Clock is named by its date; every other look by "Clock".
  for (const id of ["week", "clock"]) await page.locator(`[data-widget="${id}"] .home-widget`).waitFor();
  await answered;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return { page, problems, context };
}

const widget = (page, name) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name, exact: true });
/** What of `widget`'s tile lies outside it, by element, and whether the page scrolls sideways. */
const spills = (page, id) =>
  page.evaluate((id) => {
    const slot = document.querySelector(`[data-widget="${id}"]`);
    const tile = slot.getBoundingClientRect();
    const out = [...slot.querySelectorAll(".home-widget *")].filter((node) => {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(node).position === "absolute") return false;
      return box.bottom > tile.bottom + 1 || box.right > tile.right + 1 || box.left < tile.left - 1;
    });
    return { out: out.map((node) => `${node.tagName.toLowerCase()}.${node.className}`), sideways: document.documentElement.scrollWidth > window.innerWidth };
  }, id);

describe("the default looks", () => {
  test("Clock: the time in figures and the next twelve hours' events as arcs on the dial", async () => {
    const { page, problems, context } = await open({ home: { ...HOME, spans: ["clock:2"] } });
    const clock = widget(page, "Clock");
    const time = clock.locator("time").first();
    await time.waitFor();
    const at = Date.parse(await time.getAttribute("datetime"));
    assert.ok(Math.abs(at - Date.now()) < 120_000, "the time is now");
    assert.match(await time.textContent(), /\d{1,2}[:.]\d{2}/);
    await clock.getByText("Chemistry lecture").waitFor();
    assert.equal(await clock.locator("svg path.arc").count(), 2, "today's two events are arcs");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("This week: a ring a day from today, a quarter per event, today marked", async () => {
    const { page, problems, context } = await open({ home: { ...HOME, spans: ["week:2"] } });
    const week = widget(page, "This week");
    const days = week.locator("ol li");
    await week.locator("li[aria-current=date]").waitFor();
    assert.equal(await days.count(), 7);
    await page.waitForFunction(() => document.querySelectorAll('[data-widget="week"] ol li:nth-child(3) circle').length === 3);
    assert.equal(await days.nth(0).getAttribute("aria-label"), `${new Date().toLocaleDateString("en-US", { weekday: "long" })}: 2 events`);
    assert.equal((await week.locator("li[aria-current=date] strong").textContent()).trim(), String(new Date().getDate()));
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a half tile shows today's ring with its count; pressing the tile opens the calendar", async () => {
    const { page, context } = await open({ home: { ...HOME, spans: ["week:1", "clock:1"] } });
    const week = widget(page, "This week");
    await week.getByText("today", { exact: true }).waitFor();
    await week.locator(".n", { hasText: /^2$/ }).waitFor();
    const box = await page.locator('[data-widget="week"]').boundingBox();
    await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8);
    await page.waitForURL(/#calendar/);
    await context.close();
  });
});

describe("every look draws in its tile", () => {
  for (const [index, look] of CLOCK.entries()) {
    const pair = [`clock:${look.id}`, `week:${WEEK[index].id}`];
    for (const [size, spans, viewport] of [["half", ["clock:1", "week:1"], DESKTOP], ["full", ["clock:2", "week:2"], DESKTOP], ["phone", [], PHONE]]) {
      test(`${pair.join(" and ")}, ${size}`, async () => {
        const { page, problems, context } = await open({ home: { ...HOME, spans }, looks: pair, viewport });
        await page.locator('[data-widget="clock"] time').first().waitFor();
        if (look.id !== "classic") await widget(page, "Clock").waitFor();
        await widget(page, "This week").waitFor();
        for (const id of ["clock", "week"]) assert.deepEqual(await spills(page, id), { out: [], sideways: false }, `${id} stays in its tile`);
        assert.deepEqual(problems, []);
        await context.close();
      });
    }
  }
});
