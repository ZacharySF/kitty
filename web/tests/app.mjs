// The real app in a real browser, for tests of whole pages: `kitty-web --demo` (a disposable synthetic workspace; no
// private data is read), a Vite dev server in front of it, and pages opened as a returning user. Each page has its own
// layer of build preferences, so one test's theme or layout never reaches another's.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/<name>.browser.test.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { patchReply, routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

export const DESKTOP = { width: 1568, height: 942 };
/** The native window's default inner size (desktop/src/main.rs). */
export const WINDOW = { width: 1280, height: 850 };
export const PHONE = { width: 390, height: 844 };

export async function startApp() {
  const kitty = await startKitty();
  const server = await startHarness(kitty.origin);
  const base = server.resolvedUrls.local[0];
  // The Brain needs WebGL, drawn in software where there is no GPU. (Drawing the whole page that way, --use-angle=swiftshader,
  // is several times slower.) Voice tests use Chromium's fake microphone.
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader",
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  /**
   * A fresh profile on `hash`, its first-run guide done. `modules` replaces the enabled modules (`[]` is a core-only
   * workspace); `build` seeds the preferences, and what the page saves lands in the returned `prefs`; `theme` is a
   * theme id; `storage` seeds localStorage on the first load; `setup(context)` adds routes before the page loads.
   */
  async function open(hash, { viewport = WINDOW, modules, theme, storage, setup, build, touch = false, reducedMotion, timezoneId } = {}) {
    const context = await browser.newContext({ viewport, hasTouch: touch, reducedMotion, timezoneId });
    await kitty.authorize(context);
    await context.route("**/api/account", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
        : route.continue(),
    );
    const prefs = await routeBuild(context, { ...structuredClone(build ?? {}), ...(theme ? { theme: { base: theme } } : {}) });
    if (storage)
      await context.addInitScript((entries) => {
        // Only the first load is seeded: a reload keeps what the page saved since.
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
      }, storage);
    if (modules)
      await context.route("**/api/bootstrap", (route) => patchReply(route, (body) => ({ ...body, modules: { ...body.modules, enabled: modules, configured: modules } })));
    // The demo's urgent goal match would toast over the corner of every page.
    await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
    await setup?.(context);
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(new URL(`#${hash}`, base).href);
    return { page, problems, context, prefs };
  }
  return {
    open,
    kitty,
    base,
    browser,
    async stop() {
      await browser.close();
      await server.close();
      await kitty.stop();
    },
  };
}

/** Brings the sidebar out over the page, as the pointer does at the window's left edge. */
export async function reachBar(page) {
  await page.mouse.move(400, 300);
  await page.mouse.move(4, 300);
  await page.locator(".side:is(.out, .beside)").waitFor();
}
/** Goes to a place (`name`) through the sidebar. */
export async function goTo(page, name, options) {
  await reachBar(page);
  await page.getByRole("navigation", { name: "Places" }).getByRole("link", { name, exact: true }).click(options);
}
/** Ctrl + K: the search over the page, with the keyboard in its field. */
export async function openSearch(page) {
  await page.keyboard.press("Control+k");
  return searchField(page);
}
/** The search's field, once it is open and has the keyboard. */
export async function searchField(page) {
  await page.waitForFunction(() => document.activeElement?.matches("dialog.search input"));
  return page.getByRole("combobox", { name: "Search", exact: true });
}
/** The search is gone. */
export const searchGone = (page) => page.locator("dialog.search").waitFor({ state: "detached" });

export const rect = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());

/** Polls until `read()` (a preference the page saved into its build layer) equals `value`. */
export async function prefIs(read, value, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (JSON.stringify(read()) === JSON.stringify(value)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.deepEqual(read(), value, what);
}
