// The first-run welcome card and guided tour (Onboarding.svelte) in the real app against the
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
import { TEMPLATES, arrangement } from "../src/lib/home/templates.ts";

const GUIDE = "https://github.com/ZacharySF/kitty/blob/main/docs/GOOGLE_ONBOARDING.md";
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
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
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
 * further along (after the first run's restart, or done), `home` seeds the build's `ui.home`,
 * and `posts` collects every preference the page saves.
 */
async function open({ configured = false, identity = null, theme, google = {}, modules = {}, onboarding = {}, home, viewport = { width: 1440, height: 900 } } = {}) {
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
  // The 2D look keeps the home behind the card cheap to draw in a software-rendered browser.
  await routeBuild(context, { ...(theme ? { theme: { base: theme } } : {}), ui: { graph: { look: "2d" }, ...(home ? { home } : {}) } });
  const posts = [];
  await context.route("**/api/build/preferences", (route) => {
    posts.push(route.request().postDataJSON());
    return route.fallback();
  });
  if (SHOTS) context.setDefaultTimeout(180_000);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  const card = page.locator("dialog.onboarding");
  if (state.onboarding.welcome_completed && state.onboarding.tutorial_completed) await page.getByRole("region", { name: "Home widgets" }).waitFor();
  else await card.waitFor();
  return { page, card, context, saved, calls, problems, state, picker, posts };
}

/** The picker step with nothing to change: Continue goes on to Pick a home, Keep this home to the tour offer. */
async function pastModules(card) {
  await card.getByRole("heading", { name: "What will you use rika! for?" }).waitFor();
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Pick a home" }).waitFor();
  await card.getByRole("button", { name: "Keep this home" }).click();
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
}
/** Start locally, keep the modules, and land on Pick a home. */
async function toPickAHome(card) {
  await card.getByRole("button", { name: "Start locally" }).click();
  await card.getByRole("heading", { name: "What will you use rika! for?" }).waitFor();
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await card.getByRole("heading", { name: "Pick a home" }).waitFor();
}
const moduleRows = (card) => card.locator("[data-module]").evaluateAll((rows) => rows.map((row) => row.dataset.module));
const gallery = (scope) => scope.getByRole("radiogroup", { name: "Templates" });
const cardNames = (scope) => gallery(scope).getByRole("radio").evaluateAll((cards) => cards.map((card) => card.querySelector(":scope > .name").textContent));
/** How many cards stand side by side in the gallery's first row. */
const galleryColumns = (scope) => gallery(scope).getByRole("radio").evaluateAll((cards) => cards.filter((card) => Math.abs(card.getBoundingClientRect().top - cards[0].getBoundingClientRect().top) < 2).length);
/** Ctrl K, then its "Home templates". */
async function paletteTemplates(page) {
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").locator("input").first().fill("home templates");
  await page.getByRole("dialog").getByText("Home templates").first().click();
}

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

/** The welcome card is portrait: the still of the Brain on top, only words-light controls below. */
async function assertPortrait(page, card) {
  const box = await card.boundingBox();
  assert.ok(box.height > box.width, `the welcome card is ${box.width}x${box.height}, not portrait`);
  const image = card.locator("img.brain");
  await image.waitFor();
  await page.waitForFunction(() => document.querySelector("dialog.onboarding img.brain")?.complete);
  const { natural, top, height } = await image.evaluate((node) => ({ natural: node.naturalWidth, top: node.getBoundingClientRect().top, height: node.getBoundingClientRect().height }));
  assert.ok(natural > 0, "the Brain still did not load");
  assert.ok(top - box.y < 60 && height >= box.height * 0.45, "the Brain does not fill the top half");
  const text = await card.innerText();
  assert.doesNotMatch(text, /Apple/i);
  assert.doesNotMatch(text, /WELCOME TO YOUR WORKSPACE|LOCAL FIRST|Optional means optional|calm workspace/i);
}

test("unconfigured Google: the button waits for setup, Start locally asks what it is for, then offers the tour; Not now finishes", async () => {
  const { page, card, saved, problems, context, picker } = await open();
  await card.getByRole("heading", { name: "Welcome to rika!" }).waitFor();
  await assertPortrait(page, card);
  assert.ok(await card.getByRole("button", { name: "Continue with Google" }).isDisabled());
  assert.equal(await card.getByRole("link", { name: "setting up" }).getAttribute("href"), GUIDE);
  await shot(page, "welcome-unconfigured");
  await card.getByRole("button", { name: "Start locally" }).click();
  await pastModules(card);
  assert.deepEqual([picker.posts, picker.installs, picker.commands], [[], [], []], "an unchanged selection saved, downloaded or restarted");
  await assertPortrait(page, card);
  await shot(page, "welcome-tour-offer");
  await card.getByRole("button", { name: "Not now" }).click();
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  assert.deepEqual(problems, []);
  await context.close();
});

test("configured Google: connecting shows the browser hand-off and cancels cleanly", async () => {
  const { page, card, calls, problems, context } = await open({
    configured: true,
    google: {
      start: () => ({ json: { ticket: "t-1", url: "https://accounts.example.test/o/oauth2" } }),
      poll: () => ({ json: { status: "pending" } }),
    },
  });
  const google = card.getByRole("button", { name: "Continue with Google" });
  await google.waitFor();
  assert.ok(await google.isEnabled());
  assert.equal(await card.getByRole("link", { name: "setting up" }).count(), 0);
  await shot(page, "welcome-configured");
  await google.click();
  const link = card.getByRole("link", { name: "Open Google sign-in" });
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), "https://accounts.example.test/o/oauth2");
  assert.equal(await link.getAttribute("target"), "_blank");
  await card.getByRole("status").filter({ hasText: "Finish signing in in your browser." }).waitFor();
  await assertPortrait(page, card);
  await shot(page, "welcome-connecting");
  await card.getByRole("button", { name: "Cancel" }).click();
  await google.waitFor();
  assert.ok(calls.includes("cancel"), `sign-in was not cancelled: ${calls}`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Google connects: the card names the account and continues to the tour offer", async () => {
  const { page, card, problems, context } = await open({
    configured: true,
    google: {
      start: () => ({ json: { ticket: "t-2", url: "https://accounts.example.test/o/oauth2" } }),
      poll: (state) => {
        state.identity = { sub: "1", email: "ada@example.com", name: "Ada" };
        return { json: { status: "connected" } };
      },
    },
  });
  await card.getByRole("button", { name: "Continue with Google" }).click();
  await card.getByText("Signed in as ada@example.com").waitFor();
  await assertPortrait(page, card);
  await shot(page, "welcome-connected");
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  await pastModules(card);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Google errors: a failed start and a failed sign-in both say why and keep local mode", async () => {
  const { page, card, problems, context } = await open({
    configured: true,
    google: {
      start: () => ({ status: 502, json: { error: "Google did not answer. You can start locally." } }),
    },
  });
  await card.getByRole("button", { name: "Continue with Google" }).click();
  await card.getByRole("alert").filter({ hasText: "Google did not answer." }).waitFor();
  assert.ok(await card.getByRole("button", { name: "Start locally" }).isEnabled());
  await assertPortrait(page, card);
  await shot(page, "welcome-error");
  await context.close();

  const second = await open({
    configured: true,
    google: {
      start: () => ({ json: { ticket: "t-3", url: "https://accounts.example.test/o/oauth2" } }),
      poll: () => ({ json: { status: "error", error: "Sign-in was declined." } }),
    },
  });
  await second.card.getByRole("button", { name: "Continue with Google" }).click();
  await second.card.getByRole("alert").filter({ hasText: "Sign-in was declined." }).waitFor();
  await second.card.getByRole("button", { name: "Continue with Google" }).waitFor();
  assert.deepEqual([...problems, ...second.problems], []);
  await second.context.close();
});

test("skip from the welcome card completes onboarding at once", async () => {
  const { card, saved, context } = await open();
  await card.getByRole("button", { name: "Skip onboarding" }).click();
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  await context.close();
});

test("the tour walks every step to the finish card, which closes onboarding", async () => {
  const { page, card, saved, problems, context } = await open();
  await card.getByRole("button", { name: "Start locally" }).click();
  await pastModules(card);
  await card.getByRole("button", { name: "Show me around" }).click();
  const tour = card.locator(".tour-card");
  await tour.waitFor();
  assert.deepEqual(saved.at(-1), { welcome_completed: true });
  const progress = tour.getByRole("progressbar", { name: "Tour progress" });
  const total = Number(await progress.getAttribute("aria-valuemax"));
  assert.ok(total >= 5);
  await tour.getByRole("heading", { name: "Tabs and panels" }).waitFor();
  assert.ok(await tour.getByRole("button", { name: "Back" }).isDisabled());
  await page.waitForTimeout(300);
  await shot(page, "tour-step-1");
  for (let index = 1; index < total; index += 1) {
    await tour.getByRole("button", { name: "Next" }).click();
    await page.waitForFunction((value) => document.querySelector('.tour-card [role="progressbar"]')?.getAttribute("aria-valuenow") === String(value), index + 1);
    if (index === 2) { await page.waitForTimeout(300); await shot(page, "tour-step-3"); }
  }
  assert.doesNotMatch(await tour.innerText(), /FIELD GUIDE|MODULE OFF|·/);
  await tour.getByRole("button", { name: "Done" }).click();
  await card.getByRole("heading", { name: "You're set" }).waitFor();
  await card.getByText("The tour is in Settings, Account.").waitFor();
  await assertPortrait(page, card);
  await shot(page, "finish");
  await card.getByRole("button", { name: "Done" }).click();
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(saved.at(-1), { welcome_completed: true, tutorial_completed: true });
  assert.deepEqual(problems, []);
  await context.close();
});

test("a light theme shows the light still of the Brain", async () => {
  const { page, card, context } = await open({ theme: "speed" });
  await card.getByRole("heading", { name: "Welcome to rika!" }).waitFor();
  await page.waitForFunction(() => document.querySelector("dialog.onboarding img.brain")?.getAttribute("src") === "/art/brain-light.webp");
  await assertPortrait(page, card);
  await shot(page, "welcome-unconfigured-light");
  await card.getByRole("button", { name: "Start locally" }).click();
  await pastModules(card);
  await card.getByRole("button", { name: "Show me around" }).click();
  await card.locator(".tour-card").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "tour-step-1-light");
  await context.close();
});

test("the question preselects modules, the list shows the chosen ones with sizes and a total, and Continue downloads, saves and restarts by itself", async () => {
  const { page, card, saved, problems, context, picker } = await open({ modules: { desktop: true } });
  await card.getByRole("button", { name: "Start locally" }).click();
  await card.getByRole("heading", { name: "What will you use rika! for?" }).waitFor();
  assert.equal(await card.locator("img.brain").count(), 0, "the still of the Brain crowds the list");
  // Before anything is touched: every module without a download is on, downloads stay off.
  assert.deepEqual(await moduleRows(card), ["workspace"]);
  const total = card.locator(".total");
  assert.equal((await total.innerText()).trim(), "1 of 7 on, nothing to download");
  for (const name of ["Studying", "Finding a job", "Building with agents", "Notes and a calendar"])
    assert.equal(await card.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "false");
  await shot(page, "picker-question");

  await card.getByRole("button", { name: "Studying", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math"]);
  const math = card.locator('[data-module="math"]');
  assert.equal(await math.getByRole("switch", { name: "Math" }).getAttribute("aria-checked"), "true");
  assert.match(await math.innerText(), /Learn math with checked answers\s+29\.6 MB/);
  assert.doesNotMatch(await card.locator('[data-module="workspace"]').innerText(), /MB/, "a module without a download shows a size");
  assert.equal((await total.innerText()).trim(), "2 of 7 on, 29.6 MB to download");
  await card.getByRole("button", { name: "Building with agents", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math", "terminal", "brain"]);
  assert.equal((await total.innerText()).trim(), "4 of 7 on, 60.2 MB to download");
  await shot(page, "picker-list-sizes-total");

  await card.getByRole("button", { name: "Show all 7 modules" }).click();
  assert.equal((await moduleRows(card)).length, 7);
  // Every line says what you do, in one line, with no full stop.
  for (const line of await card.locator(".about").allInnerTexts()) assert.match(line, /^[A-Z][^.]*$/, line);
  await shot(page, "picker-show-all");
  // A switch is the last word: off stays off, and its row stays in sight.
  await card.getByRole("button", { name: "Show only chosen" }).click();
  await card.getByRole("switch", { name: "Terminal" }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math", "terminal", "brain"]);
  assert.equal((await total.innerText()).trim(), "3 of 7 on, 31.2 MB to download");

  picker.hold = true;
  await card.getByRole("button", { name: "Continue", exact: true }).click();
  const cover = await assertDownloadCover(page, { amount: "11.8 MB of 31.2 MB", value: 38 });
  // The picker remains disabled underneath, but is intentionally absent from the accessibility tree.
  const bar = math.getByRole("progressbar", { name: "Math engine download", includeHidden: true });
  assert.equal(await bar.getAttribute("aria-valuenow"), "40");
  assert.ok(await card.getByRole("button", { name: "Continue", exact: true, includeHidden: true }).isDisabled());
  assert.ok(await card.getByRole("button", { name: "Skip onboarding", includeHidden: true }).isDisabled(), "Skip leaves a download behind");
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

test("after the restart the welcome reopens at Pick a home, or at the tour offer once the home was offered", async () => {
  {
    const { card, problems, context } = await open({ onboarding: { welcome_completed: true } });
    await card.getByRole("heading", { name: "Pick a home" }).waitFor();
    assert.equal(await card.getByRole("heading", { name: "What will you use rika! for?" }).count(), 0);
    await card.getByRole("button", { name: "Keep this home" }).click();
    await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  }
  const { card, problems, context } = await open({ onboarding: { welcome_completed: true }, home: { template_offered: true } });
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.equal(await card.getByRole("heading", { name: "Pick a home" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Pick a home: the suggested template leads, a group chip filters, arrows choose and Enter uses it", async () => {
  const { page, card, posts, problems, context } = await open();
  await toPickAHome(card);
  // Only Workspace is on, so Rika suggests Minimal: first, marked and chosen.
  const names = await cardNames(card);
  assert.equal(names.length, TEMPLATES.length);
  assert.equal(names[0], "Minimal");
  const minimal = gallery(card).getByRole("radio", { name: "Minimal" });
  assert.equal(await minimal.getAttribute("aria-checked"), "true");
  assert.match(await minimal.textContent(), /Suggested/);
  await card.getByRole("button", { name: "Use Minimal" }).waitFor();
  assert.ok((await galleryColumns(card)) >= 3, "the wide card shows three or more cards a row");
  await shot(page, "pick-a-home");

  const chips = card.getByRole("group", { name: "Template groups" });
  assert.equal(await chips.getByRole("button", { name: "All", exact: true }).getAttribute("aria-pressed"), "true");
  await chips.getByRole("button", { name: "Chat", exact: true }).click();
  assert.equal(await chips.getByRole("button", { name: "Chat", exact: true }).getAttribute("aria-pressed"), "true");
  assert.deepEqual(await cardNames(card), TEMPLATES.filter((item) => item.group === "chat").map((item) => item.name));
  assert.equal((await cardNames(card)).length, 6);
  // Minimal is not in Chat: the first card is chosen instead, and the button follows.
  await card.getByRole("button", { name: "Use Ask Rika" }).waitFor();

  // Keyboard: Tab from the last chip enters the grid on the chosen card (one tab stop); arrows choose; Enter uses.
  assert.equal(await gallery(card).locator('[role="radio"][tabindex="0"]').count(), 1);
  await chips.getByRole("button", { name: "Focus", exact: true }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector(":scope > .name")?.textContent), "Ask Rika");
  await page.keyboard.press("ArrowRight");
  const learn = gallery(card).getByRole("radio", { name: "Learn with Rika" });
  assert.equal(await learn.getAttribute("aria-checked"), "true");
  assert.ok(await learn.evaluate((node) => node === document.activeElement));
  await card.getByRole("button", { name: "Use Learn with Rika" }).waitFor();
  await page.keyboard.press("Enter");
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  const learnChat = TEMPLATES.find((item) => item.id === "learn-chat");
  assert.deepEqual(posts, [arrangement(learnChat)]);
  assert.equal(posts[0].ui.home.start, "chat");
  assert.equal(posts[0].ui.home.template, "learn-chat");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Pick a home: Use names the chosen template; Keep this home only marks the offer made", async () => {
  {
    const { card, posts, problems, context } = await open();
    await toPickAHome(card);
    await card.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "Chat", exact: true }).click();
    await gallery(card).getByRole("radio", { name: "Learn with Rika" }).click();
    await card.getByRole("button", { name: "Use Learn with Rika" }).click();
    await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
    assert.deepEqual(posts.map((post) => [post.ui.home.start, post.ui.home.template]), [["chat", "learn-chat"]]);
    assert.deepEqual(problems, []);
    await context.close();
  }
  const { card, posts, problems, context } = await open();
  await card.getByRole("button", { name: "Start locally" }).click();
  await pastModules(card);
  assert.deepEqual(posts, [{ ui: { home: { template_offered: true } } }]);
  await card.getByRole("button", { name: "Show me around" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Pick a home says what failed when the home cannot be saved, and stays", async () => {
  const { card, context, problems } = await open();
  await context.route("**/api/build/preferences", (route) => route.fulfill({ status: 500, json: { detail: "disk full" } }));
  await toPickAHome(card);
  await card.getByRole("button", { name: "Use Minimal" }).click();
  await card.getByRole("alert").filter({ hasText: "Could not save Minimal as your home" }).waitFor();
  await card.getByRole("heading", { name: "Pick a home" }).waitFor();
  await card.getByRole("button", { name: "Keep this home" }).click();
  await card.getByRole("alert").filter({ hasText: "Could not save this home" }).waitFor();
  assert.equal(await card.getByRole("heading", { name: "Take a quick tour?" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Pick a home at 390px: two cards a row and no sideways scroll", async () => {
  const { page, card, problems, context } = await open({ viewport: { width: 390, height: 844 } });
  await toPickAHome(card);
  assert.equal(await galleryColumns(card), 2);
  const sideways = await card.evaluate((node) => [node, ...node.querySelectorAll("*")].filter((child) => child.scrollWidth > child.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(child).overflowX)).map((child) => child.className));
  assert.deepEqual(sideways, [], "something in the card scrolls sideways");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shot(page, "pick-a-home-390");
  assert.deepEqual(problems, []);
  await context.close();
});

// The gallery's views (TemplateGallery.svelte, home/templatePick.ts): Grid, List, Carousel and Help me pick.
const views = (scope) => scope.getByRole("group", { name: "Template view" });
const viewPosts = (posts) => posts.filter((post) => post.ui?.home?.template_view).map((post) => post.ui.home.template_view);
const template = (id) => TEMPLATES.find((item) => item.id === id);
/** Elements in `scope` that scroll sideways, by class. */
const sidewaysIn = (scope) => scope.evaluate((node) => [node, ...node.querySelectorAll("*")].filter((child) => child.scrollWidth > child.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(child).overflowX)).map((child) => child.className));

test("List view: names by group beside one big preview; arrows, type-ahead and Enter use, and the view is remembered", async () => {
  const { page, card, posts, problems, context } = await open();
  await toPickAHome(card);
  await views(card).getByRole("button", { name: "List", exact: true }).click();
  assert.deepEqual(viewPosts(posts), ["list"]);
  const names = card.getByRole("listbox", { name: "Templates" });
  await names.waitFor();
  assert.deepEqual(await names.getByRole("group").evaluateAll((groups) => groups.map((group) => group.getAttribute("aria-labelledby") && document.getElementById(group.getAttribute("aria-labelledby")).textContent)),
    ["Chat", "Study", "Career", "Build", "Plan", "Focus"]);
  assert.equal(await names.getByRole("option").count(), TEMPLATES.length);
  assert.equal(await names.getByRole("option", { selected: true }).textContent(), "Minimal");
  // The big preview names it, what it uses and where Rika stands; the gallery's own Use replaces the card's.
  const big = card.locator(".big");
  assert.equal(await big.locator(".preview").count(), 1);
  assert.match(await big.textContent(), /Minimal.*Today and a quick note, nothing else.*Uses Workspace.*Rika on the left/s);
  assert.equal(await card.getByRole("button", { name: "Use Minimal" }).count(), 1);
  await card.getByRole("button", { name: "Keep this home" }).waitFor();
  await shot(page, "pick-a-home-list");

  await names.focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await names.getByRole("option", { selected: true }).textContent(), "Planner");
  assert.match(await big.textContent(), /Planner/);
  await page.keyboard.press("z");
  assert.equal(await names.getByRole("option", { selected: true }).textContent(), "Zen");
  assert.match(await big.textContent(), /Rika in the drawer/);
  await page.keyboard.press("Enter");
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(posts.at(-1), arrangement(template("zen")));
  assert.deepEqual(problems, []);
  await context.close();
});

test("Carousel view: one big preview with its neighbours peeking; arrows move round, Enter uses", async () => {
  const { page, card, posts, problems, context } = await open({ home: { template_view: "carousel" } });
  await toPickAHome(card);
  const strip = gallery(card);
  const centred = () => strip.getByRole("radio", { checked: true }).getAttribute("aria-label");
  assert.equal(await centred(), "Minimal");
  await card.getByText(`1 of ${TEMPLATES.length}`).waitFor();
  // The middle card and one each side show; the rest are out of sight.
  const seen = await strip.getByRole("radio").evaluateAll((cards) => cards.filter((node) => getComputedStyle(node).visibility === "visible").length);
  assert.equal(seen, 3);
  await shot(page, "pick-a-home-carousel");
  assert.ok(parseFloat(await strip.getByRole("radio", { checked: true }).evaluate((node) => getComputedStyle(node).transitionDuration)) > 0.05, "with full motion the cards slide");

  await strip.getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await centred(), "Student");
  assert.ok(await strip.getByRole("radio", { name: "Student" }).evaluate((node) => node === document.activeElement));
  await card.getByText(`2 of ${TEMPLATES.length}`).waitFor();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await centred(), TEMPLATES.at(-1).name, "Left from the first wraps to the last");
  await card.getByRole("button", { name: "Use " + TEMPLATES.at(-1).name }).waitFor();
  await page.keyboard.press("Enter");
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(posts, [arrangement(TEMPLATES.at(-1))]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Carousel view stands still under reduced motion", async () => {
  const { card, problems, context } = await open({ home: { template_view: "carousel" } });
  await card.page().emulateMedia({ reducedMotion: "reduce" });
  await toPickAHome(card);
  const durations = await gallery(card).getByRole("radio").evaluateAll((cards) => [...new Set(cards.map((node) => getComputedStyle(node).transitionDuration))]);
  // The app's reduced-motion rule leaves at most a 1ms transition: nothing visibly slides.
  assert.ok(durations.every((value) => value.split(",").every((part) => parseFloat(part) <= 0.001)), `the cards still slide: ${durations}`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Help me pick: three answers point to one template; Use posts its arrangement, See others opens its group", async () => {
  const { page, card, posts, problems, context } = await open();
  await toPickAHome(card);
  await views(card).getByRole("button", { name: "Help me pick", exact: true }).click();
  assert.equal(await card.getByRole("group", { name: "Template groups" }).count(), 0, "the questions replace the group pills");
  // The answers start from Rika's suggestion: Minimal is Plan, Rika on the left, widgets.
  await card.getByRole("button", { name: "Use Minimal" }).waitFor();
  assert.equal(await card.getByRole("button", { name: /^Use / }).count(), 1, "one Use: the suggestion's");
  await card.getByRole("combobox", { name: "What do you mostly do?" }).click();
  await page.getByRole("option", { name: "Study", exact: true }).click();
  await card.getByRole("button", { name: "Use Student" }).waitFor();
  const sit = async (label) => {
    await card.getByRole("combobox", { name: "Where should Rika sit?" }).click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  await card.getByRole("combobox", { name: "Where should Rika sit?" }).click();
  assert.deepEqual((await page.getByRole("option").allTextContents()).map((text) => text.replace("✓", "").trim()), ["Left", "Middle", "Right", "Top", "Floating"]);
  await page.getByRole("option", { name: "Right", exact: true }).click();
  await card.getByRole("button", { name: "Use Exam week" }).waitFor();
  await card.getByRole("group", { name: "Open on" }).getByRole("button", { name: "Chat" }).click();
  await sit("Left");
  await card.getByRole("button", { name: "Use Learn with Rika" }).waitFor();
  await shot(page, "pick-a-home-help-me-pick");
  await card.getByRole("button", { name: "Use Learn with Rika" }).click();
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(viewPosts(posts), ["pick"]);
  assert.deepEqual(posts.at(-1), arrangement(template("learn-chat")));
  assert.deepEqual(problems, []);
  await context.close();

  {
    const { card, posts, problems, context } = await open({ home: { template_view: "pick" } });
    await toPickAHome(card);
    await card.getByRole("combobox", { name: "What do you mostly do?" }).click();
    await card.page().getByRole("option", { name: "Build", exact: true }).click();
    await card.getByRole("button", { name: "Use Builder" }).waitFor();
    await card.getByRole("button", { name: "See others" }).click();
    const chips = card.getByRole("group", { name: "Template groups" });
    assert.equal(await chips.getByRole("button", { name: "Build", exact: true }).getAttribute("aria-pressed"), "true");
    assert.deepEqual(await cardNames(card), TEMPLATES.filter((item) => item.group === "build").map((item) => item.name));
    assert.equal(await views(card).getByRole("button", { name: "Grid" }).getAttribute("aria-pressed"), "true");
    assert.deepEqual(viewPosts(posts), ["grid"]);
    assert.deepEqual(problems, []);
    await context.close();
  }

  {
    // No template stands Rika on top or floating: the best one by group and start is used with Rika moved there.
    const { page, card, posts, problems, context } = await open({ home: { template_view: "pick" } });
    await toPickAHome(card);
    await card.getByRole("combobox", { name: "What do you mostly do?" }).click();
    await page.getByRole("option", { name: "Focus", exact: true }).click();
    await card.getByRole("combobox", { name: "Where should Rika sit?" }).click();
    await page.getByRole("option", { name: "Top", exact: true }).click();
    await card.getByRole("button", { name: "Use Deep work" }).waitFor();
    assert.equal(await card.locator(".answer .preview").getAttribute("data-side"), "top", "the answer's picture puts Rika on top");
    await card.getByRole("button", { name: "Use Deep work" }).click();
    await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
    const expected = arrangement(template("deep-work"));
    expected.ui.home.rika_side = "top";
    assert.deepEqual(posts.at(-1), expected);
    assert.deepEqual(problems, []);
    await context.close();
  }
});

test("Search narrows every view by name, about or group; Escape in it clears it and keeps the card open", async () => {
  const { page, card, problems, context } = await open();
  await toPickAHome(card);
  const search = card.getByRole("searchbox", { name: "Search templates" });
  await search.fill("flashcards");
  assert.deepEqual(await cardNames(card), ["Exam week", "Memorising"]);
  await card.getByRole("button", { name: "Use Exam week" }).waitFor();
  await card.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "Focus", exact: true }).click();
  await card.getByRole("status").filter({ hasText: "No templates match “flashcards”." }).waitFor();
  await card.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "All", exact: true }).click();
  await search.fill("career");
  assert.deepEqual(await cardNames(card), TEMPLATES.filter((item) => item.group === "career" || /career/i.test(item.name + item.about)).map((item) => item.name));

  await views(card).getByRole("button", { name: "List", exact: true }).click();
  await search.fill("zen");
  assert.deepEqual(await card.getByRole("listbox", { name: "Templates" }).getByRole("option").allTextContents(), ["Zen"]);
  await views(card).getByRole("button", { name: "Carousel", exact: true }).click();
  assert.deepEqual(await gallery(card).getByRole("radio").evaluateAll((cards) => cards.map((node) => node.getAttribute("aria-label"))), ["Zen"]);
  await search.fill("pairing");
  await views(card).getByRole("button", { name: "Help me pick", exact: true }).click();
  await card.getByRole("button", { name: "Use Pairing" }).waitFor();

  await search.focus();
  await page.keyboard.press("Escape");
  assert.equal(await search.inputValue(), "");
  await card.getByRole("heading", { name: "Pick a home" }).waitFor();
  assert.ok(await card.evaluate((node) => node.open), "Escape cleared the search and left the card open");
  await card.getByRole("button", { name: "Use Minimal" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Featured shows the eight hand-picked templates; Names only and Blocks change how they are drawn", async () => {
  const { page, card, posts, problems, context } = await open();
  await toPickAHome(card);
  await card.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "Featured", exact: true }).click();
  assert.deepEqual(await cardNames(card), ["Ask Rika", "Learn with Rika", "Student", "Career", "Builder", "Planner", "Deep work", "Zen"]);
  assert.equal(await gallery(card).locator(".preview").count(), 8);
  assert.ok(await gallery(card).locator(".preview .widget").first().evaluate((node) => node.textContent.trim().length > 0), "wireframes name their widgets");

  await card.getByRole("button", { name: "Preview style" }).click();
  await page.getByRole("menuitemradio", { name: "Blocks" }).click();
  assert.equal(await gallery(card).locator(".preview.plain").count(), 8);
  assert.deepEqual(await gallery(card).locator(".preview .widget, .preview .name, .preview .ask").evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()).filter(Boolean)), [], "blocks carry no words");
  await shot(page, "pick-a-home-blocks");

  await card.getByRole("button", { name: "Preview style" }).click();
  assert.equal(await page.getByRole("menuitemradio", { name: "Blocks" }).getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "Names only" }).click();
  assert.equal(await card.locator(".preview").count(), 0, "names only draws no pictures");
  assert.equal(await gallery(card).getByRole("radio").count(), 8);
  for (const view of ["List", "Carousel", "Help me pick"]) {
    await views(card).getByRole("button", { name: view, exact: true }).click();
    assert.equal(await card.locator(".preview").count(), 0, `${view} draws no pictures with names only`);
  }
  await shot(page, "pick-a-home-names");
  assert.deepEqual(posts.filter((post) => post.ui?.home?.template_preview).map((post) => post.ui.home.template_preview), ["blocks", "names"]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("the keyboard alone searches, switches to List, chooses and uses a template", async () => {
  const { page, card, posts, problems, context } = await open();
  await toPickAHome(card);
  await card.getByRole("searchbox", { name: "Search templates" }).focus();
  await page.keyboard.type("deep");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Grid");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await card.getByRole("listbox", { name: "Templates" }).waitFor();
  let stops = 0;
  while (stops++ < 20 && (await page.evaluate(() => document.activeElement?.getAttribute("role"))) !== "listbox") await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "listbox", "Tab reaches the names");
  assert.equal(await card.getByRole("option", { selected: true }).textContent(), "Deep work");
  await page.keyboard.press("Enter");
  await card.getByRole("heading", { name: "Take a quick tour?" }).waitFor();
  assert.deepEqual(posts.at(-1), arrangement(template("deep-work")));
  assert.deepEqual(problems, []);
  await context.close();
});

test("every gallery view fits 390px with no sideways scroll", async () => {
  const { page, card, problems, context } = await open({ viewport: { width: 390, height: 844 } });
  await toPickAHome(card);
  for (const view of ["Grid", "List", "Carousel", "Help me pick"]) {
    await views(card).getByRole("button", { name: view, exact: true }).click();
    assert.deepEqual(await views(card).getByRole("button", { pressed: true }).allTextContents(), [view]);
    assert.deepEqual(await sidewaysIn(card), [], `${view}: something in the card scrolls sideways`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${view}: the page scrolls sideways`);
    const wider = await card.evaluate((node) => [...node.querySelectorAll(".bar, .split, .quiz, .caption, .groups")].filter((child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).map((child) => child.className));
    assert.deepEqual(wider, [], `${view}: a row is wider than the card`);
    await shot(page, `pick-a-home-390-${view.toLowerCase().replaceAll(" ", "-")}`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("the library dialog remembers the view: List draws its own Use, which arranges home", async () => {
  const { page, posts, problems, context } = await open({ onboarding: { welcome_completed: true, tutorial_completed: true }, home: { template_view: "list" }, viewport: { width: 1568, height: 942 } });
  await page.getByRole("region", { name: "Home template" }).getByRole("button", { name: "Other templates" }).click();
  const library = page.getByRole("dialog", { name: "Home templates" });
  await library.waitFor();
  const names = library.getByRole("listbox", { name: "Templates" });
  await names.getByRole("option", { name: "Calm" }).click();
  assert.equal(await library.getByRole("button", { name: /^Use / }).count(), 1, "no second Use in the footer");
  // The big preview fits the dialog, so Use is in sight without scrolling.
  const fit = await library.evaluate((dialog) => {
    const box = dialog.getBoundingClientRect();
    const preview = dialog.querySelector(".big .preview").getBoundingClientRect();
    const use = [...dialog.querySelectorAll("button")].find((node) => node.textContent.startsWith("Use ")).getBoundingClientRect();
    return { scrolls: dialog.scrollHeight > dialog.clientHeight + 1, preview: preview.bottom <= box.bottom, use: use.bottom <= Math.min(box.bottom, innerHeight) };
  });
  assert.deepEqual(fit, { scrolls: false, preview: true, use: true });
  // One surface: the names and the preview are not boxes in the dialog's box; a hairline divides them.
  const boxes = await library.evaluate((dialog) => [dialog.querySelector('[role="listbox"]'), dialog.querySelector(".big .preview")].map((node) => {
    const style = getComputedStyle(node);
    return [style.borderTopWidth, style.boxShadow];
  }));
  assert.deepEqual(boxes, [["0px", "none"], ["0px", "none"]]);
  assert.equal(await library.locator(".big").evaluate((node) => getComputedStyle(node).borderLeftWidth), "1px");
  await shot(page, "template-library-list");
  await library.getByRole("button", { name: "Use Calm" }).click();
  await library.waitFor({ state: "hidden" });
  assert.deepEqual(posts, [arrangement(template("calm"))]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("every chat template's miniature shows its whole question, at 1568px and 390px", async () => {
  const { page, problems, context } = await open({ onboarding: { welcome_completed: true, tutorial_completed: true }, viewport: { width: 1568, height: 942 } });
  await page.getByRole("region", { name: "Home template" }).getByRole("button", { name: "Other templates" }).click();
  const library = page.getByRole("dialog", { name: "Home templates" });
  await library.waitFor();
  const chats = TEMPLATES.filter((item) => item.home.start === "chat");
  for (const width of [1568, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 942 });
    await library.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "Chat", exact: true }).click();
    const questions = await gallery(library).locator('.preview[data-start="chat"]').evaluateAll((previews) => previews.map((preview) => {
      const box = preview.getBoundingClientRect();
      const ask = preview.querySelector(".ask");
      const line = ask.getBoundingClientRect();
      // The prompts in sight are whole pills inside the picture (at least one), never half a row.
      const row = preview.querySelector(".prompts").getBoundingClientRect();
      const pills = [...preview.querySelectorAll(".prompt > span")].map((pill) => pill.getBoundingClientRect()).filter((pill) => pill.width && pill.left < row.right - 1);
      const prompts = pills.length > 0 && pills.every((pill) => pill.top >= Math.max(box.top, row.top) - 0.5 && pill.bottom <= Math.min(box.bottom - 1, row.bottom) + 0.5 && pill.right <= row.right + 0.5);
      return { ask: ask.textContent, inside: line.top >= box.top && line.bottom <= box.bottom && line.left >= box.left && line.right <= box.right, cut: ask.scrollWidth > ask.clientWidth + 1 || ask.scrollHeight > ask.clientHeight + 1, prompts };
    }));
    assert.deepEqual(questions, chats.map((item) => ({ ask: item.ask, inside: true, cut: false, prompts: true })), `a question or prompt is cut at ${width}px`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("Other templates opens the library dialog; Escape closes it and focus returns", async () => {
  const { page, problems, context } = await open({ onboarding: { welcome_completed: true, tutorial_completed: true } });
  const offer = page.getByRole("region", { name: "Home template" });
  const other = offer.getByRole("button", { name: "Other templates" });
  await other.click();
  const library = page.getByRole("dialog", { name: "Home templates" });
  await library.waitFor();
  assert.equal((await cardNames(library)).length, TEMPLATES.length);
  await library.getByRole("group", { name: "Template groups" }).getByRole("button", { name: "Chat", exact: true }).click();
  assert.equal((await cardNames(library)).length, 6);
  await shot(page, "template-library");
  await page.keyboard.press("Escape");
  await library.waitFor({ state: "hidden" });
  assert.ok(await other.evaluate((node) => node === document.activeElement), "focus is back on Other templates");

  // Using one keeps the offer's applied line, with Undo and Done.
  await other.click();
  await library.waitFor();
  await library.getByRole("radio", { name: "Career", exact: true }).dblclick();
  await library.waitFor({ state: "hidden" });
  await offer.getByText("Career is arranged.").waitFor();
  await offer.getByRole("button", { name: "Undo" }).waitFor();
  await offer.getByRole("button", { name: "Done" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Ctrl K Home templates opens the same library after the offer; Escape closes it and focus returns", async () => {
  const { page, posts, problems, context } = await open({ onboarding: { welcome_completed: true, tutorial_completed: true }, home: { template_offered: true } });
  assert.equal(await page.getByRole("region", { name: "Home template" }).count(), 0);
  // The widgets' first loads redraw their controls; pick one once they have settled.
  await page.waitForLoadState("networkidle");
  // Something on home has focus before Ctrl K (a widget control: Rika's panel redraws while the
  // library is open); it has it again after the library closes.
  const before = await page.evaluate(() => {
    const target = document.querySelector('[data-tutorial="home"] [aria-label="Home widgets"] :is(button, a[href])');
    target.dataset.before = "";
    target.focus();
    return target.textContent;
  });
  await paletteTemplates(page);
  const library = page.getByRole("dialog", { name: "Home templates" });
  await library.waitFor();
  assert.ok(await library.evaluate((node) => node.contains(document.activeElement)), "focus moved into the library");
  await page.keyboard.press("Escape");
  await library.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => document.querySelector("dialog[open]")), null);
  // The dialog's close event, which hands focus back, comes a task after it hides.
  const back = await page.waitForFunction(() => document.activeElement?.hasAttribute("data-before"), null, { timeout: 3000 }).then(() => true, () => false);
  assert.ok(back, `focus is back on ${before}`);
  assert.deepEqual(posts, [], "Escape saved nothing");

  await paletteTemplates(page);
  await library.waitFor();
  await library.getByRole("button", { name: /^Use / }).click();
  await library.waitFor({ state: "hidden" });
  assert.equal(posts.length, 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("in a browser the card says to restart, and Continue goes on to the tour offer", async () => {
  const { page, card, saved, problems, context, picker } = await open();
  await card.getByRole("button", { name: "Start locally" }).click();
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
  await card.getByRole("heading", { name: "Pick a home" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("offline the bundled list still shows; a module that needs a download cannot be chosen", async () => {
  const { page, card, problems, context, picker } = await open({ modules: { offline: true, ready: ["math"] } });
  await card.getByRole("button", { name: "Start locally" }).click();
  await card.getByRole("button", { name: "Studying", exact: true }).waitFor();
  // Math's pack is here already, so it is a module without a download.
  assert.deepEqual(await moduleRows(card), ["workspace", "math"]);
  await card.getByRole("button", { name: "Building with agents", exact: true }).click();
  assert.deepEqual(await moduleRows(card), ["workspace", "math"], "an answer chose a module that cannot be downloaded");
  await card.getByRole("button", { name: "Show all 7 modules" }).click();
  assert.equal((await moduleRows(card)).length, 7);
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
  await card.getByRole("button", { name: "Start locally" }).click();
  await card.getByRole("button", { name: "Studying", exact: true }).click();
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
  await card.getByRole("button", { name: "Skip onboarding" }).click();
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

test("onboarding theme downloads use the same modal, then restore the theme switch", async () => {
  const { page, card, context, picker, problems } = await open();
  await card.getByRole("button", { name: "Start locally" }).click();
  await card.getByRole("button", { name: "Show all 7 modules" }).click();
  const themes = card.getByRole("switch", { name: "Themes", exact: true });
  if (await themes.getAttribute("aria-checked") === "true") await themes.click();
  await page.waitForFunction(() => document.querySelector('[data-themes] [role="switch"]')?.getAttribute("aria-checked") === "false");
  picker.hold = true;
  await themes.click();
  const cover = await assertDownloadCover(page);
  picker.hold = false;
  await cover.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.querySelector('[data-themes] [role="switch"]')?.getAttribute("aria-checked") === "true");
  assert.deepEqual(picker.installs, ["themes"]);
  assert.deepEqual(picker.posts, [], "a theme choice unexpectedly saved worker modules");
  assert.ok(await themes.evaluate((node) => node === document.activeElement), "theme download did not restore its switch");
  assert.deepEqual(problems, []);
  await context.close();
});
