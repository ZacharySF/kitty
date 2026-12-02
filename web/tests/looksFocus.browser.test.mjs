// Home's Focus widget in each of its looks (web/src/lib/home/looks/focus), in a real browser
// against the disposable synthetic backend (`kitty-web --demo`). The study timer's answers
// are synthetic and fixed here; every look starts, pauses and resumes the one Study timer.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksFocus.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const LOOKS = ["pill-timers", "ring-percent", "standby-digits", "tonal-dial", "cycle-track", "study-queue", "classic"];
const HOME = {
  columns: [["focus", "goals"], ["pipeline", "clock"]],
  hidden: ["agents", "session", "agenda", "note", "next", "week"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: ["focus:c2", "goals:c3", "pipeline:c3", "clock:c3"],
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

/** The timer as `/api/study/timer` answers: idle with a 25-minute focus, or running/paused halfway through a focus phase. */
function timer(status, focusSeconds = 1500) {
  const live = status !== "idle";
  return {
    timer: {
      revision: 7, status, phase: live ? "focus" : "priming", phase_id: null, session_id: null, completed_at: null, completed_phase_id: null, completed_phase: null,
      deadline_at: status === "running" ? new Date(Date.now() + 750_000).toISOString() : null,
      remaining_seconds: live ? 750 : 300, duration_seconds: live ? 1500 : 300, cycle: live ? 1 : 0,
    },
    server_now: new Date().toISOString(),
    settings: { revision: 4, timezone: "UTC", sound: false, notifications: false, focus_seconds: focusSeconds, short_break_seconds: 300 },
  };
}

/** Home with the Focus widget in `look` (the Widget looks module on), or its default with the module off; `/api/study/timer` answers `state`. */
async function open({ look = null, state = timer("idle"), viewport = { width: 1568, height: 942 } } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, { theme: { base: "kitty" }, ui: look ? { looks: { on: true }, home: { ...HOME, looks: [`focus:${look}`] } } : { home: HOME } });
  await context.route("**/api/study/timer", (route) => (route.request().method() === "GET" ? route.fulfill({ json: state }) : route.fallback()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  const focus = page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name: "Focus", exact: true });
  await focus.waitFor();
  return { page, context, focus, problems };
}

/** Clicks `button` in `focus` and resolves with the timer action it posted. */
async function posts(page, button) {
  await page.route("**/api/study/timer", (route) => (route.request().method() === "POST" ? route.fulfill({ json: timer("running") }) : route.fallback()));
  const [request] = await Promise.all([page.waitForRequest((sent) => sent.method() === "POST" && sent.url().endsWith("/api/study/timer")), button.click()]);
  return request.postDataJSON();
}

describe("the default look: Material timer pills", () => {
  test("idle, pills offer the focus length with the configured one pressed, and the round Start posts start", async () => {
    const { page, context, focus, problems } = await open();
    const lengths = focus.getByRole("group", { name: "Focus length" });
    await lengths.waitFor();
    assert.deepEqual(await lengths.getByRole("button").allTextContents(), ["25m", "50m", "15m"]);
    assert.equal(await lengths.getByRole("button", { name: "25 minutes" }).getAttribute("aria-pressed"), "true");
    assert.equal(await lengths.getByRole("button", { name: "50 minutes" }).getAttribute("aria-pressed"), "false");
    const sent = await posts(page, focus.getByRole("button", { name: "Start" }));
    assert.equal(sent.action, "start");
    assert.equal(sent.revision, 7);
    assert.match(page.url(), /#today$/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a pill sets the focus length the way Study's timer settings do", async () => {
    const { page, context, focus } = await open();
    await page.route("**/api/study/settings", (route) => route.fulfill({ json: { settings: timer("idle", 3000).settings } }));
    const [request] = await Promise.all([
      page.waitForRequest((sent) => sent.method() === "POST" && sent.url().endsWith("/api/study/settings")),
      focus.getByRole("button", { name: "50 minutes" }).click(),
    ]);
    assert.deepEqual(request.postDataJSON(), { revision: 4, focus_seconds: 3000 });
    await context.close();
  });

  test("a length set in Study that no pill offers takes the last pill, pressed", async () => {
    const { context, focus } = await open({ state: timer("idle", 40 * 60) });
    assert.equal(await focus.getByRole("button", { name: "40 minutes" }).getAttribute("aria-pressed"), "true");
    await context.close();
  });

  test("running, the time left fills the wide pill; Pause posts pause, and the title opens Study", async () => {
    const { page, context, focus } = await open({ state: timer("running") });
    const clock = focus.getByRole("timer");
    await clock.waitFor();
    assert.match(await clock.textContent(), /^1[0-2]:\d\d$/);
    const fill = await focus.locator(".fill").evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a);
    assert.ok(Math.abs(fill - 0.5) < 0.05, `the pill is ${fill.toFixed(2)} filled halfway through`);
    assert.equal(await focus.getByRole("group", { name: "Focus length" }).count(), 0);
    assert.equal((await posts(page, focus.getByRole("button", { name: "Pause" }))).action, "pause");
    await focus.getByRole("button", { name: "Focus", exact: true }).click();
    await page.waitForURL(/#study$/);
    await context.close();
  });
});

describe("every look drives the one Study timer", () => {
  for (const look of LOOKS) {
    test(`${look}: idle, Start posts start`, async () => {
      const { page, context, focus, problems } = await open({ look });
      assert.equal((await posts(page, focus.getByRole("button", { name: "Start" }))).action, "start");
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${look}: running, the time left is a timer and Pause posts pause`, async () => {
      const { page, context, focus } = await open({ look, state: timer("running") });
      await focus.getByRole("timer").waitFor();
      assert.match(await focus.getByRole("timer").textContent(), /1[0-2]:\d\d/);
      assert.equal((await posts(page, focus.getByRole("button", { name: "Pause" }))).action, "pause");
      await context.close();
    });

    test(`${look}: paused, Resume posts resume`, async () => {
      const { page, context, focus } = await open({ look, state: timer("paused") });
      assert.equal((await posts(page, focus.getByRole("button", { name: "Resume" }))).action, "resume");
      await context.close();
    });

    test(`${look}: fits a phone without sideways scrolling`, async () => {
      const { page, context, focus } = await open({ look, state: timer("running"), viewport: { width: 390, height: 844 } });
      await focus.getByRole("timer").waitFor();
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(scroll <= client, `page is ${scroll}px wide in a ${client}px window`);
      const overflow = await focus.evaluate((section) => {
        const box = section.getBoundingClientRect();
        return [...section.querySelectorAll("*")].filter((node) => node.getBoundingClientRect().right > box.right + 1 && getComputedStyle(node).position !== "absolute").length;
      });
      assert.equal(overflow, 0, "nothing runs out of the tile");
      await context.close();
    });
  }
});
