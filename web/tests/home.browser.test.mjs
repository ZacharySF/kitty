// Home's widget board in a real browser against the disposable synthetic backend
// (`kitty-web --demo`); no private workspace is read. Colour-coded widgets are tiles of one
// size on one grid beside Rika, pressing a tile opens its page while its own controls keep
// working, and a widget with little to show says so. Calendar, pipeline and timer answers
// are synthetic and fixed here; the goals are the demo seed's two.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/home.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const HOME = {
  columns: [["goals", "week", "focus"], ["pipeline", "clock"]],
  hidden: ["agents", "session", "agenda", "note", "next"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: ["goals:c3", "week:c3", "focus:c2", "pipeline:c3", "clock:c3"],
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

const card = {};
const PIPELINE = { columns: { applied: [card, card, card, card, card, card], oa: [card, card, card], interview: [card, card], offer: [card] } };
const timer = (status, focusSeconds = 1500) => ({
  timer: { revision: 1, status, phase: "focus", phase_id: null, session_id: null, completed_at: null, completed_phase_id: null, completed_phase: null, deadline_at: null, remaining_seconds: focusSeconds, duration_seconds: focusSeconds },
  server_now: new Date().toISOString(),
  settings: { sound: false, notifications: false, focus_seconds: focusSeconds, short_break_seconds: 300 },
});
/** A synthetic timed event `days` from today at `hour`. */
function event(title, days, hour) {
  const start = new Date();
  start.setDate(start.getDate() + days);
  start.setHours(hour, 0, 0, 0);
  return { id: title, title, start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString(), all_day: false, calendar_id: "c", location: "" };
}

/**
 * These tests are about the widgets as they shipped: with the Widget looks module on, every
 * widget picks its Classic look on the Classic tiles (widgetLooks.browser.test.mjs covers the defaults).
 */
const CLASSIC = ["agenda", "note", "focus", "next", "session", "goals", "week", "cards", "pipeline", "clock"].map((id) => `${id}:classic`);
/** A returning user's home with `home` as the build's arrangement; `routes` answer API GETs with fixed JSON; `icons` is the Icons module; `ready` is what to wait for once it loads. */
async function open({ home = HOME, viewport = DESKTOP, routes = {}, icons = false, ready = (page) => widget(page, "Applications").locator("dd, .note").first() } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  const prefs = await routeBuild(context, { theme: { base: "kitty" }, ui: { home: { looks: CLASSIC, tile: "classic", ...home }, icons: { on: icons }, looks: { on: true } } });
  const fixed = { "/pipeline": PIPELINE, "/study/timer": timer("idle"), "/calendar?*": { events: [], calendars: [] }, ...routes };
  for (const [path, json] of Object.entries(fixed))
    await context.route(`**/api${path}`, (route) => (route.request().method() === "GET" ? route.fulfill({ json }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  await ready(page).waitFor();
  return { page, problems, context, prefs };
}

const widget = (page, name) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name, exact: true });
/** Each column's tiles, top to bottom, as rounded boxes. */
const tiles = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".board .column")].map((column) =>
      [...column.querySelectorAll("[data-widget]")].map((slot) => {
        const box = slot.getBoundingClientRect();
        return { id: slot.dataset.widget, top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right), height: Math.round(box.height) };
      }),
    ),
  );
/** Waits for a save the page sent to land in `prefs` (`ok`); `what` says what it holds instead. */
async function saved(ok, what, timeout = 3000) {
  for (const start = Date.now(); !ok(); ) {
    if (Date.now() - start > timeout) assert.fail(`not saved: ${JSON.stringify(what())}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("colour-coded widgets are tiles on one grid", () => {
  test("every tile is one size, rows line up across columns with one gutter, and the top edge is Rika's", async () => {
    const { page, problems, context } = await open();
    const [left, right] = await tiles(page);
    assert.deepEqual(left.map((tile) => tile.id), ["goals", "week", "focus"]);
    const heights = [...left, ...right].map((tile) => tile.height);
    assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, `tile heights: ${heights}`);
    for (const [index, tile] of right.entries()) assert.equal(tile.top, left[index].top, `row ${index + 1}`);
    const across = right[0].left - left[0].right;
    assert.equal(left[1].top - left[0].bottom, across, "the gutter between rows is the gutter between columns");
    assert.ok(across >= 16 && across <= 24, `the gutter is ${across}px`);
    const rika = await page.locator('[data-tutorial="rika"]').evaluate((node) => Math.round(node.getBoundingClientRect().top));
    assert.ok(Math.abs(left[0].top - rika) <= 1, `tiles start at ${left[0].top}, Rika at ${rika}`);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a widget given a height by hand keeps it", async () => {
    const { page, context } = await open({ home: { ...HOME, heights: ["clock:320"] } });
    const height = await page.locator('[data-widget="clock"] .home-widget').evaluate((node) => Math.round(node.getBoundingClientRect().height));
    assert.equal(height, 320);
    await context.close();
  });

  test("a phone stacks the tiles, each holding all it draws, with nothing to scroll sideways", async () => {
    const { page, context } = await open({ viewport: { width: 390, height: 844 } });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const [left, right] = await tiles(page);
    assert.ok(right[0].top >= left.at(-1).bottom, "the second column sits under the first");
    const spill = await page.evaluate(() =>
      [...document.querySelectorAll(".board [data-widget]")].flatMap((slot) => {
        const tile = slot.getBoundingClientRect();
        return [...slot.querySelectorAll("svg, dl, ol, ul, p")].filter((node) => node.getBoundingClientRect().bottom > tile.bottom + 1).map(() => slot.dataset.widget);
      }),
    );
    assert.deepEqual(spill, [], "content below its tile's edge");
    await context.close();
  });
});

describe("pressing a tile opens its page", () => {
  test("anywhere on the tile, or Enter on its title", async () => {
    const { page, context } = await open();
    const box = await page.locator('[data-widget="week"]').boundingBox();
    await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
    await page.waitForURL(/#calendar/);
    await page.goBack();
    const title = widget(page, "Applications").getByRole("button", { name: "Applications" });
    await title.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/#pipeline/);
    await context.close();
  });

  test("a control inside a tile still does its own job", async () => {
    const { page, context } = await open();
    await page.route("**/api/study/timer", (route) => (route.request().method() === "POST" ? route.fulfill({ json: timer("running") }) : route.fallback()));
    const [request] = await Promise.all([
      page.waitForRequest((sent) => sent.method() === "POST" && sent.url().endsWith("/api/study/timer")),
      widget(page, "Focus").getByRole("button", { name: "Start" }).click(),
    ]);
    assert.equal(request.postDataJSON().action, "start");
    assert.match(page.url(), /#today$/);
    await context.close();
  });
});

describe("what each tile shows", () => {
  test("Applications: the active total, and a bar per stage as tall as its share of the busiest", async () => {
    const { page, context } = await open();
    const applications = widget(page, "Applications");
    assert.equal((await applications.locator(".total strong").textContent()).trim(), "12");
    assert.deepEqual(await applications.locator("dd").allTextContents(), ["6", "3", "2", "1"]);
    const heights = await applications.locator("[data-stage]").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height / node.parentElement.getBoundingClientRect().height));
    for (const [index, share] of [1, 3 / 6, 2 / 6, 1 / 6].entries())
      assert.ok(Math.abs(heights[index] - share) < 0.03, `stage ${index} is ${heights[index].toFixed(2)} of the tallest`);
    await context.close();
  });

  test("Applications with none offers Find jobs instead of zeros", async () => {
    const { page, context } = await open({ routes: { "/pipeline": { columns: { applied: [], oa: [], interview: [], offer: [] } } } });
    const applications = widget(page, "Applications");
    await applications.getByText("No applications yet.").waitFor();
    assert.equal(await applications.locator("dd").count(), 0);
    await applications.getByRole("button", { name: "Find jobs" }).click();
    await page.waitForURL(/#jobs/);
    await context.close();
  });

  test("This week marks today and lists the next three events, soonest first", async () => {
    const events = [event("Fourth", 4, 9), event("Second", 2, 9), event("First", 1, 9), event("Third", 3, 9)];
    const { page, context } = await open({ routes: { "/calendar?*": { events, calendars: [] } } });
    const week = widget(page, "This week");
    await week.getByText("First").waitFor();
    assert.deepEqual(await week.locator(".next .title").allTextContents(), ["First", "Second", "Third"]);
    const today = week.locator('li[aria-current="date"]');
    assert.equal(await today.count(), 1);
    assert.equal((await today.locator("strong").textContent()).trim(), String(new Date().getDate()));
    await context.close();
  });

  test("This week with no events says so", async () => {
    const { page, context } = await open();
    await widget(page, "This week").getByText("Nothing scheduled.").waitFor();
    await context.close();
  });

  test("Focus: a session's length and a full bezel before it starts; its ticks go out from the top as the phase runs", async () => {
    const idle = await open({ routes: { "/study/timer": timer("idle", 3000) } });
    const focus = widget(idle.page, "Focus");
    await focus.getByText("50:00").waitFor();
    assert.equal(await focus.locator("svg line.on").count(), await focus.locator("svg line").count(), "an idle bezel is fully lit");
    await idle.context.close();

    const halfway = timer("running");
    halfway.timer.deadline_at = new Date(Date.now() + 750_000).toISOString();
    halfway.timer.remaining_seconds = 750;
    const running = await open({ routes: { "/study/timer": halfway } });
    await widget(running.page, "Focus").getByRole("timer").waitFor();
    const bezel = widget(running.page, "Focus").locator("svg");
    const [ticks, lit] = [await bezel.locator("line").count(), await bezel.locator("line.on").count()];
    assert.ok(Math.abs(lit / ticks - 0.5) <= 0.04, `${lit} of ${ticks} ticks lit at half time`);
    assert.deepEqual(await bezel.locator("line").evaluateAll((lines) => [lines[0].classList.contains("on"), lines.at(-1).classList.contains("on")]), [false, true]);
    await running.context.close();
  });

  test("Goals draws a gauge per goal, filled as far as the goal is along", async () => {
    const { page, context } = await open();
    const goals = widget(page, "Goals");
    await goals.locator("li").first().waitFor();
    const percents = (await goals.locator("li b").allTextContents()).map((text) => parseInt(text, 10));
    assert.ok(percents.length >= 2, "the demo seed's goals");
    // A gauge's track and its filled part are dashes of the same circle: their ratio is the goal's progress.
    const shares = await goals.locator("svg g:has(.track)").evaluateAll((groups) =>
      groups.map((group) => parseFloat(group.querySelector(".value")?.getAttribute("stroke-dasharray") ?? "0") / parseFloat(group.querySelector(".track").getAttribute("stroke-dasharray"))),
    );
    assert.equal(shares.length, percents.length);
    for (const [index, share] of shares.entries()) assert.ok(Math.abs(share * 100 - percents[index]) <= 1, `gauge ${index} is ${Math.round(share * 100)}% full at ${percents[index]}%`);
    await context.close();
  });

  test("on the Black theme a tile draws in colour on a wash of its own colour with a coloured label, while its figure stays white", async () => {
    const { page, context } = await open();
    const goals = widget(page, "Goals");
    await goals.locator("svg .value").first().waitFor();
    /** How far a computed colour is from grey (0 to 1): the spread of its red, green and blue. */
    const colourful = (locator, property) =>
      locator.evaluate((node, name) => {
        const value = getComputedStyle(node)[name];
        const scale = value.startsWith("color(") ? 1 : 255;
        const [r, g, b] = value.match(/[\d.]+/g).map((number) => Number(number) / scale);
        return Math.max(r, g, b) - Math.min(r, g, b);
      }, property);
    assert.ok((await colourful(goals.locator("svg .value").first(), "stroke")) > 0.25, "a goal's gauge is grey");
    assert.ok((await colourful(widget(page, "Applications").locator("[data-stage]").first(), "backgroundColor")) > 0.25, "a stage's bar is grey");
    assert.ok((await colourful(goals.locator("header"), "color")) > 0.2, "the tile's label is grey");
    assert.ok((await colourful(widget(page, "Applications").locator(".total strong"), "color")) < 0.05, "the figure is tinted");
    assert.match(await goals.evaluate((node) => getComputedStyle(node, "::before").backgroundImage), /gradient/, "the tile has no wash");
    await context.close();
  });

  test("a tile's icon sits on a badge, and only while the Icons module is on", async () => {
    const off = await open();
    assert.equal(await widget(off.page, "Goals").locator(".module-icon").evaluate((node) => node.getBoundingClientRect().width), 0);
    await off.context.close();
    const on = await open({ icons: true });
    const badge = widget(on.page, "Goals").locator(".module-icon");
    assert.deepEqual(await badge.evaluate((node) => [node.getBoundingClientRect().width, node.getBoundingClientRect().height]), [28, 28]);
    assert.notEqual(await badge.evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
    await on.context.close();
  });
});

describe("Rika's place on home", () => {
  /** Which side Rika's panel stands on, from where it is drawn against the two widget columns. */
  const drawnSide = (page) =>
    page.evaluate(() => {
      const [first, second] = [...document.querySelectorAll(".board .column")].map((column) => column.getBoundingClientRect());
      const rika = document.querySelector(".rika-panel").getBoundingClientRect();
      if (rika.right <= first.left + 1) return "left";
      if (rika.left >= second.right - 1) return "right";
      return rika.left >= first.right - 1 && rika.right <= second.left + 1 ? "middle" : "overlapping";
    });
  const bar = (page) => page.getByRole("toolbar", { name: "Home editing" });
  async function edit(page) {
    await page.keyboard.press("Control+Shift+Space");
    await bar(page).waitFor();
    return page.getByRole("button", { name: /^Move Rika/ });
  }

  for (const side of ["left", "middle", "right"]) {
    test(`a saved ${side} draws Rika there, as tall as home, with the tiles still in rows`, async () => {
      const { page, problems, context } = await open({ home: { ...HOME, rika_side: side } });
      assert.equal(await drawnSide(page), side);
      const [left, right] = await tiles(page);
      for (const [index, tile] of right.entries()) assert.equal(tile.top, left[index].top, `row ${index + 1}`);
      const [panel, home] = await page.evaluate(() => [".rika-panel", ".home"].map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); return [box.top, box.bottom]; }));
      assert.ok(panel[1] - panel[0] >= (home[1] - home[0]) * 0.9, `Rika is ${panel[1] - panel[0]}px tall in a ${home[1] - home[0]}px home`);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("Rika stands on the left until it is moved", async () => {
    const { page, context } = await open();
    assert.equal(await drawnSide(page), "left");
    await context.close();
  });

  test("in edit mode Rika, dragged by its handle, snaps to the middle and to the right while held, and Done saves where it was let go", async () => {
    const { page, context, prefs } = await open();
    const handle = await (await edit(page)).boundingBox();
    const home = await page.locator(".home").boundingBox();
    const y = home.y + home.height / 2;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(home.x + home.width * 0.5, y, { steps: 10 });
    await page.waitForFunction(() => document.querySelector("[data-drag-preview]")?.textContent.trim() === "Rika");
    assert.equal(await drawnSide(page), "middle", "still held over the middle");
    await page.mouse.move(home.x + home.width * 0.9, y, { steps: 10 });
    assert.equal(await drawnSide(page), "right", "still held over the right");
    await page.mouse.up();
    await page.locator("[data-drag-preview]").waitFor({ state: "detached" });
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.rika_side, "right");
    assert.equal(await drawnSide(page), "right");
    await context.close();
  });

  test("the arrow keys on Rika's handle move it a place at a time, say where it is, and keep the handle focused", async () => {
    const { page, context, prefs } = await open();
    const handle = await edit(page);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await drawnSide(page), "middle");
    await page.keyboard.press("ArrowRight");
    assert.equal(await drawnSide(page), "right");
    await bar(page).getByRole("status").filter({ hasText: "Rika: right" }).waitFor({ state: "attached" });
    assert.match(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""), /^Move Rika/);
    await page.keyboard.press("ArrowLeft");
    assert.equal(await drawnSide(page), "middle");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.rika_side, "middle");
    await context.close();
  });

  test("with Rika on the left, Tab reaches its field before the widgets", async () => {
    const { page, context } = await open({ home: { ...HOME, rika_side: "left" } });
    const order = await page.evaluate(() => {
      const field = document.querySelector('.rika-panel [aria-label="Ask Rika"]');
      const title = document.querySelector(".board .home-widget h3 button");
      return field.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING ? "field first" : "widgets first";
    });
    assert.equal(order, "field first");
    await context.close();
  });

  /** The edit bar's Rika control: a list of the five places. */
  async function placeRika(page, name) {
    await bar(page).getByRole("combobox", { name: "Rika" }).click();
    await page.getByRole("listbox", { name: "Rika" }).getByRole("option", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("listbox", { name: "Rika" }).waitFor({ state: "detached" });
  }

  test("the Rika control in the edit bar moves Rika right, to the middle and left, says where, and Done saves it", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    assert.deepEqual(await (async () => {
      await bar(page).getByRole("combobox", { name: "Rika" }).click();
      const names = await page.getByRole("listbox", { name: "Rika" }).getByRole("option").allInnerTexts();
      await page.keyboard.press("Escape");
      return names.map((name) => name.split("\n")[0].trim());
    })(), ["Left", "Middle", "Right", "Top", "Floating"]);
    await placeRika(page, "Right");
    assert.equal(await drawnSide(page), "right");
    await bar(page).getByRole("status").filter({ hasText: "Rika: right" }).waitFor({ state: "attached" });
    await placeRika(page, "Middle");
    assert.equal(await drawnSide(page), "middle");
    assert.equal(await bar(page).getByRole("combobox", { name: "Rika" }).innerText(), "Middle");
    await placeRika(page, "Left");
    assert.equal(await drawnSide(page), "left");
    await placeRika(page, "Right");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.rika_side, "right");
    assert.equal(await drawnSide(page), "right");
    await context.close();
  });

  test("in a window too narrow for two columns side by side, Middle is off and says why", async () => {
    const { page, context } = await open({ viewport: { width: 1100, height: 900 } });
    await edit(page);
    await bar(page).getByRole("combobox", { name: "Rika" }).click();
    const middle = page.getByRole("listbox", { name: "Rika" }).getByRole("option", { name: /^Middle/ });
    assert.equal(await middle.getAttribute("aria-disabled"), "true");
    assert.match(await middle.innerText(), /two columns/i);
    await context.close();
  });

  test("in edit mode the whole of Rika's panel drags: labelled drop zones show while it is held, and it lands in the one let go over", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    const panel = await page.locator(".rika-column").boundingBox();
    const home = await page.locator(".home").boundingBox();
    const y = home.y + home.height / 2;
    await page.mouse.move(panel.x + panel.width / 2, panel.y + panel.height / 2);
    await page.mouse.down();
    await page.mouse.move(home.x + home.width * 0.85, y, { steps: 12 });
    const zones = page.locator("[data-drop-zone]");
    await zones.first().waitFor();
    assert.deepEqual(await zones.allInnerTexts(), ["Top", "Left", "Middle", "Right"]);
    assert.equal(await page.locator('[data-drop-zone][data-over="true"]').innerText(), "Right");
    await page.mouse.up();
    await zones.first().waitFor({ state: "detached" });
    assert.equal(await drawnSide(page), "right");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.rika_side, "right");
    await context.close();
  });

  /** Boxes of Rika's panel, the board, its columns and home. */
  const boxes = (page) =>
    page.evaluate(() => {
      const box = (node) => { const { left, right, top, bottom, width, height } = node.getBoundingClientRect(); return { left, right, top, bottom, width, height }; };
      return {
        rika: box(document.querySelector(".rika-column")),
        board: box(document.querySelector(".board")),
        columns: [...document.querySelectorAll(".board .column")].map(box),
        home: box(document.querySelector(".home")),
      };
    });

  /** A synthetic conversation long enough to scroll in a short panel. */
  const LONG = {
    "/rika/history*": {
      items: Array.from({ length: 8 }, (_, index) => [
        { kind: "message", id: index * 2 + 1, role: "user", text: `Question ${index + 1} about the week`, created_at: `2026-11-02T11:0${index}:00Z` },
        { kind: "message", id: index * 2 + 2, role: "rika", text: `Answer ${index + 1}: three things are due, the first on Tuesday.`, tier: "standard", status: "done", reply_to: index * 2 + 1, created_at: `2026-11-02T11:0${index}:04Z` },
      ]).flat(),
      has_more: false, next_before: null,
    },
  };
  /** The conversation's scroller, its last entry and the field, as boxes. */
  const conversation = (page) =>
    page.evaluate(() => {
      const box = (node) => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom }; };
      const panel = document.querySelector(".rika-panel");
      const list = panel.querySelector('[aria-label="Conversation"] ol');
      return { scroller: box(panel.querySelector(".scroll")), last: box(list.lastElementChild), entries: list.children.length, field: box(panel.querySelector(".rika-field")) };
    });

  test("on top, Rika stands above the widgets as wide as they are, short, the two columns still side by side under it", async () => {
    const { page, problems, context } = await open({ home: { ...HOME, rika_side: "top" }, routes: LONG });
    const { rika, board, columns, home } = await boxes(page);
    assert.ok(rika.bottom <= board.top + 1, "Rika is above the board");
    assert.ok(Math.abs(rika.left - board.left) <= 2 && Math.abs(rika.right - board.right) <= 6, "as wide as the board");
    assert.ok(rika.height >= 220 && rika.height <= 400, `Rika is ${rika.height}px tall in a ${home.height}px home`);
    assert.equal(Math.round(columns[0].top), Math.round(columns[1].top), "the columns stand side by side");
    await page.waitForFunction(() => document.querySelectorAll('.rika-panel [aria-label="Conversation"] ol > *').length >= 16);
    await page.waitForTimeout(300);
    // One band: the latest entry whole at the foot of the conversation, the field right under it.
    const { scroller, last, field } = await conversation(page);
    assert.ok(last.bottom <= scroller.bottom + 1 && last.top >= scroller.top - 1, `the latest entry ${JSON.stringify(last)} is cut by ${JSON.stringify(scroller)}`);
    assert.ok(field.top >= scroller.bottom - 1 && field.top - scroller.bottom <= 40, "the field sits right under the conversation");
    // Edit mode adds a handle row: the latest entry stays whole.
    await page.keyboard.press("Control+Shift+Space");
    await page.getByRole("toolbar", { name: "Home editing" }).waitFor();
    await page.waitForTimeout(300);
    const editing = await conversation(page);
    assert.ok(editing.last.bottom <= editing.scroller.bottom + 1, "the latest entry stays whole in edit mode");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const side of ["top", "left"]) {
    test(`in edit mode with Rika ${side === "top" ? "on top" : "on the left"}, the edit bar covers none of the widgets`, async () => {
      const { page, context } = await open({ home: { ...HOME, rika_side: side } });
      await edit(page);
      const [bar, board] = await Promise.all([page.getByRole("toolbar", { name: "Home editing" }).boundingBox(), page.locator(".board").boundingBox()]);
      assert.ok(board.y + board.height <= bar.y + 1, `the board ends at ${board.y + board.height}, the bar starts at ${bar.y}`);
      await context.close();
    });
  }

  test("held over the band along home's top, Rika lands on top; the control puts it there and floating too, and Done saves it", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    const panel = await page.locator(".rika-column").boundingBox();
    const home = await page.locator(".home").boundingBox();
    await page.mouse.move(panel.x + panel.width / 2, panel.y + panel.height / 2);
    await page.mouse.down();
    await page.mouse.move(home.x + home.width * 0.6, home.y + home.height * 0.08, { steps: 12 });
    assert.equal(await page.locator('[data-drop-zone][data-over="true"]').innerText(), "Top");
    await page.mouse.up();
    const { rika, board } = await boxes(page);
    assert.ok(rika.bottom <= board.top + 1, "Rika is above the board");
    await placeRika(page, "Floating");
    await page.locator(".rika-column.floating").waitFor();
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.rika_side, "floating");
    await context.close();
  });

  test("floating, Rika is a window over home that drags by its title bar, moves 16px an arrow key, stays inside home, and keeps its place", async () => {
    const { page, problems, context, prefs } = await open({ home: { ...HOME, rika_side: "floating", rika_float: "200,100,400,500" } });
    const window = page.locator(".rika-column.floating");
    const place = async () => {
      const [box, home] = await Promise.all([window.boundingBox(), page.locator(".home").boundingBox()]);
      return { x: Math.round(box.x - home.x), y: Math.round(box.y - home.y), w: Math.round(box.width), h: Math.round(box.height), home };
    };
    assert.deepEqual(await place().then(({ x, y, w, h }) => [x, y, w, h]), [200, 100, 400, 500]);
    // The board takes the whole width under it.
    const { board, home } = await boxes(page);
    assert.ok(board.width >= home.width - 60, "the board spans home");
    const title = page.locator(".rika-column.floating .rika-panel > .home-widget > header");
    const grip = await title.boundingBox();
    await page.mouse.move(grip.x + 60, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + 60 - 100, grip.y + grip.height / 2 + 50, { steps: 8 });
    await page.mouse.up();
    assert.deepEqual(await place().then(({ x, y }) => [x, y]), [100, 150]);
    await saved(() => prefs.ui.home.rika_float === "100,150,400,500", () => prefs.ui.home.rika_float);
    const handle = page.getByRole("button", { name: /^Move Rika/ });
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    assert.deepEqual(await place().then(({ x, y }) => [x, y]), [116, 166]);
    await saved(() => prefs.ui.home.rika_float === "116,166,400,500", () => prefs.ui.home.rika_float);
    // Escape leaves it open.
    await page.keyboard.press("Escape");
    assert.ok(await window.isVisible());
    // Dragged far past home's corner, it stops at the edge.
    const again = await title.boundingBox();
    await page.mouse.move(again.x + 60, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + 3000, again.y + 3000, { steps: 6 });
    await page.mouse.up();
    const end = await place();
    assert.ok(end.x + end.w <= Math.round(end.home.width) + 1 && end.y + end.h <= Math.round(end.home.height) + 1, `the window ends at ${end.x + end.w},${end.y + end.h}`);
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const side of ["top", "floating"]) {
    test(`on a phone a ${side} Rika stacks above the widgets like the others, with no sideways scroll`, async () => {
      const { page, context } = await open({ viewport: { width: 390, height: 844 }, home: { ...HOME, rika_side: side, rika_float: "900,600,400,500" } });
      const { rika, board } = await boxes(page);
      assert.ok(rika.bottom <= board.top + 1 && rika.left >= 0 && rika.right <= 390, `Rika at ${JSON.stringify(rika)}`);
      assert.equal(await page.locator(".rika-column").evaluate((node) => getComputedStyle(node).position), "static");
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(scroll <= client, `the page is ${scroll}px wide in a ${client}px window`);
      await context.close();
    });
  }
});

describe("small tiles", () => {
  /** A tile's box and whether anything it draws leaves it. */
  const tile = (page, id) =>
    page.evaluate((id) => {
      const slot = document.querySelector(`.board [data-widget="${id}"]`);
      const box = slot.getBoundingClientRect();
      const spills = [...slot.querySelectorAll("svg, p, h3, button")].some((node) => {
        const inner = node.getBoundingClientRect();
        return inner.width && (inner.right > box.right + 1 || inner.bottom > box.bottom + 1);
      });
      return { top: Math.round(box.top), left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width), height: Math.round(box.height), spills };
    }, id);

  test("Clock and Focus next to each other in a column share a row as two squares, each holding all it draws", async () => {
    const { page, problems, context } = await open({ home: { ...HOME, columns: [["goals", "week"], ["pipeline", "clock", "focus"]] } });
    await widget(page, "Focus").getByRole("button", { name: "Start" }).waitFor();
    const [wide, clock, focus] = [await tile(page, "pipeline"), await tile(page, "clock"), await tile(page, "focus")];
    assert.equal(clock.top, focus.top, "Clock and Focus are not on one row");
    assert.equal(focus.left - clock.right, 20, "the gutter between them");
    assert.equal(focus.right, wide.right);
    assert.ok(Math.abs(clock.width - focus.width) <= 1 && Math.abs(clock.width - clock.height) <= 12, `Clock is ${clock.width}×${clock.height}, Focus ${focus.width}×${focus.height}`);
    assert.equal(clock.height, wide.height, "a small tile is as tall as a wide one");
    assert.deepEqual([clock.spills, focus.spills], [false, false], "something leaves its tile");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a small tile with no small neighbour takes the whole row", async () => {
    const { page, context } = await open();
    const [wide, clock] = [await tile(page, "pipeline"), await tile(page, "clock")];
    assert.equal(clock.width, wide.width);
    await context.close();
  });

  test("on a phone small tiles do not pair up: each takes its row and holds all it draws", async () => {
    const { page, context } = await open({ viewport: { width: 390, height: 844 }, home: { ...HOME, columns: [["goals", "week"], ["pipeline", "clock", "focus"]] } });
    await widget(page, "Focus").getByRole("button", { name: "Start" }).waitFor();
    const [wide, clock, focus] = [await tile(page, "pipeline"), await tile(page, "clock"), await tile(page, "focus")];
    assert.deepEqual([clock.width, focus.width], [wide.width, wide.width]);
    assert.ok(focus.top > clock.top);
    assert.deepEqual([clock.spills, focus.spills], [false, false], "something leaves its tile");
    await context.close();
  });
});

describe("a chat start", () => {
  const EMPTY = { "/rika/history*": { items: [], has_more: false, next_before: null } };
  const asking = (question) => (page) => page.getByRole("heading", { level: 1, name: question });
  const board = (page) => page.getByRole("region", { name: "Home widgets" });

  test("a Learn with Rika home opens on its question, one large field and its prompts, with no widgets", async () => {
    const { page, problems, context } = await open({ home: { ...HOME, start: "chat", template: "learn-chat" }, routes: EMPTY, ready: asking("What do you want to learn?") });
    assert.equal(await board(page).count(), 0);
    const chat = page.getByRole("region", { name: "Rika" });
    for (const prompt of ["Teach me eigenvalues", "Quiz me on chapter 7", "Flashcards from my notes"]) await chat.getByRole("button", { name: prompt }).waitFor();
    const [title, field] = await Promise.all([asking("What do you want to learn?")(page).boundingBox(), chat.locator(".rika-field").filter({ has: page.getByRole("textbox", { name: "Ask Rika" }) }).boundingBox()]);
    assert.ok(field.y > title.y, "the field sits under the question");
    assert.ok(field.width >= 600, `the composer is ${field.width}px wide`);
    const [font, titleFont] = await asking("What do you want to learn?")(page).evaluate((node) => {
      const probe = document.body.appendChild(Object.assign(document.createElement("span"), { style: "font-family: var(--font-title)" }));
      const fonts = [getComputedStyle(node).fontFamily, getComputedStyle(probe).fontFamily];
      probe.remove();
      return fonts;
    });
    assert.equal(font, titleFont, "the question is set in the title font");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a prompt pressed is sent to Rika, and the conversation takes the question's place with the field at its foot", async () => {
    const { page, context } = await open({ home: { ...HOME, start: "chat", template: "learn-chat" }, routes: EMPTY, ready: asking("What do you want to learn?") });
    const sent = [];
    await context.route("**/api/rika/messages", async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({ json: { conversation_id: 1, message_id: 901 } });
    });
    await page.getByRole("button", { name: "Teach me eigenvalues" }).click();
    const chat = page.getByRole("region", { name: "Rika" });
    await chat.getByRole("region", { name: "Conversation" }).getByText("Teach me eigenvalues").waitFor();
    assert.deepEqual(sent.map((body) => body.text), ["Teach me eigenvalues"]);
    assert.equal(await asking("What do you want to learn?")(page).count(), 0);
    const [said, field] = await Promise.all([chat.getByRole("region", { name: "Conversation" }).boundingBox(), chat.getByRole("textbox", { name: "Ask Rika" }).boundingBox()]);
    assert.ok(field.y >= said.y + said.height - 1, "the field is below the conversation");
    assert.equal(await board(page).count(), 0, "the widgets stay hidden");
    await context.close();
  });

  test("Widgets brings the board in beside Rika's panel and takes it out again; Ctrl + J focuses the chat's field", async () => {
    const { page, context } = await open({ home: { ...HOME, start: "chat", template: "learn-chat" }, routes: EMPTY, ready: asking("What do you want to learn?") });
    await page.keyboard.press("Control+j");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Ask Rika");
    const toggle = page.getByRole("button", { name: "Widgets" });
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    await toggle.click();
    await widget(page, "Applications").waitFor();
    await page.locator(".rika-panel").waitFor();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await toggle.click();
    await asking("What do you want to learn?")(page).waitFor();
    assert.equal(await board(page).count(), 0);
    await context.close();
  });

  test("a template that is not a chat one asks what you want to do", async () => {
    const { page, context } = await open({ home: { ...HOME, start: "chat", template: "planner" }, routes: EMPTY, ready: asking("What do you want to do?") });
    await page.getByRole("button", { name: "Plan my day" }).waitFor();
    await context.close();
  });

  test("edit mode always shows the board, and Opens on sets the start Done saves", async () => {
    const { page, context, prefs } = await open({ routes: EMPTY });
    await page.keyboard.press("Control+Shift+Space");
    const bar = page.getByRole("toolbar", { name: "Home editing" });
    await bar.getByRole("group", { name: "Opens on" }).getByRole("button", { name: "Chat" }).click();
    assert.ok(await board(page).isVisible(), "the board stays while editing");
    await bar.getByRole("button", { name: "Done" }).click();
    await bar.waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.start, "chat");
    await asking("What do you want to do?")(page).waitFor();
    await page.keyboard.press("Control+Shift+Space");
    await board(page).waitFor();
    await bar.getByRole("group", { name: "Opens on" }).getByRole("button", { name: "Widgets" }).click();
    await bar.getByRole("button", { name: "Done" }).click();
    await bar.waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.start, "widgets");
    await widget(page, "Applications").waitFor();
    await context.close();
  });

  test("on a phone the chat start does not scroll sideways", async () => {
    const { page, context } = await open({ viewport: { width: 390, height: 844 }, home: { ...HOME, start: "chat", template: "learn-chat" }, routes: EMPTY, ready: asking("What do you want to learn?") });
    await page.getByRole("button", { name: "Flashcards from my notes" }).waitFor();
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client, `the page is ${scroll}px wide in a ${client}px window`);
    await context.close();
  });

  test("a long conversation scrolls as the whole chat, not as a box in its column", async () => {
    const LONG = {
      "/rika/history*": {
        items: Array.from({ length: 12 }, (_, index) => [
          { kind: "message", id: index * 2 + 1, role: "user", text: `Question ${index + 1} about the week`, created_at: `2026-11-02T11:${String(index).padStart(2, "0")}:00Z` },
          { kind: "message", id: index * 2 + 2, role: "rika", text: `Answer ${index + 1}: three things are due, the first on Tuesday.`, tier: "standard", status: "done", reply_to: index * 2 + 1, created_at: `2026-11-02T11:${String(index).padStart(2, "0")}:04Z` },
        ]).flat(),
        has_more: false, next_before: null,
      },
    };
    const { page, problems, context } = await open({ home: { ...HOME, start: "chat", template: "learn-chat" }, routes: LONG, ready: (page) => page.getByText("Answer 12: three things are due").first() });
    const chat = page.getByRole("region", { name: "Rika" });
    const [start, said, field] = await Promise.all([chat.boundingBox(), chat.getByRole("region", { name: "Conversation" }).boundingBox(), chat.locator(".foot").boundingBox()]);
    const scroller = await chat.locator(".scroll").evaluate((node) => { const { left, right } = node.getBoundingClientRect(); return { left, right, scrolls: node.scrollHeight > node.clientHeight + 1, top: node.scrollTop }; });
    assert.ok(scroller.scrolls, "the synthetic conversation is long enough to scroll");
    assert.ok(scroller.left <= start.x + 1 && scroller.right >= start.x + start.width - 1, `the scroller ${JSON.stringify(scroller)} is narrower than the chat ${JSON.stringify(start)}`);
    assert.ok(said.width <= 46 * 16 + 1 && Math.abs(said.x - field.x) <= 2 && Math.abs(said.width - field.width) <= 2, `the conversation ${JSON.stringify(said)} leaves the field's column ${JSON.stringify(field)}`);
    // The wheel over the empty margin left of the column scrolls the conversation.
    await page.mouse.move(start.x + 20, start.y + start.height / 2);
    await page.mouse.wheel(0, -400);
    await page.waitForFunction((top) => document.querySelector('[aria-label="Rika"] .scroll').scrollTop < top - 100, scroller.top);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("a chat start's look, what follows the first message and the way to the widgets", () => {
  const EMPTY = { "/rika/history*": { items: [], has_more: false, next_before: null } };
  const LEARN = { ...HOME, start: "chat", template: "learn-chat" };
  const QUESTION = "What do you want to learn?";
  const PROMPTS = ["Teach me eigenvalues", "Quiz me on chapter 7", "Flashcards from my notes", "Explain my last mistake"];
  const asking = (page) => page.getByRole("heading", { level: 1, name: QUESTION });
  const chat = (page) => page.getByRole("region", { name: "Rika" });
  /** Rika's field: a textbox, or the prompts' combobox on the command line. */
  const field = (page) => chat(page).getByLabel("Ask Rika", { exact: true });
  const board = (page) => page.getByRole("region", { name: "Home widgets" });
  /** Messages sent to Rika, answered at once. */
  async function sending(context) {
    const sent = [];
    await context.route("**/api/rika/messages", async (route) => {
      sent.push(route.request().postDataJSON().text);
      await route.fulfill({ json: { conversation_id: 1, message_id: 901 } });
    });
    return sent;
  }
  const opened = (home, options = {}) => open({ home: { ...LEARN, ...home }, routes: EMPTY, ready: asking, ...options });

  test("composer: the greeting above, the field pinned at the page's foot, the prompts small cards just above it", async () => {
    const { page, problems, context } = await opened({ chat_look: "composer" });
    const [title, input] = await Promise.all([asking(page).boundingBox(), chat(page).locator(".rika-field").boundingBox()]);
    assert.ok(title.y + title.height < input.y - 100, `the greeting ends at ${title.y + title.height}px, above the cards`);
    assert.ok(input.y + input.height >= DESKTOP.height - 90, `the field ends ${DESKTOP.height - input.y - input.height}px above the foot`);
    for (const prompt of PROMPTS) {
      const card = await chat(page).getByRole("button", { name: prompt }).boundingBox();
      assert.ok(card.y + card.height <= input.y && card.y >= input.y - 160, `${prompt} sits just above the field`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("rail: the question centred, and a thin rail of Today and Up next at its right", async () => {
    const { page, problems, context } = await opened({ chat_look: "rail" });
    const rail = page.getByRole("complementary", { name: "Today and up next" });
    await rail.getByRole("region", { name: "Today", exact: true }).waitFor();
    await rail.getByRole("region", { name: "Up next", exact: true }).waitFor();
    const [input, side] = await Promise.all([field(page).boundingBox(), rail.boundingBox()]);
    assert.ok(side.x >= input.x + input.width, "the rail is right of the field");
    assert.ok(side.width <= 340, `the rail is ${side.width}px wide`);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("cards: the question over four prompt cards two by two, each with its line, the field under them; a card asks", async () => {
    const { page, problems, context } = await opened({ chat_look: "cards" });
    const sent = await sending(context);
    const cards = await Promise.all(PROMPTS.map((prompt) => chat(page).getByRole("button", { name: prompt }).boundingBox()));
    assert.match(await chat(page).getByRole("button", { name: PROMPTS[0] }).innerText(), /A short lesson with worked examples/);
    assert.equal(Math.round(cards[0].y), Math.round(cards[1].y), "two side by side");
    assert.equal(Math.round(cards[0].x), Math.round(cards[2].x), "two rows");
    assert.ok(cards[2].y > cards[0].y + cards[0].height - 1);
    assert.ok(cards[0].width >= 240, `a card is ${cards[0].width}px wide`);
    const input = await field(page).boundingBox();
    assert.ok(input.y > cards[3].y + cards[3].height, "the field is under the cards");
    await chat(page).getByRole("button", { name: PROMPTS[2] }).click();
    await saved(() => sent.length === 1, () => sent);
    assert.deepEqual(sent, [PROMPTS[2]]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("command: one rika › line in mono and no title; the arrows choose a prompt from the list and Enter asks it", async () => {
    const { page, problems, context } = await opened({ chat_look: "command" }, { ready: (page) => page.getByRole("listbox", { name: "Prompts" }) });
    const sent = await sending(context);
    const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
    assert.ok(!heading || heading.width <= 1, "no title is shown");
    assert.match(await chat(page).locator(".command-line").innerText(), /^rika ›/);
    assert.match(await field(page).evaluate((node) => getComputedStyle(node).fontFamily), /mono/i);
    const options = page.getByRole("listbox", { name: "Prompts" }).getByRole("option");
    assert.deepEqual(await options.allInnerTexts(), PROMPTS);
    await field(page).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    assert.equal(await options.nth(1).getAttribute("aria-selected"), "true");
    assert.equal(await field(page).getAttribute("aria-activedescendant"), await options.nth(1).getAttribute("id"));
    await page.keyboard.press("Enter");
    await saved(() => sent.length === 1, () => sent);
    assert.deepEqual(sent, [PROMPTS[1]]);
    await chat(page).getByRole("region", { name: "Conversation" }).getByText(PROMPTS[1]).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("after the first message, widgets: home turns to its board with Rika's panel carrying the conversation", async () => {
    const { page, context } = await opened({ chat_after: "widgets" });
    await sending(context);
    await field(page).fill("Teach me limits");
    await page.keyboard.press("Enter");
    await widget(page, "Applications").waitFor();
    await page.locator(".rika-panel").getByRole("region", { name: "Conversation" }).getByText("Teach me limits").waitFor();
    assert.equal(await asking(page).count(), 0);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".rika-panel") && document.activeElement.getAttribute("aria-label")), "Ask Rika");
    await context.close();
  });

  test("after the first message, rail: the conversation stays centred and the widgets join as a narrow rail", async () => {
    const { page, context } = await opened({ chat_after: "rail" });
    await sending(context);
    assert.equal(await page.getByRole("complementary", { name: "Widgets" }).count(), 0);
    await chat(page).getByRole("button", { name: PROMPTS[0] }).click();
    const rail = page.getByRole("complementary", { name: "Widgets" });
    await rail.getByRole("region", { name: "Applications", exact: true }).waitFor();
    await chat(page).getByRole("region", { name: "Conversation" }).getByText(PROMPTS[0]).waitFor();
    const [said, side] = await Promise.all([chat(page).getByRole("region", { name: "Conversation" }).boundingBox(), rail.boundingBox()]);
    assert.ok(side.x >= said.x + said.width && side.width <= 360, `the rail is ${side.width}px wide at ${side.x}`);
    assert.equal(await board(page).count(), 0);
    await context.close();
  });

  test("widgets below: no Widgets button; the board sits under the question and scrolling reaches it", async () => {
    const { page, context } = await opened({ chat_widgets: "below" });
    assert.equal(await page.getByRole("button", { name: "Widgets" }).count(), 0);
    const first = await board(page).boundingBox();
    assert.ok(first.y >= DESKTOP.height * 0.7, `the board starts ${first.y}px down`);
    const top = await page.locator(".home").boundingBox();
    await page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
    await page.mouse.wheel(0, first.y - top.y);
    await page.waitForFunction((by) => Math.abs(document.querySelector(".home").scrollTop - by) < 2, Math.round(first.y - top.y));
    const [title, tile, home] = await Promise.all([asking(page).boundingBox(), widget(page, "Applications").boundingBox(), page.locator(".home").boundingBox()]);
    assert.ok(tile.y >= home.y && tile.y < DESKTOP.height / 2, `the board's tiles start at ${tile.y}`);
    assert.ok(title.y + title.height < home.y, "the question scrolled away above");
    await context.close();
  });

  test("widgets by key: no button; Alt + W brings the board in and takes it out", async () => {
    const { page, context } = await opened({ chat_widgets: "key" });
    assert.equal(await page.getByRole("button", { name: "Widgets" }).count(), 0);
    await page.keyboard.press("Alt+w");
    await widget(page, "Applications").waitFor();
    await page.keyboard.press("Alt+w");
    await asking(page).waitFor();
    assert.equal(await board(page).count(), 0);
    await context.close();
  });

  test("the Widgets button names its key", async () => {
    const { page, context } = await opened({});
    assert.match((await page.getByRole("button", { name: "Widgets" }).getAttribute("title")) ?? "", /Alt \+ W/);
    await context.close();
  });

  test("in edit mode, with Opens on Chat, Chat start holds the three choices; Escape closes it and Done saves them", async () => {
    const { page, context, prefs } = await open({ routes: EMPTY });
    await page.keyboard.press("Control+Shift+Space");
    const bar = page.getByRole("toolbar", { name: "Home editing" });
    const trigger = bar.getByRole("button", { name: "Chat start" });
    assert.equal(await trigger.count(), 0, "only for a chat start");
    await bar.getByRole("group", { name: "Opens on" }).getByRole("button", { name: "Chat" }).click();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Chat start" });
    await dialog.getByRole("combobox", { name: "Look" }).click();
    assert.deepEqual((await page.getByRole("listbox", { name: "Look" }).getByRole("option").allInnerTexts()).map((text) => text.split("\n")[0].trim()),
      ["Centred", "Field at the foot", "With a rail", "Prompt cards", "Command line"]);
    await page.getByRole("listbox", { name: "Look" }).getByRole("option", { name: "Prompt cards" }).click();
    await dialog.getByRole("group", { name: "After first message" }).getByRole("button", { name: "Rail" }).click();
    await dialog.getByRole("group", { name: "Widgets" }).getByRole("button", { name: "Below" }).click();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Chat start");
    await bar.getByRole("button", { name: "Done" }).click();
    await bar.waitFor({ state: "detached" });
    assert.deepEqual([prefs.ui.home.start, prefs.ui.home.chat_look, prefs.ui.home.chat_after, prefs.ui.home.chat_widgets], ["chat", "cards", "rail", "below"]);
    await page.getByRole("heading", { level: 1, name: "What do you want to do?" }).waitFor();
    await context.close();
  });

  for (const look of ["centred", "composer", "rail", "cards", "command"]) {
    test(`on a phone the ${look} look does not scroll sideways`, async () => {
      const { page, context } = await opened({ chat_look: look }, { viewport: { width: 390, height: 844 }, ready: (page) => field(page) });
      await field(page).waitFor();
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(scroll <= client, `the page is ${scroll}px wide in a ${client}px window`);
      await context.close();
    });
  }

  test("on a phone the field holds its Model and Thinking chips, and Brain dump has a line of its own under it", async () => {
    const { page, context } = await opened({}, { viewport: { width: 390, height: 844 }, ready: (page) => chat(page).getByRole("combobox", { name: "Model" }) });
    const boxes = await chat(page).locator(".rika-compose").evaluate((compose) => {
      const box = (node) => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom }; };
      return { field: box(compose.querySelector(".rika-field")), chips: [...compose.querySelectorAll(".chip")].map(box), dump: compose.querySelector(".dump") && box(compose.querySelector(".dump")) };
    });
    assert.equal(boxes.chips.length, 2);
    for (const chip of boxes.chips)
      assert.ok(chip.left >= boxes.field.left && chip.right <= boxes.field.right + 0.5 && chip.bottom <= boxes.field.bottom + 0.5, `a chip ${JSON.stringify(chip)} spills from ${JSON.stringify(boxes.field)}`);
    assert.ok(boxes.dump, "Brain dump shows");
    assert.ok(boxes.dump.top >= boxes.field.bottom - 0.5, "Brain dump is under the field");
    await context.close();
  });

  for (const look of ["centred", "cards", "command", "composer"]) {
    test(`the ${look} look's field is one surface: no fill or edge inside it`, async () => {
      const { page, context } = await opened({ chat_look: look }, { ready: (page) => field(page) });
      await field(page).focus();
      const [fill, edge, shadow] = await field(page).evaluate((input) => { const style = getComputedStyle(input); return [style.backgroundColor, style.borderTopWidth, style.boxShadow]; });
      assert.deepEqual([fill, edge, shadow], ["rgba(0, 0, 0, 0)", "0px", "none"]);
      await context.close();
    });
  }

  test("composer: the greeting stays one block of at most two lines, centred in the room above the prompt cards", async () => {
    const { page, context } = await opened({ chat_look: "composer" });
    const { lines, above, below } = await chat(page).evaluate((section) => {
      const main = section.querySelector(".main");
      const title = section.querySelector("h1");
      const first = section.querySelector(".brief") ?? title;
      const cards = section.querySelector(".small-cards");
      const style = getComputedStyle(title);
      return {
        lines: Math.round(title.getBoundingClientRect().height / (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2)),
        above: first.getBoundingClientRect().top - main.getBoundingClientRect().top - parseFloat(getComputedStyle(main).paddingTop),
        below: cards.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
      };
    });
    assert.ok(lines <= 2, `the greeting takes ${lines} lines`);
    assert.ok(Math.abs(above - below) <= 48, `${above}px above the greeting, ${below}px under it`);
    await context.close();
  });
});

describe("edit mode's options", () => {
  const bar = (page) => page.getByRole("toolbar", { name: "Home editing" });
  async function edit(page) {
    await page.keyboard.press("Control+Shift+Space");
    await bar(page).waitFor();
  }
  const box = (page, id) => page.locator(`.board [data-widget="${id}"]`).evaluate((node) => { const b = node.getBoundingClientRect(); return { top: Math.round(b.top), left: Math.round(b.left), width: Math.round(b.width) }; });
  const slots = (page) => page.locator(".board [data-widget]").evaluateAll((nodes) => nodes.map((node) => node.dataset.widget));
  const tools = (page, name) => page.getByRole("toolbar", { name: `${name} options` });
  const opensOn = (page) => bar(page).getByRole("group", { name: "Opens on" });
  const drawnSide = (page) => page.locator(".home").getAttribute("data-rika");
  async function placeRika(page, name) {
    await bar(page).getByRole("combobox", { name: "Rika" }).click();
    await page.getByRole("listbox", { name: "Rika" }).getByRole("option", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("listbox", { name: "Rika" }).waitFor({ state: "detached" });
  }

  test("Layout sets spacing, frames and corners, shows them at once, and Done saves them", async () => {
    const { page, problems, context, prefs } = await open();
    await edit(page);
    const gap = () => page.locator(".board .column").first().evaluate((node) => parseFloat(getComputedStyle(node).rowGap));
    const before = await gap();
    await bar(page).getByRole("button", { name: "Layout" }).click();
    const layout = page.getByRole("dialog", { name: "Layout" });
    // Rika's place is the bar's own control, so Layout holds the look and Reset home only.
    assert.deepEqual(await layout.getByRole("group").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))), ["Spacing", "Frames", "Corners"]);
    await layout.getByRole("group", { name: "Spacing" }).getByRole("button", { name: "Spacious" }).click();
    await layout.getByRole("group", { name: "Frames" }).getByRole("button", { name: "Outline" }).click();
    await layout.getByRole("group", { name: "Corners" }).getByRole("button", { name: "Square" }).click();
    assert.ok((await gap()) > before, "spacious spreads the widgets further apart");
    assert.deepEqual(await page.locator(".home").evaluate((node) => [node.dataset.density, node.dataset.frame, node.dataset.corners]), ["spacious", "outline", "square"]);
    await page.keyboard.press("Escape");
    await layout.waitFor({ state: "hidden" });
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual([prefs.ui.home.density, prefs.ui.home.frame, prefs.ui.home.corners], ["spacious", "outline", "square"]);
    assert.equal(await page.locator(".home").getAttribute("data-frame"), "outline");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Panels and Outline frame a widget without a colour as a tile", async () => {
    const { page, context } = await open({ home: { ...HOME, tones: [] } });
    await edit(page);
    const tiled = () => page.locator('.board [data-widget="goals"]').evaluate((node) => [node.classList.contains("tile"), getComputedStyle(node).paddingTop]);
    assert.deepEqual(await tiled(), [false, "0px"], "an open widget without a colour is no tile");
    await bar(page).getByRole("button", { name: "Layout" }).click();
    await page.getByRole("dialog", { name: "Layout" }).getByRole("group", { name: "Frames" }).getByRole("button", { name: "Panels" }).click();
    const [tile, padding] = await tiled();
    assert.ok(tile && parseFloat(padding) > 0, "a panel frames it");
    await context.close();
  });

  test("a widget's width button halves it, two halves in a column share a row, and Done saves the widths", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    assert.notEqual((await box(page, "goals")).top, (await box(page, "week")).top);
    await tools(page, "Goals").getByRole("button", { name: "Half width" }).click();
    await tools(page, "This week").getByRole("button", { name: "Half width" }).click();
    const [goals, week] = [await box(page, "goals"), await box(page, "week")];
    assert.equal(goals.top, week.top, "two halves share a row");
    assert.ok(Math.abs(goals.width - week.width) <= 1);
    assert.equal(await tools(page, "Goals").getByRole("button", { name: "Full width" }).count(), 1, "the button now offers the way back");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual(prefs.ui.home.spans, ["goals:1", "week:1"]);
    await context.close();
  });

  test("a widget's colour is picked from its own toolbar", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    await tools(page, "Goals").getByRole("button", { name: "Colour" }).click();
    await page.getByRole("dialog", { name: "Goals colour" }).getByRole("button", { name: "Colour 5" }).click();
    assert.equal(await page.locator('.board [data-widget="goals"]').evaluate((node) => node.style.getPropertyValue("--tone")), "var(--c5)");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.ok(prefs.ui.home.tones.includes("goals:c5"));
    await context.close();
  });

  test("Undo, or Ctrl Z, steps back through the edits one at a time, and Redo, or Ctrl Shift Z, forward", async () => {
    const { page, context } = await open();
    await edit(page);
    const start = await slots(page);
    await tools(page, "Goals").getByRole("button", { name: "Remove Goals" }).click();
    await tools(page, "This week").getByRole("button", { name: "Remove This week" }).click();
    assert.deepEqual(await slots(page), start.filter((id) => id !== "goals" && id !== "week"));
    await bar(page).getByRole("button", { name: "Undo" }).click();
    assert.deepEqual(await slots(page), start.filter((id) => id !== "goals"));
    await page.keyboard.press("Control+z");
    assert.deepEqual(await slots(page), start);
    assert.equal(await bar(page).getByRole("button", { name: "Undo" }).isDisabled(), true, "nothing left to undo");
    await page.keyboard.press("Control+Shift+z");
    assert.deepEqual(await slots(page), start.filter((id) => id !== "goals"));
    await bar(page).getByRole("button", { name: "Redo" }).click();
    assert.deepEqual(await slots(page), start.filter((id) => id !== "goals" && id !== "week"));
    assert.equal(await bar(page).getByRole("button", { name: "Redo" }).isDisabled(), true, "nothing left to redo");
    await context.close();
  });

  test("Undo takes back where Rika stands, what home opens on and Hide Rika too", async () => {
    const { page, context, prefs } = await open();
    await edit(page);
    await placeRika(page, "Right");
    assert.equal(await drawnSide(page), "right");
    await opensOn(page).getByRole("button", { name: "Chat" }).click();
    await bar(page).getByRole("button", { name: "Hide Rika" }).click();
    await page.locator(".rika-panel").waitFor({ state: "detached" });
    const undo = bar(page).getByRole("button", { name: "Undo" });
    await undo.click();
    await page.locator(".rika-panel").waitFor();
    await undo.click();
    assert.equal(await opensOn(page).getByRole("button", { name: "Widgets" }).getAttribute("aria-pressed"), "true");
    await undo.click();
    assert.equal(await drawnSide(page), "left");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual([prefs.ui.home.rika_side, prefs.ui.home.start, prefs.ui.home.hidden.includes("rika")], ["left", "widgets", false]);
    await context.close();
  });

  test("Reset home puts back the home a new workspace starts with, and Undo brings this one back", async () => {
    const { page, context } = await open();
    await edit(page);
    const start = await slots(page);
    await bar(page).getByRole("button", { name: "Layout" }).click();
    await page.getByRole("dialog", { name: "Layout" }).getByRole("button", { name: "Reset home" }).click();
    const reset = await slots(page);
    assert.notDeepEqual(reset, start);
    assert.ok(reset.includes("agenda") && !reset.includes("goals"), `reset home holds ${reset}`);
    assert.equal(await page.locator(".board .slot.toned").count(), 0, "the colours went too");
    await page.keyboard.press("Escape");
    await bar(page).getByRole("button", { name: "Undo" }).click();
    assert.deepEqual(await slots(page), start);
    await context.close();
  });

  test("Cancel puts home back as it was and saves nothing", async () => {
    const { page, context, prefs } = await open();
    const saved = structuredClone(prefs.ui.home);
    const start = await slots(page);
    await edit(page);
    await tools(page, "Goals").getByRole("button", { name: "Remove Goals" }).click();
    await tools(page, "Applications").getByRole("button", { name: "Half width" }).click();
    await placeRika(page, "Right");
    await opensOn(page).getByRole("button", { name: "Chat" }).click();
    await bar(page).getByRole("button", { name: "Cancel" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual(await slots(page), start);
    assert.equal(await drawnSide(page), "left");
    assert.deepEqual(prefs.ui.home, saved);
    await context.close();
  });
});
