// The app shell (top bar, Rika's side panel) in a real browser against the disposable
// synthetic backend (`kitty-web --demo`); no private workspace is read.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/shell.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { announcement, authorize, exchange } from "./kittyServer.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const repository = fileURLToPath(new URL("../..", import.meta.url));
const VIEWPORT = { width: 1568, height: 942 };

let backend;
let secret;
let server;
let browser;
let base;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

before(async () => {
  backend = spawn("uv", ["run", "--quiet", "kitty-web", "--demo", "--port", String(await freePort())], {
    cwd: repository,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const { origin, code } = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`demo backend did not start:\n${output}`)), 120_000);
    const read = (chunk) => {
      output += chunk;
      const found = announcement(output);
      if (found) { clearTimeout(timer); resolve(found); }
    };
    backend.stdout.on("data", read);
    backend.stderr.on("data", read);
    backend.once("exit", (code) => { clearTimeout(timer); reject(new Error(`demo backend exited (${code}):\n${output}`)); });
  });
  secret = await exchange(origin, code);
  server = await createServer({
    root,
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      proxy: {
        "/api": {
          target: origin,
          changeOrigin: true,
          ws: true,
          configure: (proxy) => { for (const event of ["proxyReq", "proxyReqWs"]) proxy.on(event, (request) => request.setHeader("Origin", origin)); },
        },
      },
    },
  });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  backend?.kill();
});

/** A returning user's fresh profile on `hash`, with its own build layer (plus `build`) and no Rika alerts toasting. */
async function open(hash, build = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  await authorize(context, secret);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, build);
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  return { page, problems, context };
}
const rect = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());
/** Records whether the page claimed the last Ctrl + R (a browser would reload otherwise). Registered after
 *  the app's own window listeners, so in the capture phase it runs after them and before any element's. */
const watchReload = (page) => page.evaluate(() => window.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "r") window.__reloadClaimed = event.defaultPrevented;
}, { capture: true }));

describe("shell: Settings in the top bar", () => {
  test("a Settings icon button sits right of search at the bar's end and opens Settings", async () => {
    const { page, problems, context } = await open("calendar");
    const bar = page.getByRole("group", { name: "Workspace controls" });
    const search = bar.getByRole("button", { name: /^Search pages/ });
    const settings = bar.getByRole("button", { name: "Settings", exact: true });
    await settings.waitFor();
    assert.ok(await settings.getAttribute("title"), "the Settings button has no tooltip");
    assert.equal((await settings.innerText()).trim(), "", "the Settings button carries words, not an icon");
    const [searchBox, settingsBox, barBox] = await Promise.all([rect(search), rect(settings), rect(page.locator(".system-bar"))]);
    assert.ok(settingsBox.left >= searchBox.right - 1, `Settings (${settingsBox.left}) is not right of search (${searchBox.right})`);
    assert.ok(Math.abs((settingsBox.top + settingsBox.bottom) / 2 - (searchBox.top + searchBox.bottom) / 2) <= 2, "Settings is not on search's row");
    assert.ok(barBox.right - settingsBox.right <= 40, `Settings is not at the bar's end (${barBox.right - settingsBox.right}px short)`);
    await settings.click();
    await page.waitForFunction(() => location.hash.startsWith("#settings"));
    await page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
    assert.equal(await settings.getAttribute("aria-current"), "page");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("shell: Rika side panel", () => {
  test("Ctrl + R floats Rika in the bottom right without reloading; Dock to the side docks her at home's width; Ctrl + R or Escape closes her", async () => {
    const { page, problems, context } = await open("today");
    const home = page.locator(".home .rika-panel");
    await home.waitFor();
    const homeBox = await rect(home);
    // Rika stands on the left of home; the side panel stands on the right, inside home's right margin.
    const margin = await page.locator(".home").evaluate((node) => node.getBoundingClientRect().right - parseFloat(getComputedStyle(node).paddingRight));
    await page.evaluate(() => (location.hash = "calendar"));
    await page.waitForFunction(() => location.hash === "#calendar");
    // The calendar opens on the week, whose way back reads "This week".
    const opener = page.getByRole("button", { name: "This week", exact: true });
    await opener.waitFor();
    await opener.focus();
    await watchReload(page);
    await page.evaluate(() => (window.__shellMarker = "still here"));
    const pageBefore = await rect(page.locator("main"));

    await page.keyboard.press("Control+r");
    const floating = page.getByRole("complementary", { name: "Rika floating panel" });
    const docked = page.getByRole("complementary", { name: "Rika side panel" });
    await floating.waitFor();
    assert.equal(await page.evaluate(() => window.__reloadClaimed), true, "Ctrl + R was left to the browser, which reloads");
    assert.equal(await page.evaluate(() => window.__shellMarker), "still here", "the page reloaded");
    assert.equal(await page.evaluate(() => location.hash), "#calendar", "Ctrl + R navigated away");
    assert.equal(await docked.count(), 0, "Ctrl + R docked Rika by itself");
    await page.waitForFunction(() => document.activeElement?.closest("aside")?.getAttribute("aria-label") === "Rika floating panel"
      && document.activeElement.getAttribute("aria-label") === "Ask Rika");
    // Floating: in the bottom-right corner, over the page, which keeps its width.
    const viewport = page.viewportSize();
    const floatBox = await rect(floating);
    assert.ok(viewport.width - floatBox.right <= 32 && viewport.height - floatBox.bottom <= 32, `the floating panel is not in the bottom right (${floatBox.right}, ${floatBox.bottom})`);
    assert.ok(floatBox.width < viewport.width / 2, `the floating panel is ${floatBox.width}px wide`);
    assert.equal((await rect(page.locator("main"))).right, pageBefore.right, "the floating panel narrowed the page");
    const field = floating.getByRole("textbox", { name: "Ask Rika" });
    await field.fill("hello");

    // Docking is the person's choice: the side panel at home's width, the page narrowed beside it.
    await floating.getByRole("button", { name: "Dock to the side" }).click();
    await docked.waitFor();
    assert.equal(await floating.count(), 0);
    assert.equal(await docked.getByRole("textbox", { name: "Ask Rika" }).inputValue(), "hello", "docking lost the draft");
    const dockBox = await rect(page.locator(".rika-dock .rika-panel"));
    assert.ok(Math.abs(dockBox.width - homeBox.width) <= 2, `the panel is ${dockBox.width}px wide, home's ${homeBox.width}px`);
    assert.ok(Math.abs(dockBox.right - margin) <= 2, `the panel's right edge ${dockBox.right} is not home's right margin ${margin}`);
    assert.ok(Math.abs(dockBox.bottom - homeBox.bottom) <= 2, `the panel's foot ${dockBox.bottom} is not home's ${homeBox.bottom}`);
    const mainBox = await rect(page.locator("main"));
    assert.ok(mainBox.right <= dockBox.left, `the page (to ${mainBox.right}) runs under the panel (from ${dockBox.left})`);
    await docked.getByRole("button", { name: "Float" }).click();
    await floating.waitFor();
    assert.equal((await rect(page.locator("main"))).right, pageBefore.right, "the page stayed narrowed after floating");
    await floating.getByRole("button", { name: "Dock to the side" }).click();
    await docked.waitFor();

    await page.keyboard.press("Control+r");
    await docked.waitFor({ state: "detached" });
    assert.ok(await opener.evaluate((node) => node === document.activeElement), "focus did not return to where it was");
    assert.equal(await page.evaluate(() => window.__shellMarker), "still here", "the page reloaded");

    // Each Ctrl + R floats again; the dock is never remembered into an automatic one.
    await page.keyboard.press("Control+r");
    await floating.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
    await page.keyboard.press("Escape");
    await floating.waitFor({ state: "detached" });
    assert.ok(await opener.evaluate((node) => node === document.activeElement), "focus did not return after Escape");

    await page.keyboard.press("Control+r");
    await floating.getByRole("button", { name: "Close Rika" }).click();
    await floating.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.__shellMarker), "still here");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("in a glow-focus theme Rika's field is one box: the words have no fill of their own and the glow wraps the whole field", async () => {
    const { page, problems, context } = await open("calendar", { theme: { base: "dracula" } });
    await page.getByRole("button", { name: "This week", exact: true }).waitFor();
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+r");
    const panel = page.getByRole("complementary", { name: "Rika floating panel" });
    const field = panel.getByRole("textbox", { name: "Ask Rika" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.themeFocus), "glow");
    assert.equal(await field.evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)", "the words sit in a box of their own");
    const glow = page.locator(".theme-focus");
    await glow.waitFor();
    const [ring, box] = [await rect(glow), await rect(panel.locator(".rika-field"))];
    for (const side of ["left", "top", "right", "bottom"])
      assert.ok(Math.abs(ring[side] - box[side]) <= 1, `the glow's ${side} ${ring[side]} is not the field's ${box[side]}`);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on home and on the Rika page Ctrl + R focuses the Rika already shown, with no second panel", async () => {
    const { page, problems, context } = await open("today");
    await page.locator(".home .rika-panel").waitFor();
    await watchReload(page);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+r");
    await page.waitForFunction(() => document.activeElement?.closest(".home") && document.activeElement.getAttribute("aria-label") === "Ask Rika");
    assert.equal(await page.evaluate(() => window.__reloadClaimed), true, "Ctrl + R was left to the browser on home");
    assert.equal(await page.getByRole("complementary", { name: /^Rika (side|floating) panel$/ }).count(), 0, "a second Rika docked over home");
    await page.locator(".home").getByRole("button", { name: "Open Rika's page" }).click();
    await page.waitForFunction(() => location.hash === "#rika");
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+r");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
    assert.equal(await page.getByRole("complementary", { name: /^Rika (side|floating) panel$/ }).count(), 0, "a second Rika docked over the Rika page");
    assert.equal(await page.evaluate(() => location.hash), "#rika");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Rika page lists its sections in a left rail, as Career does; the page beside it starts at the top", async () => {
    const { page, problems, context } = await open("rika");
    const rail = page.getByRole("navigation", { name: "Rika" });
    await rail.waitFor();
    const sections = rail.getByRole("button");
    assert.deepEqual((await sections.allInnerTexts()).map((text) => text.replace(/\s+\d+$/, "").trim()),
      ["Chat", "Agents", "Customise", "Memory", "Email", "Routing", "Voice", "Usage"]);
    assert.equal(await rail.getByRole("button", { name: "Chat" }).getAttribute("aria-current"), "page");
    const railBox = await rail.boundingBox();
    const talk = await page.getByRole("textbox", { name: "Ask Rika" }).boundingBox();
    assert.ok(railBox.x + railBox.width <= talk.x, "the conversation is not beside the rail");
    const said = await page.getByRole("region", { name: "Conversation" }).boundingBox();
    assert.ok(said.y - railBox.y < 40, `a bar sits above the page (${Math.round(said.y - railBox.y)}px)`);
    // ← / → still step through the sections.
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Rika"] [aria-current="page"]')?.textContent?.trim().startsWith("Agents"));
    await rail.getByRole("button", { name: "Email" }).click();
    assert.equal(await rail.getByRole("button", { name: "Email" }).getAttribute("aria-current"), "page");
    await page.getByRole("region", { name: "Email" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Rika page's chat fills the page right of the rail and scrolls as a whole, in one wide column", async () => {
    const { page, problems, context } = await open("rika");
    await context.route("**/api/rika/history*", (route) => route.fulfill({ json: {
      items: Array.from({ length: 12 }, (_, index) => [
        { kind: "message", id: index * 2 + 1, role: "user", text: `Question ${index + 1} about the week`, created_at: `2026-11-02T11:${String(index).padStart(2, "0")}:00Z` },
        { kind: "message", id: index * 2 + 2, role: "rika", text: `Answer ${index + 1}: three things are due, the first on Tuesday.`, tier: "standard", status: "done", reply_to: index * 2 + 1, created_at: `2026-11-02T11:${String(index).padStart(2, "0")}:04Z` },
      ]).flat(),
      has_more: false, next_before: null,
    } }));
    await page.reload();
    await page.getByText("Answer 12: three things are due").first().waitFor();
    const rail = await page.getByRole("navigation", { name: "Rika" }).boundingBox();
    const [said, field] = await Promise.all([page.getByRole("region", { name: "Conversation" }).boundingBox(), page.locator(".rika-page .foot > *").first().boundingBox()]);
    const scroller = await page.locator(".rika-page .scroll").evaluate((node) => { const { left, right } = node.getBoundingClientRect(); return { left, right, edge: node.closest(".rika-page").getBoundingClientRect().right, scrolls: node.scrollHeight > node.clientHeight + 1, top: node.scrollTop }; });
    assert.ok(scroller.scrolls, "the synthetic conversation is long enough to scroll");
    assert.ok(scroller.left <= rail.x + rail.width + 40 && scroller.right >= scroller.edge - 1, `the scroller ${JSON.stringify(scroller)} does not span from the rail to the page's edge`);
    const room = scroller.right - scroller.left;
    assert.ok(said.width >= Math.min(room - 48, 1000) - 2, `the conversation is ${Math.round(said.width)}px wide in ${Math.round(room)}px`);
    assert.ok(Math.abs(said.x - field.x) <= 2 && Math.abs(said.width - field.width) <= 2, `the field ${JSON.stringify(field)} leaves the conversation's column ${JSON.stringify(said)}`);
    // The wheel over the margin right of the column scrolls the conversation.
    await page.mouse.move(scroller.right - 20, VIEWPORT.height / 2);
    await page.mouse.wheel(0, -400);
    await page.waitForFunction((top) => document.querySelector(".rika-page .scroll").scrollTop < top - 100, scroller.top);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("shell: top bar", () => {
  /** What `var(--accent)` resolves to on this page, as a computed colour. */
  const accent = (page) => page.evaluate(() => {
    const probe = Object.assign(document.createElement("span"), { style: "color: var(--accent)" });
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  const colour = (locator) => locator.evaluate((node) => getComputedStyle(node).color);

  for (const theme of ["kitty", "bloodluxe"]) {
    test(`the Rika button goes home, current there and on her page, in ${theme}'s accent; her page opens from home's panel`, async () => {
      const { page, problems, context } = await open("calendar", { theme: { base: theme }, ui: { icons: { on: true } } });
      const groups = page.getByRole("navigation", { name: "Workspace groups" });
      const button = groups.getByRole("button", { name: "Rika", exact: true });
      await page.getByRole("button", { name: "This week", exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
      const expected = await accent(page);
      assert.equal(await colour(button), expected, "the Rika button is not in the theme's accent");
      assert.equal(await colour(button.locator("svg")), expected, "the Rika button's icon is not in the theme's accent");
      assert.equal(await button.getAttribute("aria-current"), null);
      await button.click();
      await page.waitForFunction(() => location.hash === "#today");
      const panel = page.locator(".home .rika-panel");
      await panel.waitFor();
      assert.equal(await button.getAttribute("aria-current"), "page", "the Rika button is not current on home");
      assert.equal(await groups.locator('[aria-current="page"]').count(), 1, "another group is current on home too");
      assert.equal(await colour(button), expected, "the current Rika button lost the accent");
      // Rika's own page opens from her panel's title row and keeps her button current.
      await panel.getByRole("button", { name: "Open Rika's page" }).click();
      await page.waitForFunction(() => location.hash === "#rika");
      await page.getByRole("navigation", { name: "Rika" }).waitFor();
      assert.equal(await button.getAttribute("aria-current"), "page", "the Rika button is not current on her page");
      // From her page the button goes home again.
      await button.click();
      await page.waitForFunction(() => location.hash === "#today");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("the floating Rika panel has no Open Rika's page; Ctrl + ← / → still step the groups through home", async () => {
    const { page, problems, context } = await open("calendar");
    await page.getByRole("button", { name: "This week", exact: true }).waitFor();
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    await page.keyboard.press("Control+r");
    const floating = page.getByRole("complementary", { name: "Rika floating panel" });
    await floating.waitFor();
    assert.equal(await floating.getByRole("button", { name: "Open Rika's page" }).count(), 0, "the floating panel offers Rika's page");
    await page.keyboard.press("Escape");
    await floating.waitFor({ state: "detached" });
    const current = () => page.evaluate(() => document.querySelector('nav[aria-label="Workspace groups"] [aria-current="page"]')?.textContent?.trim());
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForFunction(() => location.hash === "#today");
    assert.equal(await current(), "Rika");
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForFunction(() => location.hash === "#career");
    await page.keyboard.press("Control+ArrowLeft");
    await page.waitForFunction(() => location.hash === "#today");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the rika! logo is the tab switcher: it opens the tab menu, counts the tabs and switches; nothing else on the bar does", async () => {
    const { page, problems, context } = await open("calendar");
    const bar = page.getByRole("group", { name: "Workspace controls" });
    const logo = bar.getByRole("button", { name: /^Tabs/ });
    await logo.waitFor();
    assert.equal(await logo.getAttribute("aria-label"), "Tabs");
    assert.equal((await logo.innerText()).replace(/\s+/g, ""), "rika!", "one tab still shows a count");
    const lefts = await bar.locator("button, a").evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length).map((node) => node.getBoundingClientRect().left));
    assert.equal((await rect(logo)).left, Math.min(...lefts), "the tab switcher is not the logo at the bar's start");
    assert.equal(await bar.locator(".bar-end").getByRole("button", { name: /tabs?\b/i }).count(), 0, "a tabs button is still on the right");
    assert.equal(await page.getByRole("link", { name: /home/i }).count(), 0, "the logo is still a home link");
    await page.keyboard.press("Control+t");
    await page.waitForFunction(() => location.hash === "#today");
    await bar.getByRole("button", { name: "Tabs, 2 open" }).waitFor();
    assert.equal((await logo.locator(".tab-count").innerText()).trim(), "2", "the logo carries no tab count");
    await logo.click();
    const list = page.getByRole("dialog", { name: "Open tabs" });
    await list.waitFor();
    assert.deepEqual(await list.locator(".tab-name").allTextContents(), ["Calendar", "Home"]);
    for (const name of ["New tab", /^Settings/, /^Notifications/, /^Keyboard shortcuts/])
      await list.getByRole("button", { name }).first().waitFor();
    const [logoBox, listBox] = await Promise.all([rect(logo), rect(list)]);
    assert.ok(listBox.top >= logoBox.bottom && Math.abs(listBox.left - logoBox.left) <= 12, "the menu does not drop from the logo");
    await list.getByRole("button", { name: "Calendar", exact: true }).click();
    await page.waitForFunction(() => location.hash === "#calendar");
    await list.waitFor({ state: "detached" });
    // Escape closes the menu and gives focus back to the logo.
    await logo.click();
    await list.waitFor();
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    assert.ok(await logo.evaluate((node) => node === document.activeElement), "focus did not return to the logo");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("shell: tab and theme keys", () => {
  /** The open tabs' names in order and which one is active, read from the tab switcher (the logo). */
  async function tabState(page) {
    await page.getByRole("button", { name: /^Tabs/ }).click();
    const list = page.getByRole("dialog", { name: "Open tabs" });
    await list.waitFor();
    const names = await list.locator(".tab-name").allTextContents();
    const active = names.indexOf(await list.locator('.tab-row[aria-current="page"] .tab-name').textContent());
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    return { names, active };
  }
  /** Two more tabs on different pages: Home, Calendar, Study. */
  async function threeTabs(page) {
    const groups = page.getByRole("navigation", { name: "Workspace groups" });
    await groups.getByRole("button", { name: "Plan" }).waitFor();
    for (const group of ["Plan", "Study"]) {
      await page.keyboard.press("Control+t");
      await groups.getByRole("button", { name: group }).click();
    }
    await page.getByRole("button", { name: "Tabs, 3 open" }).waitFor();
  }

  test("Ctrl + Tab steps to the next tab and Ctrl + Shift + Tab back, wrapping, even from inside an editor", async () => {
    const { page, problems, context } = await open("today");
    await threeTabs(page);
    const start = await tabState(page);
    assert.equal(start.names.length, 3);
    await page.keyboard.press("Control+Tab");
    assert.equal((await tabState(page)).active, (start.active + 1) % 3);
    await page.keyboard.press("Control+Shift+Tab");
    await page.keyboard.press("Control+Shift+Tab");
    assert.equal((await tabState(page)).active, (start.active + 2) % 3);
    // An editor that takes Tab for itself still lets Ctrl + Tab through.
    await page.evaluate(() => {
      const field = Object.assign(document.createElement("textarea"), { ariaLabel: "Tab-hungry editor" });
      field.addEventListener("keydown", (event) => { if (event.key === "Tab") { event.preventDefault(); event.stopPropagation(); } });
      document.getElementById("main-content").append(field);
      field.focus();
    });
    await page.keyboard.press("Control+Tab");
    assert.equal((await tabState(page)).active, start.active);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + O lays every tab out as a card: Escape changes nothing, arrows and Enter or a click switch", async () => {
    const { page, problems, context } = await open("today");
    await threeTabs(page);
    const start = await tabState(page);
    await page.evaluate(() => window.addEventListener("keydown", (event) => {
      if (event.key.toLowerCase() === "o") window.__openClaimed = event.defaultPrevented;
    }, { capture: true }));
    await page.keyboard.press("Control+o");
    const overview = page.getByRole("dialog", { name: "All tabs" });
    await overview.waitFor();
    assert.equal(await page.evaluate(() => window.__openClaimed), true, "Ctrl + O was left to the browser's open-file");
    const cards = overview.getByRole("button", { name: /^Go to / });
    assert.deepEqual((await cards.allTextContents()).map((text) => start.names.find((name) => text.includes(name))), start.names);
    assert.equal(await cards.nth(start.active).getAttribute("aria-current"), "page");
    assert.ok(await cards.nth(start.active).evaluate((node) => node === document.activeElement), "the active tab's card is not focused");
    const boxes = await Promise.all([0, 1, 2].map((index) => rect(cards.nth(index))));
    assert.ok(boxes.every((box) => box.width >= 160 && box.height >= 100), "the cards are too small to pick");
    await page.keyboard.press("Escape");
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, start.active);
    await page.keyboard.press("Control+o");
    await overview.waitFor();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, (start.active + 1) % 3);
    await page.keyboard.press("Control+o");
    await cards.nth(start.active).click();
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, start.active);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + Y slides to the next theme and shows it live; Escape puts the old one back, Enter keeps it after a reload", async () => {
    const { page, problems, context } = await open("today", { ui: { themes: { installed: ["aero", "blossom", "nord"] } } });
    await page.locator(".home .rika-panel").waitFor();
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const first = await theme();
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+y");
    const carousel = page.getByRole("dialog", { name: "Themes" });
    await carousel.waitFor();
    await page.waitForFunction((first) => document.documentElement.dataset.theme !== first, first);
    const second = await theme();
    const centre = carousel.locator('[aria-current="true"]');
    assert.equal(await centre.count(), 1);
    await page.keyboard.press("Control+y");
    await page.waitForFunction((second) => document.documentElement.dataset.theme !== second, second);
    const third = await theme();
    assert.notEqual(third, first);
    // Once the strip has slid into place, the centred card is the biggest.
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || !animation.effect?.target?.matches?.("[data-theme-card]")));
    const sizes = await carousel.locator("[data-theme-card]").evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("aria-current") === "true", node.getBoundingClientRect().width]));
    const middle = sizes.find(([on]) => on)[1];
    assert.ok(sizes.every(([on, width]) => on || width < middle), "the centred theme is not the largest card");
    await page.keyboard.press("Escape");
    await carousel.waitFor({ state: "detached" });
    assert.equal(await theme(), first, "Escape kept the previewed theme");
    await page.keyboard.press("Control+y");
    await carousel.waitFor();
    await page.waitForFunction((first) => document.documentElement.dataset.theme !== first, first);
    const kept = await theme();
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/build/preferences"));
    await page.keyboard.press("Enter");
    await carousel.waitFor({ state: "detached" });
    assert.equal((await saved).status(), 200);
    await page.reload();
    await page.locator(".home .rika-panel").waitFor();
    assert.equal(await theme(), kept, "the kept theme did not survive a reload");
    // In a text field Ctrl + Y stays the field's own (redo).
    await page.getByRole("textbox", { name: "Ask Rika" }).first().focus();
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(200);
    assert.equal(await carousel.count(), 0, "Ctrl + Y in a text field opened the carousel");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("shell: arrow keys", () => {
  /** The label of the active button in a bar. */
  const active = (bar) => bar.locator('[aria-current="page"], [aria-pressed="true"]').first().innerText();

  test("← / → step through the page's own tabs, never while typing; Ctrl + ← / → step through the top bar's groups", async () => {
    const { page, problems, context } = await open("study");
    const study = page.getByRole("navigation", { name: "Study tools" });
    await study.getByRole("button", { name: "Session", exact: true }).waitFor();
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    assert.equal((await active(study)).trim(), "Session");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Study tools"] [aria-pressed="true"]')?.textContent?.trim() === "Progress");
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Study tools"] [aria-pressed="true"]')?.textContent?.trim() === "Session");
    // In a text field the arrows move the caret, not the tabs.
    await page.evaluate(() => {
      const field = Object.assign(document.createElement("input"), { ariaLabel: "Scratch field", value: "abc" });
      document.getElementById("main-content").append(field);
      field.focus();
    });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForTimeout(200);
    assert.equal((await active(study)).trim(), "Session", "an arrow in a text field changed the page's tab");
    assert.equal(await page.evaluate(() => location.hash), "#study", "Ctrl + → in a text field changed the group");
    await page.evaluate(() => document.querySelector('[aria-label="Scratch field"]').remove());

    // Ctrl + → / ← walk the top bar's groups in its order.
    const groups = page.getByRole("navigation", { name: "Workspace groups" });
    const names = (await groups.getByRole("button").allInnerTexts()).map((text) => text.trim());
    const at = names.indexOf("Study");
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForFunction((name) => [...document.querySelectorAll('nav[aria-label="Workspace groups"] button')].find((button) => button.getAttribute("aria-current") === "page")?.textContent?.trim() === name, names[(at + 1) % names.length]);
    await page.keyboard.press("Control+ArrowLeft");
    await page.waitForFunction(() => [...document.querySelectorAll('nav[aria-label="Workspace groups"] button')].find((button) => button.getAttribute("aria-current") === "page")?.textContent?.trim() === "Study");

    // Career opens on its Overview, marked on its rail; the rail is links, not page tabs, so → stays put.
    await groups.getByRole("button", { name: "Career" }).click();
    const career = page.getByRole("navigation", { name: "Career" });
    await page.waitForFunction(() => location.hash === "#career");
    assert.equal((await active(career)).trim(), "Overview");
    await page.locator("body").click({ position: { x: 5, y: 600 } });
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => location.hash), "#career", "→ left the Career overview");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("shell: Plan and Study rails", () => {
  /** Each section's pages with the module that owns them (workspace.ts), in the rail's order. */
  const PLAN = "Plan";
  const STUDY = [["Study", "workspace"], ["Math", "math"], ["LearnHarness", "learnharness"], ["Flashcards", "workspace"], ["Notes & canvas", "workspace"],
    ["Quick notes", "workspace"], ["Sheets", "workspace"], ["Mind maps", "workspace"], ["Documents & PDF", "workspace"]];
  /** The pages of `section` whose module this demo has on. */
  const expected = async (page, section) => {
    const enabled = await page.evaluate(async () => (await (await fetch("/api/bootstrap", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).modules.enabled);
    if (section === "Plan") return page.evaluate(async (enabled) => {
      const { navigationGroups, navigation } = await import("/src/lib/workspace.ts");
      return navigationGroups.find(group => group.label === "Plan").views
        .filter(view => view !== "today" && view !== "brain")
        .map(view => navigation.find(item => item.id === view))
        .filter(item => item.module === null || enabled.includes(item.module)).map(item => item.label);
    }, enabled);
    return section.filter(([, module]) => module === null || enabled.includes(module)).map(([label]) => label);
  };
  const labels = (rail) => rail.locator("a.place .label").allInnerTexts();
  const place = (rail, label) => rail.getByRole("link", { name: label, exact: true });
  const railWidth = (page, name, test) => page.waitForFunction(([name, wide]) => {
    const width = document.querySelector(`nav[aria-label="${name}"]`)?.getBoundingClientRect().width ?? 0;
    return wide ? width >= 220 : width <= 60;
  }, [name, test === "open"]);

  test("Calendar stands beside Plan's rail: Plan's pages without home or the Brain, Calendar current, Goals one press away", async () => {
    const { page, problems, context } = await open("calendar");
    const rail = page.getByRole("navigation", { name: "Plan" });
    await rail.waitFor();
    const calendar = page.getByRole("region", { name: "Calendar workspace" });
    await calendar.waitFor();
    assert.deepEqual(await labels(rail), await expected(page, PLAN));
    assert.equal(await place(rail, "Calendar").getAttribute("aria-current"), "page");
    assert.equal(await rail.locator('[aria-current="page"]').count(), 1, "more than one place is current");
    // Beside the page, full width (labels showing) on a wide window, as Career's is.
    const [railBox, pageBox] = [await rail.boundingBox(), await calendar.boundingBox()];
    assert.ok(railBox.x + railBox.width <= pageBox.x, `the rail overlaps the calendar (${railBox.x + railBox.width} > ${pageBox.x})`);
    assert.ok(railBox.width >= 180, `the rail is folded on a wide window (${railBox.width}px)`);
    // The calendar keeps its own Day / Week / Month bar.
    await page.getByRole("navigation", { name: "Calendar view" }).waitFor();

    await place(rail, "Goals").click();
    await page.waitForFunction(() => location.hash === "#goals");
    await page.getByRole("region", { name: "Goals", exact: true }).waitFor();
    assert.equal(await place(rail, "Goals").getAttribute("aria-current"), "page");
    assert.equal(await place(rail, "Calendar").getAttribute("aria-current"), null);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Flashcards stands beside Study's rail of Study's pages, Flashcards current", async () => {
    const { page, problems, context } = await open("flashcards");
    const rail = page.getByRole("navigation", { name: "Study" });
    await rail.waitFor();
    assert.deepEqual(await labels(rail), await expected(page, STUDY));
    assert.equal(await place(rail, "Flashcards").getAttribute("aria-current"), "page");
    assert.ok((await rail.boundingBox()).width >= 180, "the rail is folded on Flashcards");
    assert.equal(await page.getByRole("navigation", { name: "Plan" }).count(), 0);
    await place(rail, "Quick notes").click();
    await page.waitForFunction(() => location.hash === "#quick-notes");
    assert.equal(await place(rail, "Quick notes").getAttribute("aria-current"), "page");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Notes opens with Study's rail folded to icons; hover or the toggle opens it over the editor, Escape folds it", async () => {
    const { page, problems, context } = await open("notes");
    const rail = page.getByRole("navigation", { name: "Study" });
    await rail.waitFor();
    const editor = page.locator(".section-page");
    await page.locator(".section-page > *").first().waitFor();
    const folded = await rail.boundingBox();
    assert.ok(folded.width <= 60, `the rail is not folded on Notes (${folded.width}px)`);
    const before = (await editor.boundingBox()).x;
    assert.ok(before >= folded.x + folded.width, "Notes starts beside the strip, not under it");
    assert.equal(await place(rail, "Notes & canvas").getAttribute("aria-current"), "page");
    assert.equal(await place(rail, "Notes & canvas").getAttribute("title"), "Notes & canvas", "an icon on the strip names its page in a tooltip");

    await rail.hover();
    await railWidth(page, "Study", "open");
    assert.equal((await editor.boundingBox()).x, before, "opening the rail pushed the editor");
    await page.mouse.move(1200, 700);
    await railWidth(page, "Study", "folded");

    await rail.getByRole("button", { name: "Open the Study menu" }).click();
    await page.mouse.move(1200, 700);
    assert.equal(await rail.getByRole("button", { name: "Close the Study menu" }).getAttribute("aria-expanded"), "true");
    assert.ok((await rail.boundingBox()).width >= 220);
    await page.keyboard.press("Escape");
    await railWidth(page, "Study", "folded");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("home, the Brain, Settings and Rika's page show no section rail", async () => {
    const { page, problems, context } = await open("today");
    for (const hash of ["today", "brain", "settings", "rika"]) {
      await page.evaluate((next) => { location.hash = next; }, hash);
      await page.waitForFunction((next) => location.hash === `#${next}` && document.querySelector('#main-content [data-kitty-panel="view"]:not([hidden]) > *'), hash);
      await page.waitForTimeout(300);
      for (const name of ["Plan", "Study", "Career"]) assert.equal(await page.getByRole("navigation", { name, exact: true }).count(), 0, `${name}'s rail on #${hash}`);
      assert.equal(await page.locator(".section-shell").count(), 0, `a rail shell on #${hash}`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});
