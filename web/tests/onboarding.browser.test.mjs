// The first-run window and guided tour (Onboarding.svelte) in the real app against the
// disposable synthetic backend (`kitty-web --demo`). The account and Google sign-in endpoints
// are routed per test, so every Google state renders without a Google client or network; so
// are the modules, their packs and the desktop shell (moduleRoutes.mjs), so the picker step can
// choose, download and restart without changing the shared server.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/onboarding.browser.test.mjs
// ONBOARDING_SHOTS=<dir> also saves a 1440x900 @2x screenshot of every state there.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { routeModules } from "./moduleRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const SHOTS = process.env.ONBOARDING_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let kitty;
let harness;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  harness = await startHarness(kitty.origin);
  base = harness.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  await harness?.close();
  await kitty?.stop();
});

/**
 * A first-run profile: the account answers `account()` (mutable through the returned state),
 * Google sign-in is answered by `google` and onboarding saves land in `saved`. `modules` is the
 * picker's own state (moduleRoutes.mjs), returned as `picker`; `onboarding` starts the account
 * further along (after the first run's restart, or done).
 */
async function open({ configured = false, identity = null, theme, google = {}, modules = {}, onboarding = {}, viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  await kitty.authorize(context);
  const state = { configured, identity, onboarding: { welcome_completed: false, tutorial_completed: false, ...onboarding } };
  const picker = await routeModules(context, kitty, modules);
  const saved = [];
  const calls = [];
  await context.route("**/api/account", (route) => route.fulfill({ json: state }));
  await context.route("**/api/account/onboarding", (route) => {
    const body = route.request().postDataJSON();
    saved.push(body);
    Object.assign(state.onboarding, body);
    return route.fulfill({ json: state });
  });
  await context.route("**/api/account/google/*", (route) => {
    const step = new URL(route.request().url()).pathname.split("/").at(-1);
    calls.push(step);
    const answer = google[step]?.(state) ?? { json: { ok: true } };
    return route.fulfill(answer);
  });
  await routeBuild(context, { ...(theme ? { theme: { base: theme } } : {}) });
  if (SHOTS) context.setDefaultTimeout(180_000);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  const card = page.locator("dialog.onboarding");
  await card.waitFor();
  return { page, card, context, saved, calls, problems, state, picker };
}

/** Get started, keep the modules as they are, and land on the tour offer. */
async function toTour(card) {
  await card.getByRole("button", { name: "Get started" }).click();
  await pastModules(card);
}
async function pastModules(card) {
  await card.getByRole("heading", { name: "What will you use rika! for?" }).waitFor();
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
}
const moduleRows = (card) => card.locator("[data-module]").evaluateAll((rows) => rows.map((row) => row.dataset.module));

async function shot(page, name) {
  if (!SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 300_000 });
}

/** The shared download modal must cover even a native onboarding dialog and the top bar. */
async function assertDownloadCover(page, { amount, value, reduced = false } = {}) {
  const cover = page.getByRole("dialog", { name: /^Downloading/ });
  await cover.waitFor();
  assert.equal(await page.locator("dialog.module-download").count(), 1, "more than one download overlay was mounted");
  assert.equal(await cover.getAttribute("aria-modal"), "true");
  const geometry = await cover.evaluate((node) => {
    const box = node.getBoundingClientRect(), style = getComputedStyle(node);
    return {
      box: [box.x, box.y, box.width, box.height],
      viewport: [0, 0, innerWidth, innerHeight],
      modal: node.matches(":modal"),
      focus: node.contains(document.activeElement),
      blur: style.backdropFilter,
      backdropBlur: getComputedStyle(node, "::backdrop").backdropFilter,
      corners: [[1, 1], [innerWidth - 1, 1], [1, innerHeight - 1], [innerWidth - 1, innerHeight - 1]]
        .every(([x, y]) => node.contains(document.elementFromPoint(x, y))),
    };
  });
  assert.deepEqual(geometry.box, geometry.viewport, "the overlay does not fill the viewport");
  assert.ok(geometry.modal && geometry.focus && geometry.corners, JSON.stringify(geometry));
  assert.equal(geometry.blur, "none");
  assert.equal(geometry.backdropBlur, "none");
  const bar = cover.getByRole("progressbar", { name: "Total download progress" });
  if (amount) {
    await cover.getByText(amount, { exact: true }).waitFor();
    assert.equal(await bar.getAttribute("aria-valuetext"), amount);
    assert.equal(await bar.getAttribute("aria-valuenow"), String(value));
  }
  const canvas = cover.locator("canvas.brain-cloud");
  assert.equal(await canvas.getAttribute("aria-hidden"), "true");
  const frame = await canvas.evaluate((node) => node.toDataURL());
  if (reduced) {
    await page.waitForTimeout(150);
    assert.equal(await canvas.evaluate((node) => node.toDataURL()), frame, "reduced motion still spins the brain");
  } else {
    await page.waitForFunction((frame) => document.querySelector("dialog.module-download canvas")?.toDataURL() !== frame, frame);
  }
  for (const key of ["Tab", "Shift+Tab", "Escape"]) {
    await page.keyboard.press(key);
    assert.ok(await cover.evaluate((node) => node.open && node.contains(document.activeElement)), `${key} escaped the download modal`);
  }
  await page.locator("#main-content").evaluate((node) => node.focus());
  assert.ok(await cover.evaluate((node) => node.contains(document.activeElement)), "background content stole focus");
  return cover;
}

/** The window is small, whole on screen and scrolls nowhere sideways. */
async function assertSmall(page, card) {
  const box = await card.boundingBox();
  const view = page.viewportSize();
  assert.ok(box.width <= 440 && box.height <= 460, `the window is ${box.width}x${box.height}`);
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, JSON.stringify(box));
  assert.ok(await card.evaluate((node) => node.scrollWidth <= node.clientWidth));
}

test("without Google set up there is one way in: Get started asks what it is for, then offers the tour; Not now finishes", async () => {
  const { page, card, saved, problems, context, picker } = await open();
  await card.getByRole("heading", { name: "Welcome to rika!" }).waitFor();
  await assertSmall(page, card);
  assert.equal(await card.getByRole("button", { name: /Google/ }).count(), 0, "a sign-in that cannot work is offered");
  await shot(page, "welcome");
  await toTour(card);
  assert.deepEqual([picker.posts, picker.installs, picker.commands], [[], [], []], "an unchanged selection saved, downloaded or restarted");
  await assertSmall(page, card);
  await shot(page, "welcome-tour-offer");
  await card.getByRole("button", { name: "Not now" }).click();
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  assert.deepEqual(problems, []);
  await context.close();
});

test("signing in with Google shows the browser hand-off and cancels cleanly", async () => {
  const { page, card, calls, problems, context } = await open({
    configured: true,
    google: {
      start: () => ({ json: { ticket: "t-1", url: "https://accounts.example.test/o/oauth2" } }),
      poll: () => ({ json: { status: "pending" } }),
    },
  });
  await card.getByRole("button", { name: "Sign in with Google" }).click();
  const link = card.getByRole("link", { name: "Open Google sign-in" });
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), "https://accounts.example.test/o/oauth2");
  assert.equal(await link.getAttribute("target"), "_blank");
  await card.getByRole("status").filter({ hasText: "Finish signing in in your browser." }).waitFor();
  await assertSmall(page, card);
  await card.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("button", { name: "Sign in with Google" }).waitFor();
  assert.ok(calls.includes("cancel"), `sign-in was not cancelled: ${calls}`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Google connects: the window names the account and goes on to the modules", async () => {
  const { card, problems, context } = await open({
    configured: true,
    google: {
      start: () => ({ json: { ticket: "t-2", url: "https://accounts.example.test/o/oauth2" } }),
      poll: (state) => {
        state.identity = { sub: "1", email: "ada@example.com", name: "Ada" };
        return { json: { status: "connected" } };
      },
    },
  });
  await card.getByRole("button", { name: "Sign in with Google" }).click();
  await card.getByText("Signed in as ada@example.com").waitFor();
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await pastModules(card);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a failed start and a failed sign-in both say why and leave the way in open", async () => {
  for (const [google, says] of [
    [{ start: () => ({ status: 502, json: { error: "Google did not answer. You can start locally." } }) }, "Google did not answer."],
    [{ start: () => ({ json: { ticket: "t-3", url: "https://accounts.example.test/o/oauth2" } }), poll: () => ({ json: { status: "error", error: "Sign-in was declined." } }) }, "Sign-in was declined."],
  ]) {
    const { card, problems, context } = await open({ configured: true, google });
    await card.getByRole("button", { name: "Sign in with Google" }).click();
    await card.getByRole("alert").filter({ hasText: says }).waitFor();
    await card.getByRole("button", { name: "Sign in with Google" }).waitFor();
    assert.ok(await card.getByRole("button", { name: "Get started" }).isEnabled());
    assert.deepEqual(problems, []);
    await context.close();
  }
});

test("Skip setup and Escape both finish the first run at once", async () => {
  for (const leave of [(page, card) => card.getByRole("button", { name: "Skip setup" }).click(), (page) => page.keyboard.press("Escape")]) {
    const { page, card, saved, context } = await open();
    await leave(page, card);
    await card.waitFor({ state: "hidden" });
    assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
    await context.close();
  }
});

/** Where the tour points: the spotlight's box, the card's, and whether both are whole on screen and apart. */
const aimed = (page) => page.evaluate(() => {
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
  const spot = box(".spotlight"), card = box(".tour-card");
  const inside = (rect) => rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1;
  return { spot, inside: !!spot && inside(spot) && inside(card), apart: !!spot && (card.left >= spot.right || card.right <= spot.left || card.top >= spot.bottom || card.bottom <= spot.top), scrolled: document.scrollingElement.scrollTop };
});

test("the tour points at one thing at a time, its card beside it, and Done goes back to where it began", async () => {
  const { page, card, saved, problems, context } = await open();
  await toTour(card);
  await card.getByRole("button", { name: "Show me around" }).click();
  const tour = card.locator(".tour-card");
  await tour.waitFor();
  assert.deepEqual(saved.at(-1), { welcome_completed: true });
  const titles = [];
  const selectors = { "Everything is on the left": ".places", "One line": ".home .line", "Rika": ".home .cat", "What's next": ".next", "Modes": ".home nav", Modules: '[data-tutorial="modules"]' };
  for (;;) {
    const title = await tour.getByRole("heading").innerText();
    titles.push(title);
    await page.waitForFunction((selector) => {
      const spot = document.querySelector(".spotlight")?.getBoundingClientRect(), target = document.querySelector(selector)?.getBoundingClientRect();
      return spot && target && Math.abs(spot.left + 6 - Math.max(0, target.left)) < 3 && spot.top <= target.top + 1;
    }, selectors[title]);
    await page.waitForTimeout(400);
    const at = await aimed(page);
    assert.ok(at.inside, `${title}: ${JSON.stringify(at)}`);
    assert.ok(at.apart, `${title}: the card covers what it points at`);
    assert.equal(at.scrolled, 0, "the window scrolled");
    await shot(page, `tour-${titles.length}`);
    if (await tour.getByRole("button", { name: "Done" }).count()) break;
    await tour.getByRole("button", { name: "Next" }).click();
    await page.waitForFunction((before) => document.querySelector(".tour-card h2")?.textContent !== before, title);
  }
  assert.deepEqual(titles, Object.keys(selectors));
  await tour.getByRole("button", { name: "Back" }).click();
  await tour.getByRole("heading", { name: "Modes" }).waitFor();
  await tour.getByRole("button", { name: "Next" }).click();
  await tour.getByRole("button", { name: "Done" }).click();
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  await page.waitForFunction(() => location.hash === "#today");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Escape leaves the tour; opened again from Settings it passes over what is not on screen", async () => {
  const { page, card, saved, problems, context } = await open({ onboarding: { welcome_completed: true } });
  await card.getByRole("button", { name: "Show me around" }).click();
  await card.locator(".tour-card").waitFor();
  await page.keyboard.press("Escape");
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  // Connect in Settings opens the window again, and says what sign-in still needs.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-onboarding", { detail: "account" })));
  assert.match(await card.getByRole("link", { name: "setting up" }).getAttribute("href"), /GOOGLE_ONBOARDING\.md$/);
  await page.keyboard.press("Escape");
  await card.waitFor({ state: "hidden" });
  await page.addStyleTag({ content: ".next { display: none !important; }" });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-onboarding", { detail: "tutorial" })));
  await card.getByRole("button", { name: "Next" }).click();
  await card.getByRole("heading", { name: "One line" }).waitFor();
  await card.getByRole("button", { name: "Next" }).click();
  await card.getByRole("heading", { name: "Rika" }).waitFor();
  await card.getByRole("button", { name: "Next" }).click();
  await card.getByRole("heading", { name: "Modes" }).waitFor();
  await card.getByRole("button", { name: "Back" }).click();
  await card.getByRole("heading", { name: "Rika" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("on a phone the window fits and the tour starts from the bar at the foot", async () => {
  const { page, card, problems, context } = await open({ viewport: { width: 390, height: 844 } });
  await assertSmall(page, card);
  await shot(page, "welcome-phone");
  await toTour(card);
  await card.getByRole("button", { name: "Show me around" }).click();
  await card.getByRole("heading", { name: "Get around from here" }).waitFor();
  for (const title of ["Get around from here", "One line", "Rika", "Modes", "Modules"]) {
    await card.getByRole("heading", { name: title }).waitFor();
    await page.locator(".spotlight").waitFor();
    await page.waitForTimeout(400);
    const at = await aimed(page);
    assert.ok(at.inside, `${title}: ${JSON.stringify(at)}`);
    await shot(page, `tour-phone-${title.split(" ")[0].toLowerCase()}`);
    if (title !== "Modules") await card.getByRole("button", { name: "Next" }).click();
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("the question preselects modules, the list shows the chosen ones with sizes and a total, and Continue downloads, saves and restarts by itself", async () => {
  const { page, card, saved, problems, context, picker } = await open({ modules: { desktop: true } });
  await card.getByRole("button", { name: "Get started" }).click();
  await card.getByRole("heading", { name: "What will you use rika! for?" }).waitFor();
  // Before anything is touched: every module without a download is on, downloads stay off and nothing is said of them.
  assert.deepEqual(await moduleRows(card), ["workspace"]);
  const total = card.locator(".total");
  assert.equal((await total.innerText()).trim(), "");
  for (const name of ["Studying", "Finding a job", "Building with agents", "Notes and a calendar"])
    assert.equal(await card.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "false");
  await shot(page, "picker-question");

  await card.getByRole("button", { name: "Studying", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace"], "Flashcards or Math came without being asked for");
  await card.getByRole("button", { name: "Show all 9 modules" }).click();
  await card.getByRole("switch", { name: "Math" }).click();
  await card.getByRole("button", { name: "Show only chosen" }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math"]);
  const math = card.locator('[data-module="math"]');
  assert.equal(await math.getByRole("switch", { name: "Math" }).getAttribute("aria-checked"), "true");
  assert.match(await math.innerText(), /29\.6 MB/);
  assert.doesNotMatch(await card.locator('[data-module="workspace"]').innerText(), /MB/, "a module without a download shows a size");
  assert.equal((await total.innerText()).trim(), "29.6 MB to download");
  await card.getByRole("button", { name: "Building with agents", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math", "terminal", "brain"]);
  assert.equal((await total.innerText()).trim(), "60.2 MB to download");
  await shot(page, "picker-list-sizes-total");

  await card.getByRole("button", { name: "Show all 9 modules" }).click();
  assert.equal((await moduleRows(card)).length, 9);
  // Every line says what you do, in one line, with no full stop.
  for (const line of await card.locator(".set-desc").allInnerTexts()) assert.match(line, /^[A-Z][^.]*$/, line);
  await shot(page, "picker-show-all");
  // A switch is the last word: off stays off, and its row stays in sight.
  await card.getByRole("button", { name: "Show only chosen" }).click();
  await card.getByRole("switch", { name: "Terminal" }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math", "terminal", "brain"]);
  assert.equal((await total.innerText()).trim(), "31.2 MB to download");

  picker.hold = true;
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  const cover = await assertDownloadCover(page, { amount: "11.8 MB of 31.2 MB", value: 38 });
  // The picker remains disabled underneath, but is intentionally absent from the accessibility tree.
  const bar = math.getByRole("progressbar", { name: "Math engine download", includeHidden: true });
  assert.equal(await bar.getAttribute("aria-valuenow"), "40");
  assert.ok(await card.getByRole("button", { name: "Continue", exact: true, includeHidden: true }).isDisabled());
  assert.ok(await card.getByRole("button", { name: "Skip setup", includeHidden: true }).isDisabled(), "Skip leaves a download behind");
  assert.deepEqual(picker.posts, [], "the selection was saved before its downloads arrived");
  await shot(page, "picker-downloading");

  picker.hold = false;
  await cover.waitFor({ state: "hidden" });
  await card.getByRole("status").filter({ hasText: "Restarting rika!…" }).waitFor();
  assert.deepEqual(picker.installs, ["math", "brain"], "packs download one at a time, in order");
  assert.deepEqual(picker.posts, [["workspace", "math", "brain"]]);
  assert.deepEqual(saved, [{ welcome_completed: true }], "the restart would reopen the welcome from its start");
  assert.deepEqual(picker.commands, ["restart"]);
  await shot(page, "picker-restarting");
  assert.deepEqual(problems, []);
  await context.close();
});

test("after the restart the first run goes on at the tour offer", async () => {
  const { card, problems, context } = await open({ onboarding: { welcome_completed: true } });
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("in a browser the card says to restart, and Continue goes on to the tour offer", async () => {
  const { page, card, saved, problems, context, picker } = await open();
  await card.getByRole("button", { name: "Get started" }).click();
  await card.getByRole("button", { name: "Notes and a calendar", exact: true }).waitFor();
  await card.getByRole("button", { name: "Finding a job", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["applyai", "workspace"]);
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Restart rika! to finish" }).waitFor();
  assert.deepEqual(picker.posts, [["applyai", "workspace"]]);
  assert.deepEqual(picker.commands, ["restart"]);
  assert.deepEqual(saved, [{ welcome_completed: true }]);
  await shot(page, "picker-restart-by-hand");
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("offline the bundled list still shows; a module that needs a download cannot be chosen", async () => {
  const { page, card, problems, context, picker } = await open({ modules: { offline: true, ready: ["math"] } });
  await card.getByRole("button", { name: "Get started" }).click();
  await card.getByRole("button", { name: "Studying", exact: true }).waitFor();
  assert.deepEqual(await moduleRows(card), ["workspace"]);
  await card.getByRole("button", { name: "Building with agents", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace"], "an answer chose a module that cannot be downloaded");
  await card.getByRole("button", { name: "Show all 9 modules" }).click();
  assert.equal((await moduleRows(card)).length, 9);
  // Math's pack is here already, so it can be turned on.
  await card.getByRole("switch", { name: "Math" }).click();
  const brain = card.getByRole("switch", { name: "Brain" });
  assert.ok(await brain.isDisabled());
  assert.equal(await brain.getAttribute("title"), "rika! could not reach GitHub to check for downloads");
  await card.getByRole("status").filter({ hasText: "Downloads: rika! could not reach GitHub to check for downloads." }).waitFor();
  await shot(page, "picker-offline");
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Restart rika! to finish" }).waitFor();
  assert.deepEqual([picker.installs, picker.posts], [[], [["workspace", "math"]]]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a failed download saves nothing and says why", async () => {
  const { page, card, context, picker, problems } = await open();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await context.route("**/api/packs/install", async (route) => {
    await held;
    await route.fulfill({ status: 503, json: { error: "rika! could not reach GitHub to check for downloads" } });
  });
  await card.getByRole("button", { name: "Get started" }).click();
  await card.getByRole("button", { name: "Building with agents", exact: true }).click();
  const trigger = card.getByRole("button", { name: "Continue", exact: true });
  await trigger.click();
  const cover = await assertDownloadCover(page);
  release();
  await cover.waitFor({ state: "hidden" });
  await card.getByRole("alert").filter({ hasText: "Could not save modules: rika! could not reach GitHub to check for downloads" }).waitFor();
  assert.deepEqual(picker.posts, []);
  assert.ok(await card.getByRole("button", { name: "Continue", exact: true }).isEnabled());
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Continue");
  assert.ok(await trigger.evaluate((node) => node === document.activeElement), "failed download did not restore its caller");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Settings module downloads share the full-window cover; reduced motion stays still and success restores focus", async () => {
  const { page, card, context, picker, problems } = await open();
  await card.getByRole("button", { name: "Skip setup" }).click();
  await card.waitFor({ state: "hidden" });
  await page.evaluate(() => { location.hash = "#settings/modules"; });
  const modules = page.getByRole("region", { name: "Modules", exact: true });
  await modules.getByRole("switch", { name: "Math", exact: true }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  picker.hold = true;
  await modules.getByRole("button", { name: "Save", exact: true }).click();
  const cover = await assertDownloadCover(page, { amount: "11.8 MB of 29.6 MB", value: 40, reduced: true });
  picker.hold = false;
  await cover.waitFor({ state: "hidden" });
  await modules.getByRole("status").filter({ hasText: "Restart rika! to finish" }).waitFor();
  assert.deepEqual(picker.installs, ["math"]);
  assert.deepEqual(picker.posts, [["workspace", "math"]]);
  await page.waitForFunction(() => !document.querySelector("dialog.module-download[open]") && document.activeElement !== document.body);
  assert.deepEqual(problems, []);
  await context.close();
});
