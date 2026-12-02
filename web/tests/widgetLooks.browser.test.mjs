// The Widget looks module in a real browser against the disposable synthetic backend
// (`kitty-web --demo`): with it off every home widget draws its default look on the default
// tiles; on, each widget's Style switches its look at once and Layout's Look the tile system,
// Done saves them (`ui.home.looks`, `ui.home.tile`), Cancel and Undo take them back.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/widgetLooks.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";
import { looksFor } from "../src/lib/home/looks/registry.ts";

const DESKTOP = { width: 1568, height: 942 };
const HOME = {
  columns: [["agenda", "note", "focus"], ["next", "goals", "week"]],
  hidden: ["agents", "session", "pipeline", "cards", "clock"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: [],
  heights: [],
};
const TITLES = { agenda: "Today", note: "Quick note", focus: "Focus", next: "Up next", goals: "Goals", week: "This week" };
const DRAWN = Object.keys(TITLES);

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

/** A returning user's home; `ui` is merged into the build's interface preferences. */
async function open({ ui = {}, home = {}, hash = "today", ready = (page) => widget(page, "Up next").waitFor() } = {}) {
  const context = await browser.newContext({ viewport: DESKTOP });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  const prefs = await routeBuild(context, { theme: { base: "kitty" }, ui: { ...ui, home: { ...HOME, ...home } } });
  await context.route("**/api/study/timer", (route) => (route.request().method() === "GET" ? route.fulfill({ json: {
    timer: { revision: 1, status: "idle", phase: "focus", phase_id: null, session_id: null, completed_at: null, completed_phase_id: null, completed_phase: null, deadline_at: null, remaining_seconds: 1500, duration_seconds: 1500 },
    server_now: new Date().toISOString(), settings: { sound: false, notifications: false, focus_seconds: 1500, short_break_seconds: 300 },
  } }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  await ready(page);
  return { page, problems, context, prefs };
}

const widget = (page, name) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name, exact: true });
const bar = (page) => page.getByRole("toolbar", { name: "Home editing" });
const tools = (page, name) => page.getByRole("toolbar", { name: `${name} options` });
const drawn = (page, id) => page.locator(`.board [data-widget="${id}"]`).getAttribute("data-look");
const tile = (page) => page.locator(".home").getAttribute("data-tile");
/** Whether `id` draws the component it shipped as (the Classic look): its frame is lib/HomeWidget.svelte's. */
const classic = (page, id) => page.locator(`.board [data-widget="${id}"] .home-widget > .frame`).count().then((count) => count > 0);
async function edit(page) {
  await page.keyboard.press("Control+Shift+Space");
  await bar(page).waitFor();
}
/** Opens `name`'s Style and returns its list of looks. */
async function style(page, name) {
  await tools(page, name).getByRole("button", { name: "Style" }).click();
  const list = page.getByRole("radiogroup", { name: `${name} style` });
  await list.waitFor();
  return list;
}
async function until(check, what, timeout = 5000) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > timeout) assert.fail(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("the module off", () => {
  test("every widget draws its default look on the default tiles, whatever the build picked", async () => {
    const { page, problems, context } = await open({ home: { looks: ["next:classic", "goals:rings"], tile: "bento" } });
    assert.equal(await tile(page), "standby-glass");
    for (const id of DRAWN) {
      await widget(page, TITLES[id]).waitFor();
      assert.equal(await drawn(page, id), looksFor(id)[0].id, id);
      assert.equal(await classic(page, id), false, `${id} draws its new look, not the one it shipped as`);
      assert.equal(await page.locator(`.board [data-widget="${id}"]`).evaluate((node) => node.classList.contains("tile")), true, `${id} is a tile`);
    }
    // StandBy on glass: round corners, a lit edge and the frost (none on a flat theme).
    const surface = await page.locator('.board [data-widget="next"]').evaluate((node) => {
      const style = getComputedStyle(node);
      return { radius: style.borderTopLeftRadius, edge: style.boxShadow, background: style.backgroundColor };
    });
    assert.equal(surface.radius, "26px");
    assert.notEqual(surface.edge, "none");
    assert.notEqual(surface.background, "rgba(0, 0, 0, 0)");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("edit mode offers no Style and no Look", async () => {
    const { page, context } = await open();
    await edit(page);
    assert.equal(await tools(page, "Up next").getByRole("button", { name: "Style" }).count(), 0);
    await bar(page).getByRole("button", { name: "Layout" }).click();
    const layout = page.getByRole("dialog", { name: "Layout" });
    await layout.waitFor();
    assert.equal(await layout.getByRole("combobox", { name: "Look" }).count(), 0);
    await context.close();
  });

  test("Settings → Modules turns it on", async () => {
    const { page, context, prefs } = await open({ hash: "settings/modules", ready: (page) => page.getByRole("switch", { name: "Widget looks" }).waitFor() });
    const toggle = page.getByRole("switch", { name: "Widget looks" });
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await toggle.click();
    await until(() => prefs.ui.looks?.on === true, "ui.looks.on saved");
    await context.close();
  });
});

describe("the module on", () => {
  const ON = { looks: { on: true } };

  test("a saved look draws; Style lists the widget's looks with the drawn one marked and switches it at once; Done saves ui.home.looks", async () => {
    const { page, problems, context, prefs } = await open({ ui: ON, home: { looks: ["goals:rings"] } });
    assert.equal(await drawn(page, "goals"), "rings");
    assert.equal(await drawn(page, "next"), looksFor("next")[0].id);
    await edit(page);
    const list = await style(page, "Up next");
    const radios = list.getByRole("radio");
    assert.deepEqual(await radios.evaluateAll((nodes) => nodes.map((node) => node.dataset.look)), looksFor("next").map((look) => look.id));
    assert.equal(await list.getByRole("radio", { checked: true }).getAttribute("data-look"), looksFor("next")[0].id);
    await list.locator('[data-look="classic"]').click();
    assert.equal(await drawn(page, "next"), "classic");
    await until(() => classic(page, "next"), "Up next draws its classic component");
    assert.equal(await list.getByRole("radio", { checked: true }).getAttribute("data-look"), "classic");
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual([...prefs.ui.home.looks].sort(), ["goals:rings", "next:classic"]);
    assert.equal(await drawn(page, "next"), "classic");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("picking a widget's default again leaves no entry for it", async () => {
    const { page, context, prefs } = await open({ ui: ON, home: { looks: ["next:classic"] } });
    await edit(page);
    const list = await style(page, "Up next");
    await list.locator(`[data-look="${looksFor("next")[0].id}"]`).click();
    await page.keyboard.press("Escape");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.deepEqual(prefs.ui.home.looks, []);
    await context.close();
  });

  test("from the keyboard: the Style list opens on the drawn look, the arrows draw each look in turn, Escape returns to Style", async () => {
    const { page, context } = await open({ ui: ON });
    await edit(page);
    const trigger = tools(page, "Focus").getByRole("button", { name: "Style" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const list = page.getByRole("radiogroup", { name: "Focus style" });
    await list.waitFor();
    const [first, second] = looksFor("focus");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-look")), first.id);
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-look")), second.id);
    assert.equal(await drawn(page, "focus"), second.id);
    await page.keyboard.press("ArrowUp");
    assert.equal(await drawn(page, "focus"), first.id);
    await page.keyboard.press("End");
    assert.equal(await drawn(page, "focus"), "classic");
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true);
    await context.close();
  });

  test("Undo takes a look back, Cancel drops every pick unsaved", async () => {
    const { page, context, prefs } = await open({ ui: ON });
    await edit(page);
    const list = await style(page, "Goals");
    await list.locator('[data-look="classic"]').click();
    await page.keyboard.press("Escape");
    assert.equal(await drawn(page, "goals"), "classic");
    await page.keyboard.press("Control+z");
    assert.equal(await drawn(page, "goals"), looksFor("goals")[0].id);
    await (await style(page, "Goals")).locator('[data-look="classic"]').click();
    await page.keyboard.press("Escape");
    await bar(page).getByRole("button", { name: "Cancel" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(await drawn(page, "goals"), looksFor("goals")[0].id);
    assert.equal(prefs.ui.home.looks, undefined, "nothing saved");
    await context.close();
  });

  test("Layout's Look switches the tile system at once; Undo takes it back; Done saves ui.home.tile", async () => {
    const { page, problems, context, prefs } = await open({ ui: ON });
    assert.equal(await tile(page), "standby-glass");
    await edit(page);
    const pick = async (label) => {
      await bar(page).getByRole("button", { name: "Layout" }).click();
      const layout = page.getByRole("dialog", { name: "Layout" });
      await layout.getByRole("combobox", { name: "Look" }).click();
      await page.getByRole("listbox", { name: "Look" }).getByRole("option", { name: label, exact: true }).click();
      await page.keyboard.press("Escape");
      await layout.waitFor({ state: "hidden" });
    };
    await pick("Dense bento");
    assert.equal(await tile(page), "bento");
    assert.equal(await page.locator('.board [data-widget="next"]').evaluate((node) => getComputedStyle(node).borderTopLeftRadius), "14px");
    await pick("Classic");
    assert.equal(await tile(page), "classic");
    assert.equal(await page.locator('.board [data-widget="next"]').evaluate((node) => node.classList.contains("tile")), false, "on Classic an open widget without a colour is no tile");
    await page.keyboard.press("Control+z");
    assert.equal(await tile(page), "bento");
    await bar(page).getByRole("button", { name: "Done" }).click();
    await bar(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.tile, "bento");
    assert.equal(await tile(page), "bento");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
