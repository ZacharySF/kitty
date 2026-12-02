// The calendar fills the page (the owner's "not full screen" report) against a real
// `kitty-web --demo` (synthetic data only): every view's surface reaches the window's right
// and bottom edges and scrolls inside, panel fullscreen fills the window, the side panel
// folds with ], nothing scrolls sideways at phone width, and the mini month's week preview
// never sticks on a week the pointer left.
// Run from web/ with Node >=22, uv, KITTY_RIKA_SERVER and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/calendarRedo.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { startKitty, startHarness } from "./kittyServer.js";
import { routeBuild } from "./buildRoutes.mjs";

const OWNER = { width: 1568, height: 942 };
const VIEWS = ["Day", "Week", "Month", "Agenda", "Year", "Plan"];

let backend, server, browser, base;
before(async () => {
  backend = await startKitty();
  server = await startHarness(backend.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); await backend?.stop(); });

async function open(viewport = OWNER, storage = {}) {
  const context = await browser.newContext({ viewport });
  await backend.authorize(context);
  await routeBuild(context, {});
  await context.route("**/api/account", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#calendar", base).href);
  await page.getByRole("region", { name: "Week calendar" }).waitFor({ timeout: 60_000 });
  return { context, page, problems };
}

const bar = (page) => page.getByRole("toolbar", { name: "Calendar range" });
const surface = (page) => page.locator(".calendar-surface");
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());
const windowSize = (page) => page.evaluate(() => ({
  width: document.documentElement.clientWidth, height: innerHeight,
  scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight,
}));
/** The calendar's surface ends on the window's right and bottom edges and the page itself does not scroll (once the view has settled). */
async function assertBleeds(page, label) {
  for (let attempt = 0; ; attempt += 1) {
    const [frame, view] = [await box(surface(page)), await windowSize(page)];
    try {
      assert.ok(Math.abs(frame.right - view.width) <= 1, `${label}: the surface ends at x=${frame.right}, the window at ${view.width}`);
      assert.ok(Math.abs(frame.bottom - view.height) <= 1, `${label}: the surface ends at y=${frame.bottom}, the window at ${view.height}`);
      assert.ok(view.scrollHeight - view.height <= 1, `${label}: the page scrolls ${view.scrollHeight - view.height}px down`);
      assert.ok(view.scrollWidth - view.width <= 0, `${label}: the page scrolls ${view.scrollWidth - view.width}px sideways`);
      assert.ok(frame.height >= 200, `${label}: the surface collapsed to ${frame.height}px`);
      return;
    } catch (error) {
      if (attempt >= 40) throw error;
      await page.waitForTimeout(50);
    }
  }
}

test("every view's surface reaches the window's right and bottom edges, at the owner's size and after a resize", async () => {
  const { context, page, problems } = await open();
  for (const viewport of [OWNER, { width: 1280, height: 800 }, { width: 1900, height: 1141 }]) {
    await page.setViewportSize(viewport);
    for (const name of VIEWS) {
      await bar(page).getByRole("button", { name, exact: true }).click();
      await assertBleeds(page, `${name} at ${viewport.width}×${viewport.height}`);
    }
    // The week grid owns the height and scrolls inside: its scroller ends with the surface.
    await bar(page).getByRole("button", { name: "Week", exact: true }).click();
    const [grid, frame] = [await box(page.getByRole("region", { name: "Week calendar" })), await box(surface(page))];
    assert.ok(Math.abs(grid.bottom - frame.bottom) <= 1, `the week grid ends at ${grid.bottom}, its surface at ${frame.bottom}`);
    assert.ok(await page.getByRole("region", { name: "Week calendar" }).evaluate((node) => node.scrollHeight > node.clientHeight + 100),
      "the week grid does not scroll inside");
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("the Plan rail draws no sideways scrollbar under its places", async () => {
  const { context, page, problems } = await open();
  const rail = page.getByRole("navigation", { name: "Plan" });
  const overflow = await rail.evaluate((node) => node.scrollWidth - node.clientWidth);
  assert.ok(overflow <= 0, `the rail is ${overflow}px wider than itself, so it scrolls sideways`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("panel fullscreen (Ctrl+F or the Full screen button) fills the window with the calendar", async () => {
  const { context, page, problems } = await open();
  await page.locator(".calendar-layout").focus();
  await page.keyboard.press("Control+f");
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
  const view = await windowSize(page);
  const frame = await box(surface(page));
  assert.ok(Math.abs(frame.right - view.width) <= 1 && Math.abs(frame.bottom - view.height) <= 1,
    `fullscreen surface ${JSON.stringify(frame)} does not reach the window's corner ${view.width}×${view.height}`);
  const workspace = await box(page.getByRole("region", { name: "Calendar workspace" }));
  assert.ok(workspace.left <= 17 && workspace.top <= 17, `the fullscreen calendar starts at ${workspace.left},${workspace.top}`);
  assert.equal(await page.getByRole("navigation", { name: "Plan" }).isVisible(), false, "the Plan rail still shows in fullscreen");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-fullscreen"));
  await assertBleeds(page, "after fullscreen");
  // The header's Full screen button does the same.
  await bar(page).getByRole("button", { name: "Full screen", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
  const again = await box(surface(page));
  assert.ok(Math.abs(again.right - view.width) <= 1 && Math.abs(again.bottom - view.height) <= 1, "the button's fullscreen does not fill the window");
  await bar(page).getByRole("button", { name: "Exit full screen", exact: true }).click();
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-fullscreen"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("] folds the side panel and the grid takes its room; ⋯ offers the same, the choice is remembered, and Keyboard shortcuts lists it", async () => {
  const { context, page, problems } = await open(OWNER, { "kitty.calendar.side": "1" });
  const side = page.getByRole("complementary", { name: "Selected date plan" });
  const main = page.locator(".calendar-main");
  await side.waitFor();
  const wide = (await box(main)).width;
  await page.locator(".calendar-layout").focus();
  await page.keyboard.press("]");
  await side.waitFor({ state: "hidden" });
  const frame = await box(surface(page));
  assert.ok(Math.abs((await box(main)).width - frame.width) <= 2, "the grid did not take the side panel's room");
  assert.ok((await box(main)).width > wide + 200);
  await assertBleeds(page, "side panel folded");
  await page.reload();
  await page.getByRole("region", { name: "Week calendar" }).waitFor();
  assert.equal(await side.count(), 0, "the folded side panel came back after a reload");
  const more = bar(page).getByRole("button", { name: "More calendar actions" });
  await more.click();
  const item = page.getByRole("menu", { name: "More calendar actions" }).getByRole("menuitem", { name: /^Show side panel/ });
  assert.match(await item.textContent(), /\]/, "the menu item does not show its key");
  await item.click();
  await side.waitFor();
  await page.locator(".calendar-layout").focus();
  await page.keyboard.press("]");
  await side.waitFor({ state: "hidden" });
  await page.keyboard.press("]");
  await side.waitFor();
  const listed = await page.evaluate(async () => (await import("/src/lib/workspace.ts")).shortcutsFor(["workspace"])
    .find((group) => group.title === "Calendar").shortcuts.some(([keys, what]) => keys === "]" && /side panel/i.test(what)));
  assert.ok(listed, "Keyboard shortcuts does not list ]");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Calendars and the display time zone live behind ⋯, the last control of the header row", async () => {
  const { context, page, problems } = await open();
  const order = await bar(page).getByRole("button").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") || node.textContent.trim()));
  assert.equal(order.at(-1), "More calendar actions");
  assert.equal(order.at(-2), "New event");
  const more = bar(page).getByRole("button", { name: "More calendar actions" });
  await more.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menu", { name: "More calendar actions" }).getByRole("menuitem", { name: /^Calendars/ }).click();
  const calendars = page.getByRole("dialog", { name: "Calendars" });
  await calendars.getByRole("checkbox").first().waitFor();
  await calendars.getByRole("combobox", { name: "Display timezone" }).waitFor();
  await page.keyboard.press("Escape");
  await calendars.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More calendar actions", "Escape did not return focus to ⋯");
  // At the owner's size the whole header is one row: every visible control's middle lies within one control height.
  for (const name of VIEWS) {
    await bar(page).getByRole("button", { name, exact: true }).click();
    const middles = await page.locator(".calendar-layout > .toolbar").evaluate((header) =>
      [...header.querySelectorAll("h1, button, input")].map((node) => node.getBoundingClientRect())
        .filter((box) => box.width > 2 && box.height > 2).map((box) => box.top + box.height / 2));
    assert.ok(Math.max(...middles) - Math.min(...middles) < 20, `the ${name} header wraps onto more than one row at 1568×942`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("at 390px no view scrolls sideways and the surface still reaches the right and bottom edges", async () => {
  const { context, page, problems } = await open({ width: 390, height: 844 });
  for (const name of VIEWS) {
    await bar(page).getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(150);
    await assertBleeds(page, `${name} at 390`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("the mini month names the picked week; a hovered week's preview ends when the pointer leaves the window", async () => {
  const { context, page, problems } = await open(OWNER, { "kitty.calendar.side": "1" });
  const mini = page.getByRole("grid", { name: /^Mini month/ });
  const summary = page.getByRole("status", { name: "Week preview" });
  const picked = await mini.getByRole("row").filter({ has: page.getByRole("gridcell", { selected: true }) }).getByRole("rowheader").textContent();
  await summary.getByText(new RegExp(`^Week ${picked} ·`)).waitFor();
  const other = mini.getByRole("row").filter({ has: page.getByRole("rowheader") }).filter({ hasNot: page.getByRole("gridcell", { selected: true }) }).nth(3);
  const otherWeek = await other.getByRole("rowheader").textContent();
  const cell = other.getByRole("gridcell").nth(2);
  // The pointer leaves the window straight from the hovered week (a mouseout with nowhere to
  // go, and no leave event for the row), or the window loses focus with the pointer on it.
  for (const leave of [
    () => cell.dispatchEvent("mouseout", { bubbles: true, relatedTarget: null }),
    () => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
  ]) {
    await page.mouse.move(0, 0);
    await cell.hover();
    await summary.getByText(new RegExp(`^Week ${otherWeek} ·`)).waitFor();
    await leave();
    await summary.getByText(new RegExp(`^Week ${picked} ·`)).waitFor({ timeout: 2000 });
    assert.equal(await mini.locator(".row.hot").count(), 0, "the left week is still highlighted");
  }
  assert.deepEqual(problems, []);
  await context.close();
});
