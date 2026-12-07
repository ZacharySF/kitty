// The Animations module (ui.animations.on) against a real `kitty-web --demo`: a page turn plays
// once, things that slide in arrive where they land, and a press keeps a control's own
// placement and easing.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { startKitty, startHarness } from "./kittyServer.js";
import { routeBuild } from "./buildRoutes.mjs";

let backend, server, browser, base;
before(async () => {
  backend = await startKitty();
  server = await startHarness(backend.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => { await browser?.close(); await server?.close(); await backend?.stop(); });

/** `hash`'s page with the module on; `ui` adds to the build's ui (a home arrangement, say). */
async function open(hash, ui = {}) {
  const context = await browser.newContext({ viewport: { width: 1568, height: 942 } });
  await backend.authorize(context);
  await routeBuild(context, { ui: { animations: { on: true }, ...ui } });
  await context.route("**/api/account", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  await page.waitForFunction(() => document.documentElement.dataset.anim === "on", null, { timeout: 60_000 });
  return { context, page, problems };
}
/** Whether anything inside the open page is still moving (the page's own idle loops aside). */
const pageMoving = (page) => page.evaluate(() => document.getAnimations().some((animation) => {
  const target = animation.effect?.target;
  return animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity &&
    !!target?.closest?.('[data-kitty-panel="view"]:not([hidden])');
}));

test("a page turn plays once: the new page arrives one time and then stays still", async () => {
  const { context, page, problems } = await open("today");
  await page.locator(".board .slot").first().waitFor({ timeout: 60_000 });
  // The page that was open when the module started has arrived and settled.
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  // Every animation that starts on a piece of the page itself (the panel's children).
  await page.evaluate(() => {
    window.__arrivals = [];
    document.addEventListener("animationstart", (event) => {
      if (event.target.parentElement?.matches('[data-kitty-panel="view"]')) window.__arrivals.push(event.animationName);
    }, true);
  });
  await page.locator(".workbench-top").getByRole("button", { name: "Study", exact: true }).click();
  await page.waitForFunction(() => location.hash.startsWith("#study"));
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  await page.waitForTimeout(700);
  const arrivals = await page.evaluate(() => window.__arrivals);
  assert.equal(new Set(arrivals).size, 1, `the page arrived more than once: ${arrivals.join(", ")}`);
  assert.equal(await pageMoving(page), false, "the page is still moving after its turn");
  assert.deepEqual(problems, []);
  await context.close();
});

test("rows that load during or after a turn are never cut off halfway in", async () => {
  const { context, page, problems } = await open("today");
  await page.locator(".board .slot").first().waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  await page.locator(".workbench-top").getByRole("button", { name: "Study", exact: true }).click();
  await page.waitForFunction(() => location.hash.startsWith("#study"));
  // Lists whose data answers while the page is still arriving, and a little after.
  const cut = await page.evaluate(() => new Promise((done) => {
    const cancelled = [];
    document.addEventListener("animationcancel", (event) => { if (event.target.closest?.(".late-rows")) cancelled.push(event.animationName); }, true);
    const add = () => {
      const list = document.createElement("ul");
      list.className = "late-rows";
      list.innerHTML = "<li>One</li><li>Two</li><li>Three</li>";
      document.querySelector('[data-kitty-panel="view"]:not([hidden]) > :not(.anim-ghost, .page-widgets)').append(list);
    };
    setTimeout(add, 450);
    setTimeout(add, 1000);
    setTimeout(() => done(cancelled), 3200);
  }));
  assert.deepEqual(cut, [], "a late row's arrival was cut off and snapped into place");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the bar for ticked jobs rises straight up into place, never sideways", async () => {
  const { context, page, problems } = await open("jobs");
  const tick = page.locator(".row-check").first();
  await tick.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  await tick.check();
  const centres = await page.evaluate(() => new Promise((done) => {
    const seen = []; const t0 = performance.now();
    const frame = () => {
      const bar = document.querySelector(".selection-bar");
      if (bar) { const r = bar.getBoundingClientRect(); seen.push(r.left + r.width / 2); }
      if (performance.now() - t0 < 900) requestAnimationFrame(frame); else done(seen);
    };
    requestAnimationFrame(frame);
  }));
  assert.ok(centres.length > 3, "the selection bar did not appear");
  const settled = centres.at(-1);
  const drift = Math.max(...centres.map((x) => Math.abs(x - settled)));
  assert.ok(drift <= 2, `the selection bar slid ${drift.toFixed(0)}px sideways while arriving`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("pressing a control keeps its own placement and its own easing", async () => {
  const { context, page, problems } = await open("calendar");
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  // A control centred by its own transform and easing its own shadow, as floating handles and
  // chips are (a component's class selector, as Svelte scopes them).
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = ".probe-host .probe { position: fixed; left: 50%; top: 50%; width: 160px; height: 40px; z-index: 99999; transform: translate(-50%, -50%); transition: box-shadow 300ms ease; }";
    const host = document.createElement("div");
    host.className = "probe-host";
    host.innerHTML = '<button class="probe">Probe</button>';
    document.head.append(style);
    document.body.append(host);
  });
  const probe = page.locator(".probe");
  assert.match(await probe.evaluate((node) => getComputedStyle(node).transitionProperty), /box-shadow/, "the control lost its own transition");
  const before = await probe.evaluate((node) => { const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  const pressed = await probe.evaluate((node) => { const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width }; });
  await page.mouse.up();
  assert.ok(Math.abs(pressed.x - before.x) <= 1 && Math.abs(pressed.y - before.y) <= 1, `the pressed control jumped from ${JSON.stringify(before)} to ${JSON.stringify(pressed)}`);
  assert.ok(pressed.width < 160, "the pressed control did not give");
  assert.deepEqual(problems, []);
  await context.close();
});

test("pressing a home tile away from its title still opens the tile's page", async () => {
  // The title's button covers its tile through an overlay; the press's give must not shrink
  // that overlay back to the title, or the release lands on the tile's body and opens nothing.
  const { context, page, problems } = await open("today", { home: { columns: [["cards", "focus"], ["clock"]], hidden: ["agenda", "note", "next", "agents", "session", "goals", "week", "pipeline"], widths: [1, 1], rika: 0, heights: [], template_offered: true } });
  const tile = page.locator('.board .slot[data-widget="cards"]');
  await tile.getByRole("button", { name: "Flashcards" }).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5_000 });
  const box = await tile.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForFunction(() => location.hash.startsWith("#flashcards"), null, { timeout: 5_000 });
  assert.deepEqual(problems, []);
  await context.close();
});
