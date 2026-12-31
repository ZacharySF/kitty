import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { openSearch, PHONE, prefIs, reachBar, rect, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

/** Serves the reminder sources from fixtures (Rika's alerts, none by default); `calls` records snoozes and clears. */
async function mockReminders(context, { calendar = [], job = [], rika = [] } = {}) {
  const state = { calendar: [...calendar], job: [...job], calls: [] };
  await context.route("**/api/calendar/reminders", (route) => route.fulfill({ json: { items: state.calendar } }));
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: rika } }));
  await context.route("**/api/calendar/reminders/dismiss", (route) => {
    const body = route.request().postDataJSON();
    state.calls.push(["dismiss", body.event_id]);
    state.calendar = state.calendar.filter((item) => item.event_id !== body.event_id);
    return route.fulfill({ json: { ok: true } });
  });
  await context.route("**/api/reminders", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { due: state.job, upcoming: [] } }) : route.continue());
  await context.route(/\/api\/reminders\/\d+\/(snooze|complete)$/, (route) => {
    const [, id, action] = /reminders\/(\d+)\/(\w+)$/.exec(route.request().url());
    state.calls.push([action, Number(id)]);
    state.job = state.job.filter((item) => item.id !== Number(id));
    return route.fulfill({ json: action === "snooze" ? { ok: true, previous: "x", due_at: "y" } : { ok: true } });
  });
  return state;
}

const LECTURE = { event_id: "ev-lecture", occurrence: "2026-11-01T09:00:00", minutes: 15, title: "Linear algebra lecture", due: "2026-11-01T08:45:00+00:00" };

const FOLLOWUP = { id: 7001, kind: "followup", due_at: "2026-11-01T00:00:00Z", note: null, job_id: null, label: "Northwind Labs (demo) - Quant intern" };

describe("notifications", () => {
  /** What is new, in the search. */
  const news = (page) => page.getByRole("group", { name: "New" });
  const unread = (page, count) => page.waitForFunction((count) => (document.getElementById("search-news")?.textContent ?? "") === count, count ? `${count} new` : "");

  test("reminders from every source toast bottom-right; hover fans the stack out and pauses it; Snooze and Open act", async () => {
    let state;
    const { page, problems, context } = await open("goals", {
      setup: async (context) => { state = await mockReminders(context, { calendar: [LECTURE], job: [FOLLOWUP] }); },
    });
    const stack = page.getByRole("list", { name: "New notifications" });
    const toasts = stack.getByRole("listitem");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="New notifications"] > li').length === 2);
    const lecture = toasts.filter({ hasText: "Linear algebra lecture" });
    const followup = toasts.filter({ hasText: "Northwind Labs (demo)" });
    assert.match(await lecture.textContent(), /Calendar/);
    assert.match(await followup.textContent(), /Career/);
    const box = await stack.boundingBox();
    const viewport = page.viewportSize();
    // Bottom-right, in the window's corner.
    assert.ok(viewport.width - (box.x + box.width) < 40 && box.y + box.height <= viewport.height - 8 && viewport.height - (box.y + box.height) < 24,
      `stack ${JSON.stringify(box)} is not in the bottom-right corner`);
    // Stacked, the toasts overlap; hovering fans them out and freezes their countdown.
    const overlap = async () => {
      const [a, b] = [await lecture.boundingBox(), await followup.boundingBox()];
      return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    };
    assert.ok(await overlap() > 10, "stacked toasts do not overlap");
    await followup.hover();
    await page.waitForFunction(() => {
      const [a, b] = [...document.querySelectorAll('[aria-label="New notifications"] > li')].map((li) => li.getBoundingClientRect());
      return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 0;
    });
    const countdown = () => followup.locator("[data-countdown]").getAttribute("data-countdown");
    const held = await countdown();
    await page.waitForTimeout(700);
    assert.equal(await countdown(), held, "the countdown runs while hovered");
    await followup.getByRole("button", { name: "Tomorrow" }).click();
    await followup.waitFor({ state: "detached" });
    assert.deepEqual(state.calls, [["snooze", 7001]]);
    await lecture.getByRole("button", { name: "Open" }).click();
    await page.waitForFunction(() => location.hash === "#calendar");
    await lecture.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika's replies toast in the corner where her conversation is not on screen, reminders above them; docked she covers neither", async () => {
    const { page, problems, context } = await open("goals", { setup: (context) => mockReminders(context, { calendar: [LECTURE], job: [FOLLOWUP] }) });
    const reminders = page.getByRole("list", { name: "New notifications" });
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="New notifications"] > li').length === 2);
    const corner = await rect(reminders);
    await page.keyboard.press("Control+r");
    const dock = page.getByRole("complementary", { name: "Rika floating panel" });
    await dock.waitFor();
    // Beside her, not under her.
    await page.waitForFunction(() => document.querySelector('[aria-label="New notifications"]').getBoundingClientRect().right <= document.querySelector(".dock").getBoundingClientRect().left);
    await page.getByRole("textbox", { name: "Ask Rika" }).fill("add a task Water the plants");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await dock.waitFor({ state: "detached" });
    const replies = page.getByRole("list", { name: "Rika replies" });
    await replies.getByRole("listitem").filter({ hasText: /plants/i }).waitFor();
    await page.waitForFunction((right) => {
      const [top, bottom] = ['[aria-label="New notifications"]', '[aria-label="Rika replies"]'].map((label) => document.querySelector(label).getBoundingClientRect());
      return top.bottom <= bottom.top && bottom.top - top.bottom < 16 && Math.abs(bottom.right - right) <= 1;
    }, corner.right);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("while something is new a dot stands in the bar's first line, and the search lists it newest first; opening and clearing act there and are remembered", async () => {
    let state;
    const { page, problems, context } = await open("goals", {
      setup: async (context) => { state = await mockReminders(context, { calendar: [LECTURE, { ...LECTURE, event_id: "ev-lab", title: "Physics lab" }], job: [FOLLOWUP] }); },
    });
    await unread(page, 3);
    await reachBar(page);
    const [dot, chat] = await page.evaluate(() => [document.querySelector(".side .find .waits"), document.querySelector('[data-place="rika"] .waits')].map((node) => node?.getBoundingClientRect().toJSON() ?? null));
    assert.ok(dot, "no dot in the line");
    if (chat) assert.deepEqual([dot.right, dot.width], [chat.right, chat.width], "it is not the dot a place has");
    await openSearch(page);
    const rows = news(page).getByRole("option");
    assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.querySelector(".name").textContent)), ["Northwind Labs (demo) - Quant intern", "Physics lab", "Linear algebra lecture"]);
    // Done with the key for it, and with the button on the row.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Delete");
    await unread(page, 2);
    assert.deepEqual(state.calls, [["complete", 7001]]);
    await rows.filter({ hasText: "Physics lab" }).hover();
    await news(page).locator(".row", { hasText: "Physics lab" }).getByTitle("Dismiss · Delete").click();
    await unread(page, 1);
    assert.deepEqual(state.calls.at(-1), ["dismiss", "ev-lab"]);
    await rows.filter({ hasText: "Linear algebra lecture" }).click();
    await page.waitForFunction(() => location.hash === "#calendar");
    await unread(page, 0);
    await page.reload();
    await page.locator('[data-place="calendar"]').waitFor();
    await openSearch(page);
    await page.waitForTimeout(500);
    assert.equal(await news(page).count(), 0, "what was read is new again");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("everything new is read at once by searching for it", async () => {
    const { page, problems, context } = await open("goals", { setup: (context) => mockReminders(context, { calendar: [LECTURE], job: [FOLLOWUP] }) });
    await unread(page, 2);
    await (await openSearch(page)).fill("mark all");
    await page.getByRole("option", { name: "Mark all read" }).click();
    await unread(page, 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone the sheet's first line opens the search, which lists it", async () => {
    const { page, problems, context } = await open("goals", { viewport: PHONE, touch: true, setup: (context) => mockReminders(context, { calendar: [LECTURE] }) });
    await page.getByRole("button", { name: "More" }).click();
    await page.locator(".side").getByRole("button", { name: "Search", exact: true }).tap();
    await news(page).getByText("Linear algebra lecture").waitFor();
    const box = await rect(page.getByRole("listbox", { name: "Results" }));
    assert.ok(box.left >= 0 && box.right <= PHONE.width && box.top >= 0 && box.bottom <= PHONE.height, JSON.stringify(box));
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Places" }).waitFor({ state: "hidden" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("quiet hours hold notifications, then hand them over as one morning digest", async () => {
    const minute = (() => { const now = new Date(); return now.getHours() * 60 + now.getMinutes(); })();
    const clock = (minutes) => { const m = (minutes + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
    const { page, problems, context, prefs } = await open("settings/notifications", {
      setup: (context) => mockReminders(context, { calendar: [LECTURE], job: [FOLLOWUP] }),
      // A window that started an hour ago and ends in half an hour; calendar events do not ring through.
      build: { ui: { notifications: { quiet: { enabled: true, from: (minute - 60 + 1440) % 1440, to: (minute + 30) % 1440, let_calendar: false, digest: true } } } },
    });
    // Held: nothing toasts, yet both are listed as unread.
    await unread(page, 2);
    await page.getByText("Waiting now: 1 calendar · 1 career").waitFor();
    const toasts = page.locator('[aria-label="New notifications"] > li');
    assert.equal(await toasts.count(), 0, "a reminder toasted during quiet hours");
    // The window's end pulled back past now: what waited arrives together.
    await page.getByLabel("Quiet until").fill(clock(minute - 5));
    await page.keyboard.press("Tab");
    await toasts.filter({ hasText: "Morning digest" }).waitFor();
    assert.equal(await toasts.count(), 1, "held reminders toasted one by one");
    assert.match(await toasts.textContent(), /1 calendar · 1 career/);
    await toasts.getByRole("button", { name: "Open" }).click();
    await news(page).waitFor();
    await page.keyboard.press("Escape");
    await news(page).waitFor({ state: "detached" });
    await prefIs(() => prefs.ui.notifications.quiet.to, (minute - 5 + 1440) % 1440, "the new end is not saved to the build");
    await page.getByRole("switch", { name: "Let calendar events through" }).click();
    await prefIs(() => prefs.ui.notifications.quiet.let_calendar, true, "the switch is not saved to the build");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
