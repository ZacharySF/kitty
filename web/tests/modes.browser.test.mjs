// Modes (home/modes.ts) in a real browser against the disposable synthetic backend
// (`kitty-web --demo`); no private workspace is read. Ctrl + Shift + M shows the modes and
// letting go of Ctrl switches, saving the next mode's home with the one left kept in its
// mode; Escape stays; the top bar's mode chip and Ctrl K switch, add, rename and remove;
// Ctrl + T still opens a tab; a phone never scrolls sideways.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/modes.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
/** Student's hand-made home: no template, widgets and colours placed by hand. */
const HOME = {
  columns: [["goals", "week", "focus"], ["pipeline", "clock"]],
  hidden: ["agents", "session", "agenda", "note", "next"],
  template_offered: true,
  template: "",
  widths: [1, 1],
  rika: 0,
  rika_side: "left",
  start: "widgets",
  tones: ["goals:c3", "week:c3", "focus:c2", "pipeline:c3", "clock:c3"],
  heights: [],
};
/** Career's arrangement (templates.ts `job-search`). */
const CAREER = [["agenda", "next"], ["note"]];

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
const PIPELINE = { columns: { applied: [card, card], oa: [card], interview: [], offer: [] } };
const TIMER = {
  timer: { revision: 1, status: "idle", phase: "focus", phase_id: null, session_id: null, completed_at: null, completed_phase_id: null, completed_phase: null, deadline_at: null, remaining_seconds: 1500, duration_seconds: 1500 },
  server_now: new Date().toISOString(),
  settings: { sound: false, notifications: false, focus_seconds: 1500, short_break_seconds: 300 },
};

/**
 * A returning user on `hash` with Student's hand-made home and `modes` (the defaults when none); `posts` collects every
 * preference saved. `welcomed: false` is a first run (the welcome dialog opens); `settle: false` returns as soon as the
 * top bar is drawn, before home's widgets load.
 */
async function open({ modes, viewport = DESKTOP, hash = "#today", welcomed = true, settle = true } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: welcomed, tutorial_completed: welcomed } } })
      : route.continue(),
  );
  await routeBuild(context, { theme: { base: "kitty" }, ui: { home: HOME, ...(modes ? { modes } : {}) } });
  const fixed = { "/pipeline": PIPELINE, "/study/timer": TIMER, "/calendar?*": { events: [], calendars: [] } };
  for (const [path, json] of Object.entries(fixed))
    await context.route(`**/api${path}`, (route) => (route.request().method() === "GET" ? route.fulfill({ json }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  const posts = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => {
    if (request.url().endsWith("/api/build/preferences")) posts.push(request.postDataJSON());
  });
  await page.goto(new URL(hash, base).href);
  // The chip is in the page on a phone too, where it is hidden.
  await chip(page).waitFor({ state: "attached" });
  if (hash === "#today" && settle) await widget(page, "Applications").waitFor();
  return { page, problems, context, posts };
}

const chip = (page) => page.locator("[data-mode-chip]");
const chipName = async (page) => (await chip(page).locator(".mode-name").innerText()).trim();
const switcher = (page) => page.getByRole("dialog", { name: "Switch mode" });
const centred = (page) => switcher(page).locator('[data-mode-card][aria-current="true"]').getAttribute("aria-label");
const widget = (page, name) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name, exact: true });
/** The last preferences saved that switched modes. */
const lastSwitch = (posts) => posts.findLast((patch) => patch.ui?.modes);
async function saved(ok, what, timeout = 3000) {
  for (const start = Date.now(); !ok(); ) {
    if (Date.now() - start > timeout) assert.fail(`not saved: ${JSON.stringify(what())}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
async function hold(page) {
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
}
async function letGo(page) {
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
}

describe("Ctrl + Shift + M", () => {
  test("shows the modes with the next one centred; letting go of Ctrl switches and saves its home, the hand-made one kept", async () => {
    const { page, problems, context, posts } = await open();
    assert.equal(await chipName(page), "Student");
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor();
    assert.equal(await centred(page), "Work mode");
    assert.equal(await switcher(page).getByRole("status").innerText(), "Work mode");
    assert.equal(await switcher(page).locator("[data-mode-card]").count(), 2);
    // Each card draws its own home: Student's hand-made widgets, Work's template.
    const drawn = await switcher(page).locator("[data-mode-card]").evaluateAll((cards) => cards.map((card) => [...card.querySelectorAll(".widget")].map((node) => node.textContent)));
    assert.ok(drawn[0].includes("Applications") && drawn[0].includes("Goals"), `Student draws ${drawn[0]}`);
    assert.ok(drawn[1].includes("Today") && !drawn[1].includes("Goals"), `Work draws ${drawn[1]}`);
    assert.equal(posts.length, 0, "nothing saved while choosing");
    await letGo(page);
    await switcher(page).waitFor({ state: "detached" });
    await saved(() => lastSwitch(posts), () => posts);
    const patch = lastSwitch(posts);
    assert.equal(patch.ui.modes.current, "work");
    assert.deepEqual(patch.ui.home.columns, CAREER);
    assert.equal(patch.ui.home.template, "job-search");
    const student = patch.ui.modes.list.find((mode) => mode.id === "student");
    assert.deepEqual(student.home.columns, HOME.columns, "Student keeps its hand-made home");
    assert.deepEqual(student.home.tones, HOME.tones);
    assert.ok(!("look" in student.home) && !("template_offered" in student.home));
    await widget(page, "Today").waitFor();
    assert.equal(await widget(page, "Applications").count(), 0);
    assert.equal(await chipName(page), "Work");
    assert.equal(await page.locator(".bar-end [role=status]").filter({ hasText: "mode" }).innerText(), "Work mode");
    // And back: the hand-made home returns as it was.
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor();
    assert.equal(await centred(page), "Student mode");
    await letGo(page);
    await widget(page, "Applications").waitFor();
    assert.deepEqual(lastSwitch(posts).ui.home.columns, HOME.columns);
    assert.deepEqual(lastSwitch(posts).ui.modes.list.find((mode) => mode.id === "work").home.columns, CAREER);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("pressed again steps on and wraps, ← steps back, Escape stays; left alone it switches", async () => {
    const modes = { list: [{ id: "student", name: "Student", template: "student" }, { id: "work", name: "Work", template: "job-search" }, { id: "calm", name: "Calm", template: "calm" }], current: "student" };
    const { page, problems, context, posts } = await open({ modes });
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor();
    assert.equal(await centred(page), "Work mode");
    await page.keyboard.press("KeyM");
    assert.equal(await centred(page), "Calm mode");
    await page.keyboard.press("KeyM");
    assert.equal(await centred(page), "Student mode", "wraps");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await centred(page), "Calm mode");
    await page.keyboard.press("Escape");
    await switcher(page).waitFor({ state: "detached" });
    await letGo(page);
    await page.waitForTimeout(300);
    assert.equal(posts.length, 0, "Escape saved a switch");
    assert.equal(await chipName(page), "Student");
    // Held without a key, it switches on its own.
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor();
    await switcher(page).waitFor({ state: "detached", timeout: 3000 });
    await saved(() => lastSwitch(posts), () => posts);
    assert.equal(lastSwitch(posts).ui.modes.current, "work");
    await letGo(page);
    assert.equal(posts.length, 1, "letting go after it switched saved again");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("works while typing and away from home: the page stays, the mode changes", async () => {
    const { page, problems, context, posts } = await open();
    const field = page.getByRole("textbox", { name: "Ask Rika" }).first();
    await field.fill("Draft");
    await page.keyboard.press("Control+Shift+KeyM");
    await saved(() => lastSwitch(posts), () => posts);
    assert.equal(lastSwitch(posts).ui.modes.current, "work");
    await switcher(page).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.waitForFunction(() => location.hash.startsWith("#settings"));
    await page.keyboard.press("Control+Shift+KeyM");
    await saved(() => lastSwitch(posts).ui.modes.current === "student", () => posts);
    await switcher(page).waitFor({ state: "detached" });
    assert.ok(new URL(page.url()).hash.startsWith("#settings"), "the page stayed");
    assert.equal(await chipName(page), "Student");
    await page.getByRole("link", { name: "rika! home" }).click();
    await widget(page, "Applications").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + T still opens a new tab, and the shortcut list names the chord", async () => {
    const { page, context } = await open();
    await page.keyboard.press("Control+t");
    await page.getByRole("button", { name: "2 open tabs" }).waitFor();
    assert.equal(await switcher(page).count(), 0);
    await page.keyboard.press("?");
    const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await help.waitFor();
    assert.match(await help.innerText(), /Ctrl \+ Shift \+ M\s+Rotate through your modes/);
    await context.close();
  });

  test("a fresh load takes the chord at once: nothing clicked, home still loading; a quick tap switches", async () => {
    const { page, problems, context, posts } = await open({ settle: false });
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, "nothing has focus yet");
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor({ timeout: 2000 });
    assert.equal(await centred(page), "Work mode");
    await page.keyboard.press("Escape");
    await switcher(page).waitFor({ state: "detached" });
    await letGo(page);
    // A reload, then home by its hash: still nothing clicked.
    await page.reload();
    await chip(page).waitFor();
    await page.goto(new URL("#today", base).href);
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor({ timeout: 2000 });
    await page.keyboard.press("Escape");
    await letGo(page);
    // Tapped, like Alt + Tab, the chord goes straight to the next mode: Ctrl is let go at once.
    await page.keyboard.press("Control+Shift+KeyM");
    await saved(() => lastSwitch(posts), () => posts);
    assert.equal(lastSwitch(posts).ui.modes.current, "work");
    assert.equal(await switcher(page).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the first-run welcome holds the chord, as it holds every chord, until it is closed", async () => {
    const { page, problems, context, posts } = await open({ welcomed: false, settle: false });
    const welcome = page.locator("dialog[open]").filter({ has: page.getByRole("button", { name: "Skip onboarding" }) });
    await welcome.waitFor();
    await hold(page);
    await page.keyboard.press("KeyM");
    await page.waitForTimeout(400);
    assert.equal(await switcher(page).count(), 0, "the switcher opened over the welcome");
    await letGo(page);
    assert.equal(posts.length, 0);
    await page.keyboard.press("Escape");
    await welcome.waitFor({ state: "detached" });
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor({ timeout: 2000 });
    await page.keyboard.press("Escape");
    await letGo(page);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the mode chip", () => {
  test("lists the modes: a press switches, Add mode adds from a template, ⋯ renames and removes", async () => {
    const { page, problems, context, posts } = await open();
    await chip(page).click();
    const menu = page.getByRole("dialog", { name: "Modes" });
    await menu.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mode), "student", "focus starts on the mode in use");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mode), "work");
    await page.keyboard.press("Enter");
    await menu.waitFor({ state: "detached" });
    await saved(() => lastSwitch(posts), () => posts);
    assert.equal(lastSwitch(posts).ui.modes.current, "work");
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-mode-chip")), true, "focus is back on the chip");
    assert.equal(await chipName(page), "Work");

    await chip(page).click();
    await menu.getByRole("button", { name: "Add mode" }).click();
    const add = page.getByRole("dialog", { name: "Add mode" });
    await add.waitFor();
    await add.getByRole("textbox", { name: "Name" }).fill("Weekend");
    await add.getByRole("button", { name: "Focus", exact: true }).click();
    await add.getByRole("radio", { name: "Zen", exact: true }).click();
    const count = posts.length;
    await add.getByRole("button", { name: "Add mode" }).click();
    await add.waitFor({ state: "detached" });
    await saved(() => posts.length > count, () => posts);
    const added = lastSwitch(posts);
    assert.deepEqual(added.ui.modes.list.map((mode) => [mode.id, mode.name, mode.template]), [["student", "Student", "student"], ["work", "Work", "job-search"], ["weekend", "Weekend", "zen"]]);
    assert.equal(added.ui.modes.current, "weekend");
    assert.ok(added.ui.home.hidden.includes("rika"), "Zen keeps Rika in the drawer");
    assert.deepEqual(added.ui.modes.list[1].home.columns, CAREER, "Work kept its home");
    assert.equal(await chipName(page), "Weekend");

    await chip(page).click();
    await menu.getByRole("button", { name: "More actions for Weekend" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const field = menu.getByRole("textbox", { name: "Rename Weekend" });
    await field.fill("  Slow   days ");
    await field.press("Enter");
    await saved(() => lastSwitch(posts).ui.modes.list.at(-1).name === "Slow days", () => posts);
    assert.equal(await chipName(page), "Slow days");
    assert.equal(await menu.count(), 1, "the list stays open after a rename");

    await menu.getByRole("button", { name: "More actions for Slow days" }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await saved(() => lastSwitch(posts).ui.modes.list.length === 2, () => posts);
    const removed = lastSwitch(posts);
    assert.equal(removed.ui.modes.current, "work", "the last mode falls back to the one before");
    assert.deepEqual(removed.ui.home.columns, CAREER, "Work's kept home comes back");
    assert.equal(await chipName(page), "Work");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl K switches by name and adds", async () => {
    const { page, problems, context, posts } = await open();
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Search sections, commands, notes and records" });
    await search.fill("Switch to Work");
    await page.getByRole("option", { name: /Switch to Work mode/ }).first().waitFor();
    await search.press("Enter");
    await saved(() => lastSwitch(posts), () => posts);
    assert.equal(lastSwitch(posts).ui.modes.current, "work");
    await page.keyboard.press("Control+k");
    await search.fill("Add mode");
    await page.getByRole("option", { name: /Add mode/ }).first().waitFor();
    await search.press("Enter");
    await page.getByRole("dialog", { name: "Add mode" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Change template keeps its dialog open while choosing, then arranges the mode in use", async () => {
    const { page, problems, context, posts } = await open();
    await chip(page).click();
    const menu = page.getByRole("dialog", { name: "Modes" });
    await menu.getByRole("button", { name: "More actions for Student" }).click();
    await page.getByRole("menuitem", { name: "Change template" }).click();
    const dialog = page.getByRole("dialog", { name: "Change template for Student" });
    await dialog.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "radio", "focus starts on a card");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    assert.ok(await dialog.isVisible(), "choosing a card closed the dialog");
    await dialog.getByRole("button", { name: "Focus", exact: true }).click();
    await dialog.getByRole("radio", { name: "Zen", exact: true }).click();
    await page.keyboard.press("Enter");
    await dialog.waitFor({ state: "detached" });
    await saved(() => lastSwitch(posts), () => posts);
    const patch = lastSwitch(posts);
    assert.equal(patch.ui.modes.list[0].template, "zen");
    assert.equal(patch.ui.home.template, "zen");
    assert.ok(patch.ui.home.hidden.includes("rika"));
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-mode-chip")), true, "focus is back on the chip");
    await widget(page, "Applications").waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone the chip leaves the full top bar and the switcher fits; a narrow window keeps the chip and its list in view", async () => {
    const { page, context } = await open({ viewport: { width: 390, height: 844 } });
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(await sideways(), false);
    assert.equal(await chip(page).isVisible(), false, "the chip shows in a phone's top bar");
    await hold(page);
    await page.keyboard.press("KeyM");
    await switcher(page).waitFor();
    const centre = await switcher(page).locator('[data-mode-card][aria-current="true"]').boundingBox();
    assert.ok(centre.x >= 0 && centre.x + centre.width <= 390, `the centred card spans ${centre.x}–${centre.x + centre.width}`);
    assert.equal(await sideways(), false);
    await page.keyboard.press("Escape");
    await letGo(page);
    await switcher(page).waitFor({ state: "detached" });
    await page.setViewportSize({ width: 600, height: 844 });
    await chip(page).click();
    const menu = page.getByRole("dialog", { name: "Modes" });
    await menu.waitFor();
    const box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 600, `the list spans ${box.x}–${box.x + box.width}`);
    assert.equal(await sideways(), false);
    await context.close();
  });
});
