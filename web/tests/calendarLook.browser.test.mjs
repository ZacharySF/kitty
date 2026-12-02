// The calendar reads like the owner's reference planner (Motion's week) against a real
// `kitty-web --demo` (synthetic data only): 12-hour times, tall hours, today's number in the
// accent, a week that opens on the working day, tasks laid out beside events with a circle that
// completes them, a repeat mark on repeating events, and a side panel that starts folded.
// Run from web/ with Node >=22, uv, KITTY_RIKA_SERVER and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/calendarLook.browser.test.mjs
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

/** Local wall time `hour:minute` today as a Date. */
const todayAt = (hour, minute = 0) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d; };
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The calendar at 1568×942; `clock` pins the page's time (its timers keep running). */
async function open({ clock, storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: 1568, height: 942 } });
  await backend.authorize(context);
  await routeBuild(context, {});
  await context.route("**/api/account", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  if (clock) await page.clock.setFixedTime(clock);
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#calendar", base).href);
  await week(page).waitFor({ timeout: 60_000 });
  return { context, page, problems };
}
const week = (page) => page.getByRole("region", { name: "Week calendar" });
const post = (page, path, body) => page.evaluate(async ([where, payload]) => (await fetch(where, {
  method: "POST", headers: { "Content-Type": "application/json", "X-Kitty-Request": "1", "X-Kitty-Secret": window.__KITTY_UI_SECRET__ },
  body: JSON.stringify({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...payload }),
})).json(), [path, body]);
const addEvent = (page, body) => post(page, "/api/calendar/events", { calendar_id: "personal", all_day: false, ...body });
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());

test("the week reads like a planner: 12-hour hours on their lines, 72px hours, today's number in the accent, event times on the same clock", async () => {
  const { context, page, problems } = await open();
  await addEvent(page, { title: "Clear inbox", start: todayAt(11).toISOString(), end: todayAt(12).toISOString() });
  await addEvent(page, { title: "Course outline", start: todayAt(12).toISOString(), end: todayAt(16).toISOString() });
  await page.reload();
  const grid = week(page);
  await grid.getByRole("group", { name: "Clear inbox" }).waitFor();
  const labels = (await grid.locator(".time-label").allTextContents()).map((text) => text.trim()).filter(Boolean);
  for (const want of ["1 AM", "11 AM", "12 PM", "1 PM", "11 PM"]) assert.ok(labels.includes(want), `the gutter has no "${want}" (${labels.join(", ")})`);
  assert.ok(!labels.some((text) => /\d\d:\d\d/.test(text)), "the gutter still reads a 24-hour clock");
  const day = localDay();
  const hour = grid.getByRole("group", { name: `${day} 10:00`, exact: true });
  assert.equal(await hour.evaluate((node) => node.offsetHeight + node.nextElementSibling.offsetHeight), 72, "an hour is not 72px tall");
  // The label's text, not its hour-tall box, sits centred on the hour's line.
  const ten = grid.locator(".time-label").filter({ hasText: /^10 AM$/ });
  const [label, line] = [await ten.evaluate((node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect().toJSON(); }), await box(hour)];
  assert.ok(Math.abs(label.top + label.height / 2 - line.top) <= 2, `"10 AM" (middle ${label.top + label.height / 2}) is not centred on its line (${line.top})`);
  await grid.getByRole("group", { name: "Clear inbox" }).getByText("11 AM – 12 PM", { exact: true }).waitFor();
  await grid.getByRole("group", { name: "Course outline" }).getByText("12 – 4 PM", { exact: true }).waitFor();
  const today = grid.locator('[aria-current="date"] strong');
  const [number, accent] = await today.evaluate((node) => {
    const probe = Object.assign(document.createElement("i"), { style: "color:color-mix(in srgb, var(--accent) 65%, var(--ink))" });
    node.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(node).color, want];
  });
  assert.equal(number, accent, "today's number is not in the accent (deepened toward ink)");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the week opens on the working day, not midnight, and on now once the day is under way", async () => {
  const early = await open({ clock: todayAt(2) });
  const scroller = week(early.page);
  const eight = scroller.locator(".time-label").filter({ hasText: /^8 AM$/ });
  const [frame, mark] = [await box(scroller), await box(eight)];
  assert.ok(mark.top > frame.top + 40 && mark.top < frame.top + 260, `8 AM (${mark.top}) is not near the top of the grid (${frame.top})`);
  assert.deepEqual(early.problems, []);
  await early.context.close();
  const late = await open({ clock: todayAt(20, 30) });
  const [grid, now] = [await box(week(late.page)), await box(week(late.page).getByRole("img", { name: /^Now / }))];
  assert.ok(now.top > grid.top + 60 && now.top < grid.bottom - 40, `now (${now.top}) is outside the opened grid (${grid.top}–${grid.bottom})`);
  assert.match(await late.page.locator(".time-axis .now-time").textContent(), /^8:30 PM$/);
  assert.deepEqual(late.problems, []);
  await late.context.close();
});

test("a task on the grid sits in its own lane beside an event and its circle completes it; pressing again reopens it", async () => {
  const { context, page, problems } = await open();
  await addEvent(page, { title: "Side by side", start: todayAt(15).toISOString(), end: todayAt(16).toISOString() });
  await post(page, "/api/calendar/tasks", { title: "Write summary", priority: "normal", status: "todo", due: todayAt(15).toISOString() });
  await page.reload();
  const task = week(page).getByRole("group", { name: "Write summary" });
  const [a, b] = [await box(task), await box(week(page).getByRole("group", { name: "Side by side" }))];
  assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1, `the task ${JSON.stringify(a)} is drawn over the event ${JSON.stringify(b)}`);
  assert.match(await task.getByRole("button", { name: /^Write summary/ }).textContent(), /Write summary\s*3 PM/, "the task does not read its time on the 12-hour clock");
  await task.getByRole("button", { name: "Complete Write summary", exact: true }).click();
  await task.getByRole("button", { name: "Reopen Write summary", exact: true }).waitFor();
  const saved = await page.evaluate(async () => (await (await fetch(`/api/calendar?start=${new Date(Date.now() - 864e5).toISOString()}&end=${new Date(Date.now() + 864e5).toISOString()}&timezone=UTC`,
    { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).tasks.find((t) => t.title === "Write summary")?.status);
  assert.equal(saved, "done");
  await task.getByRole("button", { name: "Reopen Write summary", exact: true }).click();
  await task.getByRole("button", { name: "Complete Write summary", exact: true }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a repeating event carries a repeat mark; a one-off event does not", async () => {
  const { context, page, problems } = await open();
  await addEvent(page, { title: "Daily standup", start: todayAt(9).toISOString(), end: todayAt(9, 30).toISOString(), rrule: "FREQ=DAILY;COUNT=3" });
  await addEvent(page, { title: "One-off", start: todayAt(13).toISOString(), end: todayAt(14).toISOString() });
  await page.reload();
  await week(page).getByRole("group", { name: "Daily standup" }).first().getByRole("img", { name: "Repeats" }).waitFor();
  assert.equal(await week(page).getByRole("group", { name: "One-off" }).getByRole("img", { name: "Repeats" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("beside a wide grid the side panel starts folded; ] opens it and Month's +N more shows the day there", async () => {
  const { context, page, problems } = await open();
  const side = page.getByRole("complementary", { name: "Selected date plan" });
  assert.equal(await side.count(), 0, "the side panel is open on a first visit");
  await page.locator(".calendar-layout").focus();
  await page.keyboard.press("]");
  await side.waitFor();
  await page.keyboard.press("]");
  await side.waitFor({ state: "detached" });
  const day = new Date(); day.setDate(day.getDate() + 1);
  for (const hour of [8, 10, 12, 14]) {
    const start = new Date(day); start.setHours(hour, 0, 0, 0);
    await addEvent(page, { title: `Busy ${hour}`, start: start.toISOString(), end: new Date(start.getTime() + 36e5).toISOString() });
  }
  await page.reload();
  await page.getByRole("toolbar", { name: "Calendar range" }).getByRole("button", { name: "Month", exact: true }).click();
  const name = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(day);
  const cell = page.getByRole("grid", { name: "Month calendar" }).getByRole("gridcell", { name: new RegExp(`^${name}, \\d+ events$`) });
  await cell.getByRole("button", { name: /^\+\d+ more$/ }).click();
  await side.getByRole("region", { name: "Selected day" }).getByRole("button", { name: /^Busy 14/ }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});
