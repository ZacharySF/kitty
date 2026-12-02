// The Today widget's looks (Widget looks module, home/looks/agenda/) on home's board, in a real
// browser against the disposable synthetic backend (`kitty-web --demo`). Each look draws a day of
// synthetic events (one done, one under way, two to come) at a column's width, across the whole
// board and on a phone, then the empty day; the default draws with the module off. The calendar
// answer is fixed here; no private workspace is read.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksAgenda.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };
const TWO_COLUMNS = [["agenda"], ["clock"]];
const HOME = {
  columns: TWO_COLUMNS,
  hidden: ["agents", "session", "note", "next", "goals", "week", "focus", "pipeline", "cards"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: [],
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

/** A synthetic timed event from `start` to `end` minutes away from now. */
function event(title, start, end, extra = {}) {
  const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
  return { id: title.toLowerCase(), title, start: at(start), end: at(end), all_day: false, calendar_id: "c", location: "", ...extra };
}
const DAY = {
  events: [
    event("Lecture", -180, -120),
    event("Seminar", -30, 30),
    event("Lab", 60, 120, { location: "Braun 120" }),
    event("Review", 180, 240),
  ],
  calendars: [{ id: "c", color: "c2" }],
};
const EMPTY = { events: [], calendars: [] };

/** A home whose board holds only Today, in look `look` (null: the module off); `day` answers the calendar. */
async function open(look, day = DAY) {
  const context = await browser.newContext({ viewport: DESKTOP });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  const prefs = await routeBuild(context, {
    theme: { base: "kitty" },
    ui: { home: { ...HOME, looks: look ? [`agenda:${look}`] : [] }, looks: { on: !!look } },
  });
  const calendar = { answer: day };
  await context.route("**/api/calendar?*", (route) => (route.request().method() === "GET" ? route.fulfill({ json: calendar.answer }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  await today(page).waitFor();
  return { page, problems, context, prefs, calendar };
}

const today = (page) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name: "Today", exact: true });
const size = (page) => today(page).getAttribute("data-size");
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

/** What each look shows of the day at a column's width (the classic list shows every event). */
const LOOKS = {
  "date-tiles": ["Seminar", "Lab", "3 left"],
  "event-tiles": ["Seminar", "Lab", "Review"],
  "date-month": ["3 left"],
  "time-pills": ["Seminar", "Lab"],
  countdown: ["Lab", "Seminar"],
  "day-bar": ["3 left", "Seminar"],
  "pill-rows": ["Seminar", "Lab"],
  classic: ["Lecture", "Seminar", "Lab", "Review"],
};

describe("every Today look draws the day", () => {
  for (const [look, shows] of Object.entries(LOOKS)) {
    test(`${look}: a column's tile, the whole board, a phone, and the empty day`, async () => {
      const { page, problems, context, prefs, calendar } = await open(look);
      const region = today(page);
      for (const text of shows) await region.getByText(text, { exact: false }).first().waitFor();
      if (look !== "classic") {
        assert.equal(await region.getAttribute("data-look"), look);
        assert.equal(await size(page), "m");
      }

      // Across the whole board: the wide size, still the day's events.
      prefs.ui.home.columns = [["agenda", "clock"]];
      await page.reload();
      await region.getByText(look === "date-month" ? "Lab" : shows[0], { exact: false }).first().waitFor();
      if (look !== "classic") assert.equal(await size(page), "l");

      // A phone: what is under way or next, and nothing wider than the screen.
      await page.setViewportSize(PHONE);
      await page.reload();
      await region.waitFor();
      await region.getByText(/Seminar|Lab|left/).first().waitFor();
      assert.equal(await sideways(page), false, "the page scrolls sideways");

      // Nothing on the calendar.
      calendar.answer = EMPTY;
      await page.setViewportSize(DESKTOP);
      prefs.ui.home.columns = TWO_COLUMNS;
      await page.reload();
      await region.getByText(/Free|Nothing/).first().waitFor();
      assert.equal(await region.getByText("Seminar").count(), 0);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});

describe("the default Today look", () => {
  test("draws the huge date and the event tiles with the module off, and pressing it opens the calendar", async () => {
    const { page, problems, context } = await open(null);
    const region = today(page);
    await region.getByText("Seminar").waitFor();
    assert.equal(await region.getAttribute("data-look"), "date-tiles");
    assert.equal(await region.locator(".number").textContent(), String(new Date().getDate()));
    await region.getByRole("button", { name: "Open the calendar" }).click();
    await page.waitForURL(/#calendar/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the way to an event's place is a link of its own on the tile", async () => {
    const { page, context } = await open("pill-rows");
    const link = today(page).getByRole("link", { name: "Directions to Braun 120" });
    assert.match(await link.getAttribute("href"), /Braun%20120/);
    await link.focus();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Directions to Braun 120");
    await context.close();
  });
});
