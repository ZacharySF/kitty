// Up next's looks (the Widget looks module) against a real `kitty-web --demo`: every look shows
// the same synthetic week (an overdue task, cards due, a Math lesson, a deadline, a task and a
// follow-up), keeps the region "Up next", and completes, moves or adds a task where it offers to.
// Up next's reads are answered from a fixture per browser context, so what a look sends is checked.
// Run from web/ with Node >=22, uv, KITTY_RIKA_SERVER and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksNext.browser.test.mjs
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
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); await backend?.stop(); });

/** Local midnight `offset` days from today, plus `hour` hours. */
const at = (offset, hour = 0) => { const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + offset); day.setHours(hour); return day; };
const date = (offset) => { const day = at(offset); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`; };

/** The synthetic week, and what the page sent to change it. */
function fixture() {
  const week = {
    calendars: [{ id: "personal", name: "Personal", color: "#6d5dfc", visible: 1 }],
    events: [{ id: "e-deadline", title: "Deadline · Problem set 7", start: at(1, 17).toISOString(), end: at(1, 18).toISOString(), all_day: false,
      calendar_id: "personal", location: "", source_key: "opportunity:3:deadline" }],
    tasks: [
      { id: "t-late", title: "Email the lab report", due: date(-1), status: "todo", revision: 1, completed_at: null },
      { id: "t-next", title: "Write the summary", due: date(2), status: "todo", revision: 4, completed_at: null },
      { id: "t-done", title: "Book the study room", due: date(0), status: "done", revision: 2, completed_at: new Date().toISOString() },
    ],
    activity: [], reminders: [],
  };
  const reminders = { due: [], upcoming: [{ id: 7, kind: "followup", due_at: at(3, 10).toISOString(), note: "", job_id: 1, application_id: 1, done_at: null, label: "Northwind recruiter" }] };
  return { week, reminders, sent: [] };
}
const TITLES = ["Email the lab report", "Flashcards", "Math: next lesson", "Problem set 7", "Write the summary", "Northwind recruiter"];

/** Home at `viewport` with Up next drawn in `look` (none: the module off, the default look). */
async function open({ look, viewport = { width: 1568, height: 942 } } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await backend.authorize(context);
  await routeBuild(context, look ? { ui: { looks: { on: true }, home: { looks: [`next:${look}`] } } } : {});
  await context.route("**/api/account", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  const data = fixture();
  await context.route((url) => url.pathname === "/api/calendar", (route) => route.fulfill({ json: data.week }));
  await context.route((url) => url.pathname === "/api/flashcards", (route) => route.fulfill({ json: { decks: [], types: [], media: [], stats: { due: 34, total: 60 } } }));
  await context.route((url) => url.pathname === "/api/reminders", (route) => route.fulfill({ json: data.reminders }));
  await context.route((url) => url.pathname === "/api/math/next", (route) => route.fulfill({ json: { kind: "lesson", topic_id: "ibp", title: "Integration by parts" } }));
  await context.route((url) => url.pathname === "/api/math/sprints/history", (route) => route.fulfill({ json: { sprints: [], streak_days: 0 } }));
  // A task saved as the server saves it: an edit needs the current revision and bumps it.
  await context.route((url) => url.pathname === "/api/calendar/tasks", (route) => {
    const body = route.request().postDataJSON();
    data.sent.push({ path: "/calendar/tasks", body });
    if (!body.id) {
      const task = { ...body, id: `t-new-${data.week.tasks.length}`, revision: 1, completed_at: null };
      data.week.tasks.push(task);
      return route.fulfill({ json: task });
    }
    const task = data.week.tasks.find((item) => item.id === body.id);
    if (!task || task.revision !== body.revision) return route.fulfill({ status: 409, json: { error: "Task changed" } });
    Object.assign(task, body, { revision: task.revision + 1, completed_at: body.status === "done" ? new Date().toISOString() : task.completed_at });
    return route.fulfill({ json: task });
  });
  await context.route((url) => /^\/api\/reminders\/\d+\/(complete|snooze)$/.test(url.pathname), (route) => {
    const [, id, action] = /\/(\d+)\/(\w+)$/.exec(new URL(route.request().url()).pathname);
    data.sent.push({ path: `/reminders/${id}/${action}` });
    const reminder = data.reminders.upcoming.find((item) => item.id === Number(id));
    if (action === "complete") data.reminders.upcoming = data.reminders.upcoming.filter((item) => item !== reminder);
    else reminder.due_at = new Date(Math.max(Date.parse(reminder.due_at), Date.now()) + 86_400_000).toISOString();
    return route.fulfill({ json: { ok: true } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href, { timeout: 60_000 });
  const widget = page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name: "Up next", exact: true });
  await widget.waitFor({ timeout: 60_000 });
  return { context, page, problems, widget, data };
}
/** The look's visible text, one line per run of whitespace. */
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, " ");

test("module off: Up next is the hero task: the count, the overdue task with Done and Later; Done finishes it and the next comes forward", async () => {
  const { context, page, problems, widget, data } = await open();
  await widget.getByRole("button", { name: "Done: Email the lab report" }).waitFor();
  assert.match(await text(widget), /\b6\b/, "the count of what is due");
  assert.match(await text(widget), /Overdue since yesterday/);
  for (const title of TITLES.slice(1, 4)) assert.match(await text(widget), new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${title} is not listed`);
  assert.ok(await widget.getByRole("button", { name: "Move to tomorrow: Email the lab report" }).isVisible());
  const done = widget.getByRole("button", { name: "Done: Email the lab report" });
  await done.click();
  // The same button now starts the next item, and keeps the focus.
  await widget.getByRole("button", { name: "Start: Flashcards" }).waitFor();
  assert.deepEqual(data.sent, [{ path: "/calendar/tasks", body: { id: "t-late", revision: 1, status: "done" } }]);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Start: Flashcards", "focus left the hero's button");
  assert.match(await text(widget), /\b5\b/);
  await widget.getByRole("button", { name: "Start: Flashcards" }).click();
  await page.waitForFunction(() => location.hash === "#flashcards");
  assert.deepEqual(problems, []);
  await context.close();
});

test("hero task: Later moves the overdue task to tomorrow at the same revision it read", async () => {
  const { context, problems, widget, data } = await open({ look: "hero-task" });
  await widget.getByRole("button", { name: "Move to tomorrow: Email the lab report" }).click();
  await widget.getByRole("button", { name: "Start: Flashcards" }).waitFor();
  assert.deepEqual(data.sent, [{ path: "/calendar/tasks", body: { id: "t-late", revision: 1, due: date(1) } }]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("pill rows: each item a row with its round action; the check marks a task done, play starts Flashcards", async () => {
  const { context, page, problems, widget, data } = await open({ look: "pill-rows" });
  await widget.getByRole("button", { name: "Mark done: Email the lab report" }).waitFor();
  const rows = await widget.getByRole("listitem").allInnerTexts();
  assert.deepEqual(rows.map((row) => TITLES.findIndex((title) => row.includes(title))), [0, 1, 2, 3, 4, 5], `rows: ${JSON.stringify(rows)}`);
  assert.ok(await widget.getByRole("button", { name: "Start: Flashcards" }).isVisible());
  assert.ok(await widget.getByRole("button", { name: "Mark done: Northwind recruiter" }).isVisible());
  await widget.getByRole("button", { name: "Mark done: Northwind recruiter" }).click();
  await widget.getByText("Northwind recruiter").waitFor({ state: "detached" });
  assert.deepEqual(data.sent, [{ path: "/reminders/7/complete" }]);
  await widget.getByRole("button", { name: "Mark done: Email the lab report" }).click();
  await widget.getByText("Email the lab report").waitFor({ state: "detached" });
  assert.deepEqual(data.sent.at(-1), { path: "/calendar/tasks", body: { id: "t-late", revision: 1, status: "done" } });
  await widget.getByRole("button", { name: "Start: Flashcards" }).click();
  await page.waitForFunction(() => location.hash === "#flashcards");
  assert.deepEqual(problems, []);
  await context.close();
});

test("grouped by kind: a row per kind with its count and status; a kind opens its page", async () => {
  const { context, page, problems, widget } = await open({ look: "grouped-by-kind" });
  const tasks = widget.getByRole("button", { name: /^Tasks/ });
  await tasks.waitFor();
  assert.match(await tasks.innerText(), /1 overdue/);
  for (const kind of ["Cards", "Math", "Deadlines", "Follow-ups"]) assert.ok(await widget.getByRole("button", { name: new RegExp(`^${kind}`) }).isVisible(), `no ${kind} row`);
  assert.match(await widget.getByRole("button", { name: /^Cards/ }).innerText(), /34 due/);
  // Tasks done today close the list.
  assert.match(await text(widget), /Done 1 today/);
  await widget.getByRole("button", { name: /^Cards/ }).click();
  await page.waitForFunction(() => location.hash === "#flashcards");
  assert.deepEqual(problems, []);
  await context.close();
});

test("day ring: today's tasks done fill the ring; ticking the overdue task off fills it", async () => {
  const { context, problems, widget, data } = await open({ look: "day-ring-checklist" });
  const ring = widget.getByRole("img", { name: "1 of 2 tasks done today" });
  await ring.waitFor();
  for (const title of TITLES.slice(0, 3)) await widget.getByRole("button", { name: title, exact: true }).waitFor();
  assert.equal(await widget.getByRole("button", { name: /^Mark done: Flashcards/ }).count(), 0, "cards are ticked off");
  await widget.getByRole("button", { name: "Mark done: Email the lab report" }).click();
  await widget.getByRole("img", { name: "2 of 2 tasks done today" }).waitFor();
  assert.deepEqual(data.sent, [{ path: "/calendar/tasks", body: { id: "t-late", revision: 1, status: "done" } }]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a tile per item: each item a tile that opens its page; + adds a task for today", async () => {
  const { context, page, problems, widget, data } = await open({ look: "tile-per-item" });
  await widget.getByRole("button", { name: /Email the lab report/ }).waitFor();
  for (const title of TITLES.slice(0, 5)) assert.ok(await widget.getByRole("button", { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).isVisible(), `no ${title} tile`);
  await widget.getByRole("button", { name: "Add a task" }).click();
  const field = widget.getByRole("textbox", { name: "New task for today" });
  await field.fill("Print the poster");
  await field.press("Enter");
  await widget.getByRole("button", { name: /Print the poster/ }).waitFor();
  assert.deepEqual(data.sent.map(({ body }) => [body.title, body.due, body.status, body.calendar_id]), [["Print the poster", date(0), "todo", "personal"]]);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Add a task", "focus did not return to +");
  // Escape closes an empty field and gives the focus back to +.
  await widget.getByRole("button", { name: "Add a task" }).click();
  await field.press("Escape");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Add a task");
  await widget.getByRole("button", { name: /Flashcards/ }).click();
  await page.waitForFunction(() => location.hash === "#flashcards");
  assert.deepEqual(problems, []);
  await context.close();
});

test("one card at a time: the top card's number huge; Later moves the task on, Skip brings the next card, Done completes the task", async () => {
  const { context, page, problems, widget, data } = await open({ look: "one-card-at-a-time" });
  const card = widget.getByRole("article", { name: "Email the lab report" });
  await card.waitFor();
  assert.match(await text(card), /1d overdue/);
  assert.match(await text(widget), /1 of 6/);
  await widget.getByRole("button", { name: "Move to tomorrow: Email the lab report" }).click();
  await widget.getByRole("article", { name: "Flashcards" }).waitFor();
  assert.deepEqual(data.sent, [{ path: "/calendar/tasks", body: { id: "t-late", revision: 1, due: date(1) } }]);
  assert.match(await text(widget.getByRole("article", { name: "Flashcards" })), /34 cards due/);
  await widget.getByRole("button", { name: "Skip: Flashcards" }).click();
  await widget.getByRole("article", { name: "Math: next lesson" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Skip: Math: next lesson", "focus left the stack's buttons");
  // Moved to tomorrow, the task comes after today's cards and lesson; Done finishes it at its new revision.
  await widget.getByRole("button", { name: "Skip: Math: next lesson" }).click();
  await widget.getByRole("article", { name: "Email the lab report" }).waitFor();
  await widget.getByRole("button", { name: "Done: Email the lab report" }).click();
  await widget.getByRole("article", { name: "Email the lab report" }).waitFor({ state: "detached" });
  assert.deepEqual(data.sent.at(-1), { path: "/calendar/tasks", body: { id: "t-late", revision: 2, status: "done" } });
  assert.equal(await page.evaluate(() => document.activeElement?.closest("section")?.getAttribute("aria-labelledby")?.endsWith("-next")), true, "focus left Up next");
  assert.deepEqual(problems, []);
  await context.close();
});

test("classic: the shipped list, every item a row", async () => {
  const { context, problems, widget } = await open({ look: "classic" });
  await widget.getByText("Email the lab report").waitFor();
  const rows = await widget.getByRole("listitem").allInnerTexts();
  assert.deepEqual(rows.map((row) => TITLES.findIndex((title) => row.includes(title))), [0, 1, 2, 3, 4, 5], `rows: ${JSON.stringify(rows)}`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("every look keeps to its tile at a phone's width", async () => {
  for (const look of ["hero-task", "pill-rows", "grouped-by-kind", "day-ring-checklist", "tile-per-item", "one-card-at-a-time"]) {
    const { context, page, problems, widget } = await open({ look, viewport: { width: 390, height: 844 } });
    await widget.getByText(/Email the lab report|Tasks/).first().waitFor();
    const [box, wide] = await Promise.all([widget.boundingBox(), page.evaluate(() => document.documentElement.scrollWidth > innerWidth)]);
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `${look} runs off the screen: ${JSON.stringify(box)}`);
    assert.equal(wide, false, `${look} scrolls sideways`);
    assert.deepEqual(problems, [], look);
    await context.close();
  }
});
