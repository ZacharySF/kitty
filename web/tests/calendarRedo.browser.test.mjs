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

async function open(viewport = OWNER, storage = {}, scale = 1) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale });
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

const setTheme = (page, id) => page.evaluate(async (theme) => (await import("/src/lib/build.svelte.ts")).setTheme(theme), id);

test("the calendar and its Plan rail are one surface under the top bar, edge to edge, in every view and theme", async () => {
  const { context, page, problems } = await open();
  for (const theme of ["kitty", "harness", "speed"]) {
    await setTheme(page, theme);
    for (const name of VIEWS) {
      await bar(page).getByRole("button", { name, exact: true }).click();
      const look = await page.evaluate(() => {
        const top = document.querySelector(".workbench-top").getBoundingClientRect();
        const shell = document.querySelector(".section-shell:has([data-fills-window])");
        const sheet = document.querySelector(".calendar-layout");
        const rail = document.querySelector(".rail-slot");
        const [s, h] = [getComputedStyle(shell), getComputedStyle(sheet)];
        const box = shell.getBoundingClientRect();
        // What lies just under the bar at the window's left edge, and just left of the sheet.
        const under = document.elementFromPoint(4, top.bottom + 4);
        const beside = document.elementFromPoint(sheet.getBoundingClientRect().left - 4, top.bottom + 4);
        return { gap: box.top - top.bottom, left: box.left, sheetTop: sheet.getBoundingClientRect().top - top.bottom,
          shell: s.backgroundColor, sheet: h.backgroundColor, corner: h.borderTopLeftRadius, sheetEdge: h.borderTopWidth,
          railLine: getComputedStyle(rail).borderRightWidth, railFill: getComputedStyle(rail).backgroundColor,
          under: !!under?.closest(".section-shell"), beside: !!beside?.closest(".section-shell") };
      });
      const where = `${theme} ${name}`;
      assert.ok(Math.abs(look.gap) <= 1 && Math.abs(look.sheetTop) <= 1, `${where}: a band of ${look.gap}px / ${look.sheetTop}px lies between the top bar and the surface`);
      assert.ok(look.left <= 1, `${where}: the surface starts ${look.left}px from the window's left edge`);
      assert.ok(look.under && look.beside, `${where}: the page shows through under the bar or beside the sheet`);
      assert.equal(look.sheet, look.shell, `${where}: the rail's surface (${look.shell}) and the sheet (${look.sheet}) differ`);
      assert.doesNotMatch(look.shell, /rgba\(.*, 0(\.\d+)?\)$/, `${where}: the surface is see-through (${look.shell})`);
      assert.ok(["rgba(0, 0, 0, 0)", look.shell].includes(look.railFill), `${where}: the rail has its own fill ${look.railFill}`);
      assert.deepEqual([look.corner, look.sheetEdge, look.railLine], ["0px", "0px", "1px"], `${where}: the sheet floats (corner, edge) or the rail has no hairline`);
    }
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("every hour line runs across all seven days, 12 AM is labelled, and a hovered empty slot is not filled", async () => {
  // A fractional scale, as on the owner's screen, where some lines vanished.
  const { context: ctx, page, problems } = await open(OWNER, {}, 1.25);
  for (const theme of ["kitty", "harness", "speed"]) {
    await setTheme(page, theme);
    const grid = page.getByRole("region", { name: "Week calendar" });
    await grid.evaluate((node) => (node.scrollTop = 0));
    await page.mouse.move(0, 0);
    const labels = await grid.locator(".time-label").evaluateAll((nodes) => nodes.map((n) => [n.textContent.trim(), getComputedStyle(n).visibility]));
    assert.deepEqual(labels[0], ["12 AM", "visible"], `${theme}: the day's first hour is not labelled 12 AM`);
    // Sample the rendered pixels on each hour line in the middle of each day column against the
    // same spot a few pixels lower; skip spots an event or task covers.
    const png = (await page.screenshot()).toString("base64");
    const { missing, sampled } = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const scale = img.width / innerWidth;
      const px = (x, y) => ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
      const header = document.querySelector(".time-header").getBoundingClientRect().bottom;
      const bottom = document.querySelector(".time-scroll").getBoundingClientRect().bottom;
      const columns = [...document.querySelectorAll(".time-day")].map((d) => d.getBoundingClientRect());
      const out = [];
      let n = 0;
      for (const cell of document.querySelector(".time-day").querySelectorAll(".time-cell")) {
        const slot = Number(cell.querySelector(".slot-button").dataset.slot);
        if (slot % 2) continue;
        const y = cell.getBoundingClientRect().top;
        if (y < header + 4 || y > bottom - 12 || slot === 0) continue;
        columns.forEach((col, i) => {
          const x = col.left + col.width / 2;
          const hit = document.elementFromPoint(x, y + 0.5);
          if (hit?.closest("[data-event], .task-block, .now-line")) return;
          n += 1;
          const below = px(x, y + 9);
          const diff = Math.max(...[-1, 0, 1].map((dy) => { const p = px(x, y + dy / scale); return Math.abs(p[0] - below[0]) + Math.abs(p[1] - below[1]) + Math.abs(p[2] - below[2]); }));
          if (diff < 8) out.push(`${slot / 2}h col ${i + 1}`);
        });
      }
      return { missing: out, sampled: n };
    }, png);
    assert.ok(sampled >= 35, `${theme}: only ${sampled} spots on hour lines were sampled`);
    assert.deepEqual(missing, [], `${theme}: hour lines are missing at ${missing.join(", ")}`);
    // A slot under the pointer shows no filled block (the grid is not a list of buttons).
    const slot = grid.getByRole("button", { name: /^Create event .* 05:00$/ }).nth(5);
    await slot.hover();
    assert.equal(await slot.evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)", `${theme}: a hovered slot is filled`);
  }
  assert.deepEqual(problems, []);
  await ctx.close();
});
