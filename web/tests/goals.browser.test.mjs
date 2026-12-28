// Goals and the morning brief in a real browser against
// the disposable synthetic backend (`kitty-web --demo`, whose seed holds two goals, Rika's
// finds for them and today's brief; the demo never calls OpenRouter or Gmail).
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/goals.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { announcement, authorize, exchange } from "./kittyServer.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const repository = fileURLToPath(new URL("../..", import.meta.url));
const VIEWPORT = { width: 1440, height: 900 };
/** FrontendGoals' demo port range is 9031-9039. */
const PORT = Number(process.env.GOALS_DEMO_PORT ?? 9032);
const INTERNSHIP = "Land a summer 2027 internship";
const DECK = "Finish the frontend interview deck";

let backend;
let origin;
let secret;
let server;
let browser;
let base;

before(async () => {
  backend = spawn("uv", ["run", "--quiet", "kitty-web", "--demo", "--port", String(PORT)], { cwd: repository, stdio: ["ignore", "pipe", "pipe"] });
  const found = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`demo backend did not start:\n${output}`)), 120_000);
    const read = (chunk) => {
      output += chunk;
      const announced = announcement(output);
      if (announced) { clearTimeout(timer); resolve(announced); }
    };
    backend.stdout.on("data", read);
    backend.stderr.on("data", read);
    backend.once("exit", (code) => { clearTimeout(timer); reject(new Error(`demo backend exited (${code}):\n${output}`)); });
  });
  origin = found.origin;
  // The link's one-time code, spent as a browser tab spends it; pages get the secret as rika!'s windows do.
  secret = await exchange(origin, found.code);
  // The demo sweeps at launch; running it once more makes today's brief certain.
  assert.ok((await call("/rika/brief/run", {})).brief, "the demo wrote no brief");
  server = await createServer({
    root,
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      hmr: false,
      watch: null,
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
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  backend?.kill();
});

/** The demo API, called directly to read state the page should show. */
async function call(path, body) {
  const response = await fetch(`${origin}/api${path}`, body === undefined ? { headers: { "X-Kitty-Secret": secret } } : {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: origin, "X-Kitty-Request": "1", "X-Kitty-Secret": secret },
  });
  assert.equal(response.status, 200, `${path}: ${response.status}`);
  return response.json();
}
const goalNamed = async (title) => (await call("/goals")).goals.find((goal) => goal.title === title);

async function open(hash, { theme, reducedMotion = "no-preference", quiet } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, reducedMotion });
  await authorize(context, secret);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue());
  // The theme and quiet hours are build preferences, layered over the demo's build for this window.
  await routeBuild(context, {
    ...(theme ? { theme: { base: theme } } : {}),
    ...(quiet ? { ui: { notifications: { quiet: { enabled: quiet.enabled, from: quiet.from, to: quiet.to,
      let_calendar: quiet.letCalendar ?? true, digest: quiet.digest ?? true } } } } : {}),
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(hash, base).href);
  return { page, problems, context };
}
const detail = (page) => page.locator(".goals .detail");
const goalList = (page) => page.getByRole("navigation", { name: "Your goals" });
const linked = (page) => detail(page).getByRole("region", { name: "Linked" });
const found = (page) => detail(page).getByRole("region", { name: "Rika found" });
const progress = (page, goal) => detail(page).getByRole("img", { name: `${Math.round(goal.progress * 100)}% of the way` });
/** One of the open goal's rarer actions, from the ⋯ beside its title. */
async function act(page, name) {
  await detail(page).getByRole("button", { name: "Goal actions" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

describe("Goals view", () => {
  test("the goals at the left, the open one at the right: its due day, progress, why, measures, links and what Rika found", async () => {
    const internship = await goalNamed(INTERNSHIP);
    const { page, problems, context } = await open(`#goals/${internship.id}`);
    await page.getByRole("heading", { name: INTERNSHIP, level: 2 }).waitFor({ timeout: 60_000 });
    assert.equal(await goalList(page).getByRole("listitem").count(), 2);
    const row = goalList(page).getByRole("button", { name: new RegExp(INTERNSHIP) });
    assert.equal(await row.getAttribute("aria-current"), "true");
    assert.match(await row.innerText(), /120 days/);
    const open1 = detail(page);
    assert.ok(await open1.getByText(/^Due \w+ \d+, \d{4}$/).isVisible(), "the due day is missing");
    assert.ok(await open1.getByText(internship.why).isVisible());
    const bars = open1.getByRole("progressbar");
    assert.equal(await bars.count(), internship.measures.length);
    assert.equal(await bars.first().getAttribute("aria-valuetext"), `${internship.measures[0].current} / 40`);
    assert.equal(await open1.getByRole("spinbutton", { name: "Interviews: amount so far" }).inputValue(), "2");
    assert.equal(await open1.getByRole("spinbutton", { name: "Applications sent: amount so far" }).count(), 0, "an auto measure is editable");
    assert.ok(await open1.getByText("0 / 600 min").isVisible());
    assert.ok(await progress(page, internship).isVisible());
    assert.equal(await linked(page).getByRole("listitem").count(), internship.links_count);
    assert.equal(await found(page).getByRole("listitem").count(), Math.min(4, internship.suggestions_count));
    if (internship.suggestions_count > 4) {
      await found(page).getByRole("button", { name: "Show all" }).click();
      assert.equal(await found(page).getByRole("listitem").count(), internship.suggestions_count);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("List and Aspire stay in the header with a goal open, and → and ← step between them", async () => {
    const internship = await goalNamed(INTERNSHIP);
    const { page, problems, context } = await open(`#goals/${internship.id}`);
    await page.getByRole("heading", { name: INTERNSHIP, level: 2 }).waitFor({ timeout: 60_000 });
    const tabs = page.getByRole("navigation", { name: "Goals pages" });
    const current = (name) => tabs.getByRole("button", { name, exact: true }).and(page.locator('[aria-current="page"]')).waitFor();
    await current("List");
    await page.keyboard.press("ArrowRight");
    await current("Aspire");
    await page.getByRole("textbox", { name: "What do you want to do?" }).waitFor({ timeout: 30_000 });
    await page.keyboard.press("ArrowLeft");
    await current("List");
    await goalList(page).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a phone shows the goals or the open goal, one at a time", async () => {
    const { page, problems, context } = await open("#goals");
    await page.setViewportSize({ width: 390, height: 844 });
    await goalList(page).waitFor({ timeout: 60_000 });
    assert.equal(await detail(page).isVisible(), false, "opening Goals shows the list");
    await goalList(page).getByRole("button", { name: new RegExp(DECK) }).click();
    await page.getByRole("heading", { name: DECK, level: 2 }).waitFor();
    assert.equal(await goalList(page).isVisible(), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await detail(page).getByRole("button", { name: "All goals" }).click();
    assert.ok(await goalList(page).isVisible());
    assert.equal(await detail(page).isVisible(), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Link and × settle Rika's finds; a manual measure moves progress", async () => {
    const before = await goalNamed(INTERNSHIP);
    const { page, problems, context } = await open(`#goals/${before.id}`);
    await page.getByRole("heading", { name: INTERNSHIP, level: 2 }).waitFor({ timeout: 60_000 });
    if (before.suggestions_count > 4) await found(page).getByRole("button", { name: "Show all" }).click();
    const finds = (count) => page.waitForFunction((n) => document.querySelectorAll('.goals [aria-labelledby$="-found"] li').length === n, count);
    const title = (await found(page).getByRole("button", { name: /^Link / }).first().getAttribute("aria-label")).slice("Link ".length);
    await found(page).getByRole("button", { name: `Link ${title}`, exact: true }).first().click();
    await finds(before.suggestions_count - 1);
    assert.equal(await linked(page).getByRole("listitem").count(), before.links_count + 1);
    assert.ok(await linked(page).getByRole("button", { name: `Unlink ${title}`, exact: true }).first().isEnabled());
    await found(page).getByRole("button", { name: /^Dismiss / }).first().click();
    await finds(before.suggestions_count - 2);
    const after = await goalNamed(INTERNSHIP);
    assert.equal(after.links_count, before.links_count + 1);
    assert.equal(after.suggestions_count, before.suggestions_count - 2);

    const interviews = detail(page).getByRole("spinbutton", { name: "Interviews: amount so far" });
    await interviews.fill("4");
    await interviews.press("Enter");
    await interviews.blur();
    await page.waitForFunction(async () => {
      const goals = (await (await fetch("/api/goals", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).goals;
      return goals.some((goal) => goal.measures.some((measure) => measure.label === "Interviews" && measure.current === 4));
    });
    const moved = await goalNamed(INTERNSHIP);
    await progress(page, moved).waitFor();
    assert.ok(moved.progress > before.progress);
    // A negative amount is refused in place.
    await interviews.fill("-1");
    await interviews.blur();
    await detail(page).getByRole("alert").filter({ hasText: "needs an amount of 0 or more" }).waitFor();
    assert.equal(await interviews.inputValue(), "4");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the link picker searches what the modules hold and links a choice", async () => {
    const deck = await goalNamed(DECK);
    const { page, problems, context } = await open(`#goals/${deck.id}`);
    await page.getByRole("heading", { name: DECK, level: 2 }).waitFor({ timeout: 60_000 });
    await detail(page).getByRole("button", { name: "Link item" }).click();
    const picker = page.getByRole("dialog", { name: "Link an item to this goal" });
    await picker.waitFor();
    assert.equal(await picker.getByRole("searchbox", { name: "Search items to link" }).evaluate((node) => node === document.activeElement), true);
    await picker.getByRole("searchbox", { name: "Search items to link" }).fill("intern");
    const choice = picker.getByRole("list", { name: "Items to link" }).getByRole("button").first();
    await choice.waitFor({ timeout: 10_000 });
    await choice.click();
    await picker.waitFor({ state: "detached" });
    await linked(page).getByRole("button", { name: /^Unlink / }).first().waitFor();
    assert.equal((await goalNamed(DECK)).links_count, deck.links_count + 1);
    // Unlinking takes it off again.
    await linked(page).getByRole("button", { name: /^Unlink / }).first().click();
    await page.waitForFunction((n) => document.querySelectorAll('.goals [aria-labelledby$="-linked"] li').length === n, deck.links_count);
    assert.equal((await goalNamed(DECK)).links_count, deck.links_count);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("target date calendar selects leap days, clears dates and stays inside a narrow window", async () => {
    const { page, context } = await open("#goals");
    try {
      await page.getByRole("button", { name: "New goal" }).first().click();
      const dialog = page.getByRole("dialog", { name: "New goal", exact: true });
      const input = dialog.getByLabel("Target date", { exact: true });
      await input.fill("2028-01-31");
      await dialog.getByRole("button", { name: "Choose target date" }).click({ timeout: 5000 });
      const calendar = page.getByRole("dialog", { name: "Choose target date", exact: true });
      await calendar.getByRole("button", { name: "Next month" }).click();
      await calendar.getByRole("button", { name: "2028-02-29", exact: true }).click();
      assert.equal(await input.inputValue(), "2028-02-29");
      assert.equal(await calendar.count(), 0);
      assert.ok(await dialog.getByRole("button", { name: "Choose target date" }).evaluate(node => node === document.activeElement));
      await page.setViewportSize({ width: 390, height: 700 });
      await dialog.getByRole("button", { name: "Choose target date" }).click();
      const bounds = await calendar.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0 && bounds.y + bounds.height <= 700, "calendar stays within the viewport");
      const day = calendar.getByRole("button", { name: "2028-02-29", exact: true });
      const size = await day.boundingBox();
      assert.ok(size.width >= 36 && size.height >= 36, "dates have readable touch targets");
      await day.press("ArrowLeft");
      await page.keyboard.press("Enter");
      assert.equal(await input.inputValue(), "2028-02-28");
      await dialog.getByRole("button", { name: "Choose target date" }).click();
      await calendar.getByRole("button", { name: "Clear date" }).click();
      assert.equal(await input.inputValue(), "");
      await dialog.getByRole("button", { name: "Choose target date" }).click();
      await page.keyboard.press("Escape");
      assert.equal(await calendar.count(), 0);
      assert.ok(await dialog.isVisible(), "Escape closes only the calendar");
    } finally {
      await context.close();
    }
  });

  test("a goal is created, edited and deleted; the why and the measures are under More", async () => {
    const { page, problems, context } = await open("#goals");
    await goalList(page).waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: "New goal" }).click();
    const form = page.getByRole("dialog", { name: "New goal" });
    await form.waitFor();
    assert.equal(await form.getByRole("textbox", { name: "Title" }).evaluate((node) => node === document.activeElement), true);
    await form.getByRole("textbox", { name: "Title" }).fill("Run a half marathon");
    await form.getByLabel("Target date", { exact: true }).fill("2027-04-12");
    assert.equal(await form.getByRole("textbox", { name: "Why" }).isVisible(), false);
    await form.getByText("More", { exact: true }).click();
    await form.getByRole("textbox", { name: "Why" }).fill("Finish strong in the spring race.");
    await form.getByRole("group", { name: "Measure 1" }).getByRole("textbox", { name: "Name" }).fill("Long run");
    await form.getByRole("button", { name: "Create goal" }).click();
    await form.getByRole("alert").filter({ hasText: "“Long run” needs a target above 0." }).waitFor();
    await form.getByRole("group", { name: "Long run" }).getByRole("spinbutton", { name: "Target" }).fill("21");
    await form.getByRole("group", { name: "Long run" }).getByRole("textbox", { name: "Unit" }).fill("km");
    await form.getByRole("button", { name: "Create goal" }).click();
    await form.waitFor({ state: "detached" });
    await page.getByRole("heading", { name: "Run a half marathon", level: 2 }).waitFor();
    assert.ok(await detail(page).getByText("/ 21 km").isVisible());
    const created = await goalNamed("Run a half marathon");
    assert.deepEqual(created.measures.map(({ label, target, unit, auto }) => ({ label, target, unit, auto })), [{ label: "Long run", target: 21, unit: "km", auto: null }]);
    assert.equal(created.why, "Finish strong in the spring race.");
    assert.ok(page.url().endsWith(`#goals/${created.id}`), page.url());

    await act(page, "Edit");
    const edit = page.getByRole("dialog", { name: "Edit goal" });
    await edit.getByRole("textbox", { name: "Title" }).fill("Run a spring half marathon");
    await edit.getByRole("button", { name: "Save" }).click();
    await page.getByRole("heading", { name: "Run a spring half marathon", level: 2 }).waitFor();
    const row = goalList(page).getByRole("button", { name: /Run a spring half marathon/ });
    assert.ok(await row.isVisible());

    // Delete asks first; no keeps the goal.
    page.once("dialog", (ask) => ask.dismiss());
    await act(page, "Delete");
    assert.ok(await row.isVisible());
    page.once("dialog", (ask) => ask.accept());
    await act(page, "Delete");
    await row.waitFor({ state: "detached" });
    assert.equal(await goalNamed("Run a spring half marathon"), undefined);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a goal with nothing in it offers one add button per part, each opening the form there", async () => {
    const { goal } = await call("/goals", { title: "Learn to weld", why: "", target_date: null, measures: [] });
    const { page, problems, context } = await open(`#goals/${goal.id}`);
    await page.getByRole("heading", { name: "Learn to weld", level: 2 }).waitFor({ timeout: 60_000 });
    const form = page.getByRole("dialog", { name: "Edit goal" });
    await detail(page).getByRole("button", { name: "Add why" }).click();
    await page.keyboard.type("Fix the bike frame.");
    assert.equal(await form.getByRole("textbox", { name: "Why" }).inputValue(), "Fix the bike frame.");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    await detail(page).getByRole("button", { name: "Add measure" }).click();
    await page.keyboard.type("Practice welds");
    assert.equal(await form.getByRole("textbox", { name: "Name" }).inputValue(), "Practice welds");
    await form.getByRole("button", { name: "Cancel" }).click();
    await call(`/goals/${goal.id}/delete`, { revision: goal.revision });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("an archived goal leaves the list until Archived is ticked, and Restore brings it back", async () => {
    const { goal } = await call("/goals", { title: "Learn to sail", why: "", target_date: null, measures: [] });
    const { page, problems, context } = await open(`#goals/${goal.id}`);
    await page.getByRole("heading", { name: "Learn to sail", level: 2 }).waitFor({ timeout: 60_000 });
    const row = goalList(page).getByRole("button", { name: /Learn to sail/ });
    await act(page, "Mark done");
    await row.getByText("Done").waitFor();
    await act(page, "Archive");
    await row.waitFor({ state: "detached" });
    assert.equal((await goalNamed("Learn to sail")).status, "dropped");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Archived" }).click();
    await row.click();
    await page.getByRole("heading", { name: "Learn to sail", level: 2 }).waitFor();
    await act(page, "Restore");
    await row.getByText("Archived").waitFor({ state: "detached" });
    const back = await goalNamed("Learn to sail");
    assert.equal(back.status, "active");
    await call(`/goals/${goal.id}/delete`, { revision: back.revision });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a stale edit is refused and the form reloads the goal instead of overwriting it", async () => {
    const deck = await goalNamed(DECK);
    const { page, problems, context } = await open(`#goals/${deck.id}`);
    await page.getByRole("heading", { name: DECK, level: 2 }).waitFor({ timeout: 60_000 });
    await act(page, "Edit");
    const edit = page.getByRole("dialog", { name: "Edit goal" });
    await edit.waitFor();
    // Someone else changes the goal meanwhile (another tab, Rika).
    await call(`/goals/${deck.id}`, { revision: deck.revision, why: "Changed elsewhere." });
    await edit.getByRole("textbox", { name: "Title" }).fill("Overwrite attempt");
    await edit.getByRole("button", { name: "Save" }).click();
    await edit.getByRole("alert").filter({ hasText: "changed while you were editing" }).waitFor();
    assert.equal(await edit.getByRole("textbox", { name: "Why" }).inputValue(), "Changed elsewhere.");
    assert.equal((await goalNamed(DECK)).why, "Changed elsewhere.");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Morning brief", () => {
  test("home's chip carries today's brief: a popover that lists it, marks it seen and opens a goal", async () => {
    const { brief } = await call("/rika/brief");
    assert.ok(brief.items.length > 0, "the demo brief has no items");
    const { page, problems, context } = await open("#today");
    const chip = page.locator(".home").getByRole("button", { name: /^Morning brief/ });
    await chip.waitFor({ timeout: 60_000 });
    assert.equal(await chip.getAttribute("aria-label"), "Morning brief, new");
    // Keyboard: focus the chip and open it with Enter.
    await chip.focus();
    await page.keyboard.press("Enter");
    const popover = page.getByRole("dialog", { name: "Morning brief" });
    await popover.waitFor();
    const chipBox = await chip.boundingBox();
    const popBox = await popover.boundingBox();
    assert.ok(popBox.y + popBox.height <= chipBox.y || popBox.y >= chipBox.y + chipBox.height, "the popover covers its chip");
    assert.ok(popBox.y >= 0 && popBox.y + popBox.height <= page.viewportSize().height, "the popover leaves the window");
    assert.equal(await popover.getByRole("list").getByRole("link").count(), brief.items.length);
    await page.waitForFunction(async () => (await (await fetch("/api/rika/brief", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).brief.seen === true);
    await page.waitForFunction(() => !document.querySelector(".brief-chip")?.getAttribute("aria-label")?.endsWith(", new"));
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "detached" });
    assert.equal(await chip.evaluate((node) => node === document.activeElement), true, "Escape did not return focus to the chip");
    // An item opens its goal.
    await chip.click();
    const item = brief.items[0];
    await popover.getByRole("link", { name: new RegExp(item.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    await page.getByRole("heading", { name: item.goal_title, level: 2 }).waitFor({ timeout: 30_000 });
    assert.ok(page.url().includes(`#goals/${item.goal_id}`), page.url());
    await popover.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl K offers Morning brief and Goals", async () => {
    const { page, problems, context } = await open("#today");
    await page.locator(".home").getByRole("button", { name: /^Morning brief/ }).waitFor({ timeout: 60_000 });
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: /^Search pages/ }).fill("Morning brief");
    await page.keyboard.press("Enter");
    const { brief } = await call("/rika/brief");
    await page.getByRole("link", { name: new RegExp(brief.items[0].title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().waitFor();
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: /^Search pages/ }).fill("Goals");
    await page.keyboard.press("Enter");
    await goalList(page).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Rika alerts", () => {
  test("an urgent match toasts once, and Open shows its goal", async () => {
    const { alerts } = await call("/rika/alerts");
    assert.ok(alerts.length > 0, "the demo has no urgent match");
    const alert = alerts[0];
    const { page, problems, context } = await open("#today");
    const toast = page.getByRole("list", { name: "New notifications" }).getByRole("listitem").filter({ hasText: alert.title }).first();
    await toast.waitFor({ timeout: 60_000 });
    await toast.getByRole("button", { name: "Open", exact: true }).click();
    const goal = (await call("/goals")).goals.find((item) => item.id === alert.goal_id);
    await page.getByRole("heading", { name: goal.title, level: 2 }).waitFor({ timeout: 30_000 });
    // Delivered once: a reload does not toast it again.
    await page.reload();
    await page.getByRole("heading", { name: goal.title, level: 2 }).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.getByRole("list", { name: "New notifications" }).getByRole("listitem").filter({ hasText: alert.title }).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("quiet hours hold Rika alerts like other sources", async () => {
    const { alerts } = await call("/rika/alerts");
    const minute = new Date().getHours() * 60 + new Date().getMinutes();
    const quiet = { enabled: true, from: (minute + 1380) % 1440, to: (minute + 60) % 1440, letCalendar: true, digest: true };
    const { page, problems, context } = await open("#today", { quiet });
    await page.locator(".side .cat").waitFor({ timeout: 60_000 });
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem("kitty.notify.ledger") ?? "{}").held?.includes(key), alerts[0].key, { timeout: 30_000 });
    assert.equal(await page.getByRole("list", { name: "New notifications" }).getByRole("listitem").filter({ hasText: alerts[0].title }).count(), 0, "an alert toasted during quiet hours");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
