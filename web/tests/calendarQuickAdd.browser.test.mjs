// Calendar adding in a real browser against tests/calendarHarness.js (synthetic data): the header's New event
// takes a typed phrase, a slot click fills in its time, and the editor only edits what exists.
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/calendarQuickAdd.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function calendar(theme = "kitty") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript((id) => localStorage.setItem("kitty.theme", id), theme);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/calendar-harness.html", base).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.calendarHarness, null, { timeout: 60000 });
  await page.getByRole("group", { name: "Optics lecture", exact: true }).waitFor({ timeout: 60000 });
  return { page, problems, context };
}
const posted = (page, path) => page.evaluate((p) => window.calendarHarness.posted(p), path);
const plus = (page) => page.locator(".page-head").getByRole("button", { name: "New event", exact: true });
const quick = (page) => page.getByRole("dialog", { name: "New event" });
const phrase = (page) => quick(page).getByRole("textbox", { name: "New event" });
async function until(check, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The parser's "tue": the next Tuesday after today. */
function nextTuesday() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (((2 - d.getDay() + 7) % 7) || 7));
  return d;
}

test("'gym tue 6pm 1h' + Enter creates an event without opening the drawer", async () => {
  const { page, problems, context } = await calendar();
  await plus(page).click();
  await phrase(page).fill("gym tue 6pm 1h");
  const tue = nextTuesday();
  await quick(page).getByText(new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(tue)).waitFor();
  await quick(page).getByText("6 – 7 PM").waitFor();
  await phrase(page).press("Enter");
  await until(async () => (await posted(page, "/calendar/events")).length === 1, "the event is created");
  const [body] = await posted(page, "/calendar/events");
  assert.equal(body.title, "Gym");
  const start = new Date(body.start);
  assert.equal(iso(start), iso(tue));
  assert.equal(start.getHours(), 18);
  assert.equal(Date.parse(body.end) - Date.parse(body.start), 3600000);
  await quick(page).waitFor({ state: "detached" });
  assert.equal(await page.getByRole("dialog", { name: "Event", exact: true }).count(), 0, "a drawer opened for a create");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the Task segment turns the same phrase into a task due that day and time", async () => {
  const { page, problems, context } = await calendar();
  await plus(page).click();
  await quick(page).getByRole("radio", { name: "Task" }).or(quick(page).getByRole("button", { name: "Task", exact: true })).click();
  await phrase(page).fill("pay rent tue 6pm");
  await phrase(page).press("Enter");
  await until(async () => (await posted(page, "/calendar/tasks")).length === 1, "the task is created");
  const [body] = await posted(page, "/calendar/tasks");
  assert.equal(body.title, "Pay rent");
  assert.equal(iso(new Date(body.due)), iso(nextTuesday()));
  assert.equal(new Date(body.due).getHours(), 18);
  assert.deepEqual(problems, []);
  await context.close();
});

test("clicking an empty slot prefills QuickAdd with that time", async () => {
  const { page, problems, context } = await calendar();
  const day = iso(new Date());
  await page.getByRole("button", { name: `Create event ${day} 14:00`, exact: true }).click();
  await quick(page).waitFor();
  await quick(page).getByText("2 – 3 PM").waitFor();
  await phrase(page).fill("standup");
  await phrase(page).press("Enter");
  await until(async () => (await posted(page, "/calendar/events")).length === 1, "the event is created");
  const [body] = await posted(page, "/calendar/events");
  assert.equal(body.title, "Standup");
  assert.equal(iso(new Date(body.start)), day);
  assert.equal(new Date(body.start).getHours(), 14);
  assert.equal(await page.getByRole("dialog", { name: "Event", exact: true }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("an existing event and task open in the editor beside the grid, with no native selects in it", async () => {
  const { page, problems, context } = await calendar();
  for (const [press, name] of [[/^Edit Lunch with Mira,/, "Event"], ["Read chapter 3", "Task"]]) {
    await page.getByRole("button", { name: press }).first().click();
    const editor = page.getByRole("dialog", { name, exact: true });
    await editor.waitFor();
    assert.notEqual(await editor.getAttribute("aria-modal"), "true", "the grid cannot be used beside the editor");
    await editor.getByText("More", { exact: true }).click();
    assert.equal(await page.locator("select").count(), 0, `a native select remains in the ${name} editor`);
    await editor.getByRole("button", { name: `Close ${name.toLowerCase()}` }).click();
    await editor.waitFor({ state: "detached" });
  }
  assert.deepEqual(problems, []);
  await context.close();
});
