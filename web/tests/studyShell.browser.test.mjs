// Study's shell and Session tab in a real browser against the disposable synthetic backend
// (`kitty-web --demo`); no private workspace is read. The shell is "classes first, tools
// beside": a persistent class list opens each class's tasks, and the tabs sit in the pane for
// that class. Session is "task first, timer second": the current task is the headline with its
// checklist, the timer is a band under it, and breaks sit in the queue of what is next.
// Every class, task and exam here is synthetic and made through the API.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/studyShell.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };
const TABS = ["Session", "Progress", "Exams & plans", "Mind map", "Tools", "Notes"];

let kitty;
let server;
let browser;
let base;
/** The synthetic classes and tasks every test reads. */
const seed = {};

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const stamp = Date.now();
  const save = async (kind, body) => (await kitty.request(`/study/${kind}`, { action: "save", ...body })).item;
  const day = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const chem = await save("subjects", { name: `Chem ${stamp}`, color: "#d05080" });
  const math = await save("subjects", { name: `Math ${stamp}`, color: "#3a9ad9" });
  await save("exams", { title: "Chem final", subject_id: chem.id, exam_date: day(13), timezone: "UTC" });
  const checklist = [
    { id: "c1", text: "ICE tables", done: true },
    { id: "c2", text: "Le Chatelier shifts", done: false },
    { id: "c3", text: "Ksp and solubility", done: false },
  ];
  const headline = await save("tasks", { title: "Problem set 7", subject_id: chem.id, priority: "high", due_date: day(2), done: false, checklist });
  const lab = await save("tasks", { title: "Lab write-up", subject_id: chem.id, priority: "normal", due_date: day(5), done: false, checklist: [] });
  const webwork = await save("tasks", { title: "Webwork 9", subject_id: math.id, priority: "normal", due_date: day(3), done: false, checklist: [] });
  Object.assign(seed, { chem, math, headline, lab, webwork });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

/** A returning user on Study with a fresh device state; `storage` seeds localStorage before the first load only. */
async function open({ viewport = DESKTOP, storage = {} } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  const prefs = await routeBuild(context, { theme: { base: "kitty" } });
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const key of ["kitty.study.classes", "kitty.study.guide", "kitty.study.class", "kitty-study-draft"]) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(new URL("#study", base).href);
  const timer = page.getByRole("region", { name: "Session timer" });
  await timer.waitFor();
  // A session left running by an earlier test is stopped first.
  const stop = timer.getByRole("button", { name: /^Stop/ });
  if (await stop.count()) await stop.click();
  await timer.getByRole("button", { name: /^Start session/ }).waitFor();
  return { page, problems, context, prefs, timer };
}

const rect = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());
const classRow = (page, name) => page.getByRole("complementary", { name: "Classes" }).getByRole("button", { name: new RegExp(`^${name}`) });
async function pickClass(page, name) {
  const row = classRow(page, name);
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.waitForFunction((name) => [...document.querySelectorAll("h2")].some((node) => node.textContent.trim() === name), name);
}

describe("study shell: classes first, tools beside", () => {
  test("a persistent class list beside the class's pane; the pane holds the six tabs and Guide & notes, no Ask Rika", async () => {
    const { page, problems, context } = await open();
    const classes = page.getByRole("complementary", { name: "Classes" });
    await classes.getByRole("heading", { level: 1, name: "Study" }).waitFor();
    await classes.getByRole("button", { name: "Add class" }).waitFor();
    await pickClass(page, seed.chem.name);
    const chem = classRow(page, seed.chem.name);
    assert.equal(await chem.getAttribute("aria-expanded"), "true");
    assert.match(await chem.textContent(), /Chem final/, "the class row does not name its next exam");
    assert.equal(await classRow(page, seed.math.name).getAttribute("aria-expanded"), "false");
    // The chosen class's tasks open under its row; other classes' do not.
    await classes.getByRole("checkbox", { name: seed.lab.title }).waitFor();
    assert.equal(await classes.getByRole("checkbox", { name: seed.webwork.title }).count(), 0, "another class's task is listed");

    const pane = page.getByRole("region", { name: seed.chem.name, exact: true });
    await pane.getByRole("heading", { level: 2, name: seed.chem.name }).waitFor();
    const tabs = pane.getByRole("navigation", { name: "Study tools" });
    assert.deepEqual((await tabs.getByRole("button").allTextContents()).map((text) => text.trim()), TABS);
    assert.equal(await tabs.getByRole("button", { name: "Session" }).getAttribute("aria-current"), "page");
    assert.equal(await pane.getByRole("button", { name: "Guide & notes", exact: true }).getAttribute("aria-pressed"), "false");
    assert.equal(await pane.getByRole("button", { name: "Ask Rika" }).count(), 0, "Study's header still has Ask Rika; Ctrl + R opens her");
    const [list, box] = await Promise.all([rect(classes), rect(pane)]);
    assert.ok(list.right <= box.left, "the class list is not beside the pane");
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    assert.ok(overflow <= 1, `the Study page scrolls ${overflow}px at 1568×942`);
    assert.ok(box.bottom <= DESKTOP.height && box.bottom >= DESKTOP.height - 24, `the pane ends at ${box.bottom}, not at the window's foot`);

    // Another class takes over the pane and opens its own tasks.
    await pickClass(page, seed.math.name);
    await classes.getByRole("checkbox", { name: seed.webwork.title }).waitFor();
    assert.equal(await classes.getByRole("checkbox", { name: seed.lab.title }).count(), 0);
    assert.equal(await chem.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByRole("region", { name: "Current task" }).getByRole("heading", { level: 3 }).textContent(), seed.webwork.title);

    // [ hides and shows the class list; ] toggles Guide & notes; both are remembered.
    await page.locator("body").press("[");
    await classes.waitFor({ state: "detached" });
    await page.locator("body").press("]");
    const guide = page.getByRole("complementary", { name: "Guide & notes" });
    await guide.getByRole("textbox", { name: "Session notes" }).waitFor();
    await guide.getByRole("region", { name: "Current phase" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Guide & notes", exact: true }).getAttribute("aria-pressed"), "true");
    await page.reload();
    await guide.waitFor();
    assert.equal(await page.getByRole("complementary", { name: "Classes" }).count(), 0, "the hidden class list came back after reload");
    await page.locator("body").press("[");
    await page.getByRole("complementary", { name: "Classes" }).waitFor();
    await page.locator("body").press("]");
    await guide.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("every tab is reachable by click and by ← / →, and Session comes back", async () => {
    const { page, problems, context } = await open();
    const tabs = page.getByRole("navigation", { name: "Study tools" });
    const current = async () => (await tabs.locator('[aria-current="page"]').textContent()).trim();
    for (const name of TABS.slice(1)) {
      await tabs.getByRole("button", { name, exact: true }).click();
      assert.equal(await current(), name);
      assert.equal(await page.getByRole("region", { name: "Session timer" }).count(), 0, `${name} still shows the timer`);
      await page.getByRole("complementary", { name: "Classes" }).waitFor();
    }
    await tabs.getByRole("button", { name: "Session", exact: true }).click();
    await page.getByRole("region", { name: "Session timer" }).waitFor();
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.evaluate(() => (document.activeElement)?.blur?.());
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Study tools"] [aria-current="page"]')?.textContent.trim() === "Progress");
    await page.keyboard.press("ArrowLeft");
    await page.getByRole("region", { name: "Session timer" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("study session: task first, timer second", () => {
  test("one column: the current task heads it with its checklist, Up next under it, the timer band at its foot", async () => {
    const { page, problems, context, timer } = await open();
    await pickClass(page, seed.chem.name);
    const focus = page.getByRole("region", { name: "Current task" });
    const heading = focus.getByRole("heading", { level: 3 });
    assert.equal(await heading.textContent(), seed.headline.title, "the highest-priority task is not the headline");
    await focus.getByText(/13 days/).waitFor();
    assert.equal(await focus.getByText(seed.chem.name, { exact: true }).count(), 0, "the class name is repeated under the pane's header");
    const checks = focus.getByRole("checkbox");
    assert.deepEqual((await checks.allTextContents()).map((text) => text.trim()), ["ICE tables", "Le Chatelier shifts", "Ksp and solubility"]);
    assert.equal(await checks.first().getAttribute("aria-checked"), "true");
    // Ticking a checklist step saves it.
    await checks.nth(1).click();
    await page.waitForFunction(async ({ id }) => {
      const data = await (await fetch("/api/study", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json();
      return data.tasks.find((task) => task.id === id)?.checklist[1].done === true;
    }, { id: seed.headline.id });
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Current task"] [role="checkbox"][aria-checked="true"]').length === 2);

    // The timer is the band at the foot: the clock and the actions on one line, the phase's bar under them.
    assert.ok(await focus.getByRole("region", { name: "Session timer" }).count(), "the timer is not inside the current task");
    const [title, band] = await Promise.all([rect(heading), rect(timer)]);
    assert.ok(band.top > title.bottom, "the timer is not under the task");
    assert.match(await timer.getByRole("timer").textContent(), /^\d\d:\d\d$/);
    assert.equal(await page.getByRole("button", { name: /^Start session/ }).count(), 1, "Start session is duplicated");
    const startButton = timer.getByRole("button", { name: /^Start session/ });
    const [start, clock, bar] = await Promise.all([rect(startButton), rect(timer.getByRole("timer")), rect(timer.getByRole("progressbar"))]);
    assert.ok(start.height >= 44, "the session action is too small to tap");
    assert.ok(Math.abs((start.top + start.bottom) / 2 - (clock.top + clock.bottom) / 2) <= 12, "the actions are not on the clock's line");
    assert.ok(bar.top >= clock.bottom, "the phase's bar is not under the clock");
    assert.equal(await timer.locator("kbd").count(), 0, "keycaps crowd the timer's buttons");
    assert.match(await startButton.getAttribute("title"), /Space/, "the start shortcut is not named");
    await timer.getByRole("button", { name: "Timer settings" }).waitFor();

    // Up next: under the task in the same column, a break, then the next task, each with its minutes.
    assert.equal(await page.getByRole("complementary", { name: "Up next" }).count(), 0, "Up next is still a column of its own");
    const queue = focus.getByRole("region", { name: "Up next" });
    const [left, list] = await Promise.all([rect(heading), rect(queue)]);
    assert.ok(Math.abs(left.left - list.left) <= 1 && list.top > left.bottom && list.bottom <= band.top, "the queue is not under the task, above the timer");
    const rows = (await queue.getByRole("listitem").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    assert.match(rows[0], /^Break \d+ min$/);
    assert.match(rows[1], new RegExp(`^${seed.webwork.title} \\d+ min$`));
    assert.match(rows[2], /^Break \d+ min$/);
    assert.ok(rows.some((row) => row.startsWith(seed.lab.title)), "the class's next task is not queued");
    assert.ok(!rows.some((row) => row.startsWith(seed.headline.title)), "the current task is queued again");
    // Picking a queued task makes it the headline.
    await queue.getByRole("button", { name: seed.lab.title }).click();
    await page.waitForFunction((title) => document.querySelector('[aria-label="Current task"] h3')?.textContent === title, seed.lab.title);
    // T opens Add to queue; Escape closes it and gives focus back.
    await page.locator("body").press("t");
    const add = page.getByRole("dialog", { name: "Add to queue" });
    await add.waitFor();
    await page.keyboard.press("Escape");
    await add.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Space starts and pauses the real timer, the bar reports the phase, S stops it", async () => {
    const { page, problems, context, timer } = await open();
    await page.locator("body").press(" ");
    const pause = timer.getByRole("button", { name: /^Pause/ });
    await pause.waitFor();
    const bar = timer.getByRole("progressbar");
    assert.match(await bar.getAttribute("aria-label"), /^Priming, \d+:\d\d left of 5:00$/);
    const status = await page.evaluate(async () => (await (await fetch("/api/study", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).timer.status);
    assert.equal(status, "running");
    await page.locator("body").press(" ");
    await timer.getByRole("button", { name: /^Resume/ }).waitFor();
    await timer.getByText("Paused", { exact: true }).waitFor();
    await page.locator("body").press("s");
    await timer.getByRole("button", { name: /^Start session/ }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("at 390×844 nothing scrolls sideways; the class list opens over the pane, and the task, the timer and the queue stack and stay operable", async () => {
    const { page, problems, context, timer } = await open({ viewport: PHONE });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the page scrolls ${wide}px sideways at 390px`);
    // The class list starts folded away on a phone; Classes opens it above the pane.
    const classes = page.getByRole("complementary", { name: "Classes" });
    assert.equal(await classes.count(), 0, "the class list is open by default at 390px");
    await page.getByRole("button", { name: "Classes", exact: true }).click();
    await classes.waitFor();
    const pane = page.locator("section.pane");
    assert.ok((await rect(classes)).bottom <= (await rect(pane)).top, "the class list is not above the pane");
    for (const [name, place] of [["Classes", page.getByRole("complementary", { name: "Classes" })], ["Up next", page.getByRole("region", { name: "Up next" })]]) {
      const box = await rect(place);
      assert.ok(box.left >= 0 && box.right <= PHONE.width, `${name} is clipped at 390px`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the open class list scrolls sideways");
    const tabs = await rect(page.getByRole("navigation", { name: "Study tools" }));
    assert.ok(tabs.left >= 0 && tabs.right <= PHONE.width, "the tabs are clipped at 390px");
    const start = timer.getByRole("button", { name: /^Start session/ });
    await start.scrollIntoViewIfNeeded();
    const action = await rect(start);
    assert.ok(action.height >= 44 && action.left >= 0 && action.right <= PHONE.width, "the narrow session action is clipped or too small");
    await start.click();
    await timer.getByRole("button", { name: /^Pause/ }).waitFor();
    await timer.getByRole("button", { name: /^Stop/ }).click();
    await start.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});
