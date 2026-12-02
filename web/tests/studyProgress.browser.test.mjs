// Study → Progress (lab Q3 option C, "One row per class") in a real browser against the
// disposable synthetic backend (`kitty-web --demo`); no private workspace is read. Each class
// gets its week day by day, a bar toward its weekly goal, the change on last week and its own
// Log button, with a daily total row underneath. Sessions are seeded in fixed past weeks
// (January 2026) so the numbers are deterministic; the first-day test answers GET /api/study
// with that response emptied out.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/studyProgress.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };
const SHOTS = "/tmp/kitty-shots/study-progress";

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  mkdirSync(SHOTS, { recursive: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

const STAMP = Date.now();
const MAJOR = `Major ${STAMP}`;
const MINOR = `Minor ${STAMP}`;

/** Two classes and their sessions in the weeks of Jan 5 and Jan 12, 2026; Major has a 2h weekly goal. */
async function seed() {
  const { item: major } = await kitty.request("/study/subjects", { name: MAJOR, color: "#d05080" });
  const { item: minor } = await kitty.request("/study/subjects", { name: MINOR, color: "#3070e0" });
  for (const [subject, minutes, at] of [[major, 50, "2026-01-14T10:00"], [minor, 20, "2026-01-14T14:00"], [major, 30, "2026-01-15T10:00"], [major, 40, "2026-01-07T10:00"]])
    await kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: `${at}:00+00:00`, timezone: "UTC", duration_seconds: minutes * 60, subject_id: subject.id });
  await kitty.request("/study/targets", { title: `Major weekly ${STAMP}`, period: "weekly", minutes: 120, subject_id: major.id });
  await kitty.request("/study/targets", { title: `Daily ${STAMP}`, period: "daily", minutes: 30 });
  return { major, minor };
}

/** Study's Progress tab; `study` rewrites the GET /api/study answer. */
async function open({ viewport = DESKTOP, study, reduced = false } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: reduced ? "reduce" : "no-preference" });
  await kitty.authorize(context);
  await routeBuild(context, { theme: { base: "kitty" } });
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  if (study) await context.route((url) => url.pathname === "/api/study", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: study(await response.json()) });
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#study", base).href);
  await page.getByRole("region", { name: "Session timer" }).waitFor();
  await page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Progress", exact: true }).click();
  const progress = page.getByRole("region", { name: "Progress", exact: true });
  await progress.waitFor();
  return { page, problems, context, progress };
}

/** Moves the view to the period holding `date` through the range button's Jump to date popover. */
async function jump(page, progress, date) {
  await progress.getByRole("button", { name: "Jump to date" }).click();
  const popover = page.getByRole("dialog", { name: "Jump to date" });
  await popover.getByRole("textbox", { name: "Jump to date" }).fill(date);
  await popover.waitFor({ state: "hidden" });
}

const rowOf = (table, name) => table.getByRole("row").filter({ has: table.page().getByRole("cell", { name, exact: true }) });
const cellTexts = async (row) => (await row.getByRole("cell").allTextContents()).map((text) => text.replace(/\s+/g, " ").trim());

describe("study progress: one row per class", () => {
  test("each class shows its week day by day, its total toward its weekly goal, the change on last week and its own Log button; a daily total row sits underneath", async () => {
    await seed();
    const { page, problems, context, progress } = await open();
    await jump(page, progress, "2026-01-14");
    await progress.getByRole("button", { name: "Jump to date" }).filter({ hasText: "Jan 12 – 18" }).waitFor();
    for (const name of ["Previous week", "Next week"]) await progress.getByRole("button", { name, exact: true }).waitFor();
    assert.equal(await progress.getByRole("group", { name: "Period" }).getByRole("button", { name: "Week", exact: true }).getAttribute("aria-pressed"), "true");

    const table = progress.getByRole("table", { name: "Week by class" });
    const heads = (await table.getByRole("columnheader").allTextContents()).map((text) => text.trim());
    assert.deepEqual(heads, ["Class", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Week toward goal", "Total", "Last week", "Log"]);

    const major = rowOf(table, MAJOR);
    await major.waitFor();
    const majorCells = await cellTexts(major);
    assert.deepEqual(majorCells.slice(1, 8), ["none", "none", "50m", "30m", "none", "none", "none"], "Major's days are wrong");
    assert.match(majorCells[9], /^1h 20m \/ 2h$/, "Major's total toward its goal is wrong");
    assert.equal(majorCells[10], "+40m", "Major's change on last week is wrong");
    const wednesday = major.getByRole("cell").nth(3).locator("i");
    assert.equal(await wednesday.evaluate((bar) => getComputedStyle(bar).backgroundColor), "rgb(208, 80, 128)", "the day bar is not in the class colour");
    assert.equal(await major.getByRole("cell").nth(8).locator("[data-goal]").count(), 1, "Major's bar has no goal mark");

    const minor = rowOf(table, MINOR);
    const minorCells = await cellTexts(minor);
    assert.deepEqual(minorCells.slice(1, 8), ["none", "none", "20m", "none", "none", "none", "none"]);
    assert.match(minorCells[9], /^20m\b/);
    assert.equal(minorCells[10], "+20m");
    await minor.getByRole("button", { name: `Set goal for ${MINOR}` }).waitFor();

    const foot = rowOf(table, "Daily total");
    const footCells = await cellTexts(foot);
    assert.deepEqual(footCells.slice(1, 8), ["–", "–", "1h 10m", "30m", "–", "–", "–"], "the daily totals are wrong");
    assert.equal(footCells[8], "Daily goal 30m");
    assert.match(await progress.getByTestId("progress-total").textContent(), /^1h 40m/);

    // Previous and next step a week.
    await progress.getByRole("button", { name: "Previous week", exact: true }).click();
    await progress.getByRole("button", { name: "Jump to date" }).filter({ hasText: "Jan 5 – 11" }).waitFor();
    assert.equal((await cellTexts(rowOf(table, MAJOR)))[3], "40m");
    await progress.getByRole("button", { name: "Next week", exact: true }).click();
    await progress.getByRole("button", { name: "Jump to date" }).filter({ hasText: "Jan 12 – 18" }).waitFor();

    // Month: the columns become the month's weeks, the change is on last month.
    await progress.getByRole("group", { name: "Period" }).getByRole("button", { name: "Month", exact: true }).click();
    const month = progress.getByRole("table", { name: "Month by class" });
    await month.waitFor();
    const monthHeads = (await month.getByRole("columnheader").allTextContents()).map((text) => text.trim());
    assert.deepEqual(monthHeads, ["Class", "Jan 1", "Jan 5", "Jan 12", "Jan 19", "Jan 26", "Month toward goal", "Total", "Last month", "Log"]);
    const monthMajor = await cellTexts(rowOf(month, MAJOR));
    assert.deepEqual(monthMajor.slice(1, 6), ["none", "40m", "1h 20m", "none", "none"]);
    assert.match(monthMajor[7], /^2h \/ /);
    await progress.getByRole("button", { name: "Jump to date" }).filter({ hasText: "January 2026" }).waitFor();
    await progress.getByRole("group", { name: "Period" }).getByRole("button", { name: "Week", exact: true }).click();
    await table.waitFor();

    // A class's own Log button opens Log study with that class picked.
    await major.getByRole("button", { name: `Log study for ${MAJOR}` }).click();
    const editor = page.getByRole("dialog", { name: "Log study" });
    await editor.getByRole("combobox", { name: "Subject" }).filter({ hasText: MAJOR }).waitFor();
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await editor.waitFor({ state: "hidden" });

    // Goals: a class without one offers Set goal; every goal is in ⋯.
    await minor.getByRole("button", { name: `Set goal for ${MINOR}` }).click();
    const goal = page.getByRole("dialog", { name: "New goal" });
    await goal.waitFor();
    await page.keyboard.press("Escape");
    await goal.waitFor({ state: "hidden" });
    await progress.getByRole("button", { name: "More progress actions" }).click();
    const menu = page.getByRole("menu", { name: "More progress actions" });
    await menu.getByRole("menuitem", { name: `Edit Major weekly ${STAMP}` }).waitFor();
    await menu.getByRole("menuitem", { name: "Add goal" }).waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });

    assert.deepEqual(problems, []);
    await context.close();
  });

  test("keyboard: the range opens Jump to date, a typed date moves the view, Escape closes and returns focus", async () => {
    const { page, problems, context, progress } = await open();
    const range = progress.getByRole("button", { name: "Jump to date" });
    await range.focus();
    await page.keyboard.press("Enter");
    const popover = page.getByRole("dialog", { name: "Jump to date" });
    const field = popover.getByRole("textbox", { name: "Jump to date" });
    await field.waitFor();
    assert.ok(await field.evaluate((node) => node === document.activeElement), "the date field does not take focus");
    await page.keyboard.type("2026-01-07");
    await range.filter({ hasText: "Jan 5 – 11" }).waitFor();
    await range.focus();
    await page.keyboard.press("Enter");
    await field.waitFor();
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "hidden" });
    assert.ok(await range.evaluate((node) => node === document.activeElement), "focus does not return to the range");
    // Back to this week from the popover.
    await range.click();
    await popover.getByRole("button", { name: "This week", exact: true }).click();
    await popover.waitFor({ state: "hidden" });
    await range.filter({ hasNotText: "Jan 5" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a first day: no streak, empty days, dashes for last week and Set daily goal; with no classes, Add class", async () => {
    const empty = (classes) => (workspace) => {
      const blank = (day) => ({ ...day, seconds: 0, subjects: [] });
      workspace.subjects = classes;
      workspace.targets = [];
      Object.assign(workspace.stats, { daily_streak: 0, weekly_streak: 0, today_seconds: 0, week_seconds: 0, session_count: 0, days: [], subjects: [], goals: [] });
      Object.assign(workspace.stats.history, { seconds: 0, session_count: 0, sessions: [], subjects: [], days: workspace.stats.history.days.map(blank) });
      return workspace;
    };
    const classes = [{ id: 9001, revision: 1, name: "CHEM 117", color: "#d05080" }, { id: 9002, revision: 1, name: "MATH 251", color: "#3070e0" }];
    const { page, problems, context, progress } = await open({ study: empty(classes) });
    const table = progress.getByRole("table", { name: "Week by class" });
    const chem = rowOf(table, "CHEM 117");
    await chem.waitFor();
    const cells = await cellTexts(chem);
    assert.deepEqual(cells.slice(1, 8), Array(7).fill("none"));
    assert.match(cells[9], /^0m\b/);
    assert.equal(cells[10], "–");
    assert.equal(await progress.getByText(/day streak/).count(), 0, "a zero streak is shown");
    assert.match(await progress.getByTestId("progress-total").textContent(), /^0m/);
    assert.deepEqual((await cellTexts(rowOf(table, "Daily total"))).slice(1, 8), Array(7).fill("–"));
    await progress.screenshot({ path: `${SHOTS}/first-day-1568.png` });
    await rowOf(table, "Daily total").getByRole("button", { name: "Set daily goal" }).click();
    await page.getByRole("dialog", { name: "New goal" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();

    const none = await open({ study: empty([]) });
    await none.progress.getByText("Add a class to track its week.").waitFor();
    await none.progress.getByRole("button", { name: "Add class" }).click();
    await none.page.getByRole("dialog", { name: "New subject" }).waitFor();
    assert.deepEqual(none.problems, []);
    await none.context.close();
  });

  for (const viewport of [DESKTOP, PHONE]) {
    test(`at ${viewport.width}×${viewport.height} nothing scrolls sideways and each row keeps its parts apart, also with a long class name`, async () => {
      const long = `Advanced organic chemistry: reaction mechanisms and synthesis ${viewport.width} ${STAMP}`;
      const { item } = await kitty.request("/study/subjects", { name: long, color: "#3070e0" });
      await kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: "2026-02-10T09:00:00+00:00", timezone: "UTC", duration_seconds: 95 * 60, subject_id: item.id });
      const { page, problems, context, progress } = await open({ viewport, reduced: true });
      await jump(page, progress, "2026-02-11");
      const table = progress.getByRole("table", { name: "Week by class" });
      await rowOf(table, long).waitFor();
      const layout = await page.evaluate(() => ({ page: document.scrollingElement.scrollWidth - innerWidth }));
      assert.ok(layout.page <= 0, `the page scrolls sideways by ${layout.page}px`);
      const boxes = await table.evaluate((node) => {
        const panel = node.closest("section").getBoundingClientRect();
        return [...node.querySelectorAll('[role="row"]')].map((row) => ({
          overflow: row.scrollWidth - row.clientWidth,
          outside: [...row.querySelectorAll('[role="cell"], [role="columnheader"]')].some((cell) => {
            const box = cell.getBoundingClientRect();
            return box.width > 0 && (box.left < panel.left - 0.5 || box.right > panel.right + 0.5);
          }),
          overlaps: (() => {
            const cells = [...row.querySelectorAll('[role="cell"]')].map((cell) => cell.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
            return cells.some((a, i) => cells.slice(i + 1).some((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5));
          })(),
        }));
      });
      for (const [index, box] of boxes.entries()) {
        assert.ok(box.overflow <= 1, `row ${index} overflows sideways`);
        assert.ok(!box.outside, `row ${index} has a cell outside the panel`);
        assert.ok(!box.overlaps, `row ${index} has overlapping cells`);
      }
      const add = table.getByRole("button", { name: `Log study for ${long}` });
      const size = await add.boundingBox();
      assert.ok(size.width >= 24 && size.height >= 24, "the Log button is under 24px");
      await progress.screenshot({ path: `${SHOTS}/week-${viewport.width}.png` });
      await page.screenshot({ path: `${SHOTS}/page-${viewport.width}.png` });
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});
