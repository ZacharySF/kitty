// Ticking, reopening and deleting tasks in the calendar, against a real `kitty-web --demo` (app.mjs): on every view, with
// a mouse, a pen, a finger and the keyboard, on the first press, whatever was dragged or saved before.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, startApp } from "./app.mjs";

let app;
before(async () => {
  app = await startApp();
});
after(() => app?.stop());

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Local `YYYY-MM-DD`, `offset` days from today. */
const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Today at `hour`, as an ISO instant. */
const at = (hour) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const range = new URLSearchParams({ start: at(0), end: at(23), timezone });
const stored = async (title) => (await app.kitty.request(`/calendar?${range}`)).tasks.filter((task) => task.title === title);
const save = (body) => app.kitty.request("/calendar/tasks", body);
const add = (title, extra = {}) => save({ title, timezone, priority: "normal", status: "todo", ...extra });
async function clear() {
  for (const task of (await app.kitty.request(`/calendar?${range}`)).tasks) await save({ id: task.id, revision: task.revision, delete: true });
}
async function until(check, what) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
const has = (title, status) => until(async () => (await stored(title))[0]?.status === status, `“${title}” is ${status}`);

async function calendar(body, options = {}) {
  const { page, problems, context } = await app.open("calendar", { viewport: DESKTOP, ...options });
  page.setDefaultTimeout(8000);
  await page.getByRole("region", { name: "Week calendar" }).waitFor({ timeout: 60_000 });
  await body(page);
  assert.deepEqual(problems, []);
  await context.close();
}
const show = (page, view) => page.getByRole("navigation", { name: "Calendar views" }).getByRole("button", { name: view, exact: true }).click();
const box = (scope, title) => scope.getByRole("checkbox", { name: new RegExp(`^(Complete|Reopen) ${title}$`) });
const x = (scope, title) => scope.getByRole("button", { name: `Delete ${title}`, exact: true });
const opener = (scope, title) => scope.locator("[data-event]").filter({ has: box(scope.page(), title) }).locator("button:not(.event-x)").first();
const toast = (page, title) => page.getByRole("list", { name: "Calendar changes" }).getByRole("listitem").filter({ hasText: title });
const centre = async (locator) => {
  await locator.scrollIntoViewIfNeeded();
  const r = await locator.boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
};
/** A press that moves `by` pixels before it is let go. */
async function shaky(page, locator, by = 6) {
  const [left, top] = await centre(locator);
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left + by / 2, top + 1);
  await page.mouse.move(left + by, top + 2);
  await page.mouse.up();
}

/** Where a task stands: how to get there, what holds it, and when it is due. */
const PLACES = {
  "Week, on its time": { view: "Week", due: () => at(9), scope: (page) => page.locator(".time-days") },
  "Week, all day": { view: "Week", due: () => localDay(), scope: (page) => page.locator(".time-header") },
  "Day, on its time": { view: "Day", due: () => at(9), scope: (page) => page.locator(".time-days") },
  "Day, all day": { view: "Day", due: () => localDay(), scope: (page) => page.locator(".time-header") },
  Month: { view: "Month", due: () => localDay(), scope: (page) => page.getByRole("grid", { name: "Month calendar" }) },
  Agenda: { view: "Agenda", due: () => at(9), scope: (page) => page.getByRole("region", { name: "Agenda" }) },
  "Plan, on its hour": { view: "Plan", due: () => at(9), scope: (page) => page.locator(".plan .timeline") },
  "Plan, in the list": { view: "Plan", due: () => "", scope: (page) => page.locator(".plan .tasks") },
  "Tasks to schedule": { view: "Week", due: () => "", side: true, scope: (page) => page.getByRole("region", { name: "Tasks to schedule" }) },
  "All tasks": { due: () => localDay(-3), scope: (page) => page.getByRole("region", { name: "All tasks" }) },
};
for (const [name, place] of Object.entries(PLACES)) {
  test(`${name}: a press ticks a task off at once, another reopens it, its x deletes it and Undo brings it back`, async () => {
    await clear();
    await add("Lab report", { due: place.due() });
    await calendar(async (page) => {
      if (place.view) await show(page, place.view);
      else {
        await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
        await page.getByRole("menuitem", { name: "All tasks" }).click();
      }
      const scope = place.scope(page);
      const mark = box(scope, "Lab report");
      // All tasks folds what is finished away.
      const unfold = async () => { if (!place.view && !(await mark.isVisible())) await scope.getByText("Finished", { exact: true }).click(); };
      await mark.click();
      await unfold();
      assert.equal(await mark.isChecked(), true, "the box waits for the server");
      await has("Lab report", "done");
      await mark.click();
      await has("Lab report", "todo");
      await shaky(page, mark);
      await has("Lab report", "done");
      await unfold();
      await mark.focus();
      await page.keyboard.press("Space");
      await has("Lab report", "todo");
      assert.equal(await page.getByRole("dialog", { name: "Task" }).count(), 0, "the box opened the task");

      const row = scope.locator("[data-event]").filter({ has: box(page, "Lab report") });
      await page.mouse.move(700, 2);
      await page.evaluate(() => document.activeElement?.blur());
      await until(() => x(row, "Lab report").evaluate((node) => getComputedStyle(node).opacity === "0"), "the x is hidden at rest");
      await opener(scope, "Lab report").hover();
      await x(row, "Lab report").click();
      await row.waitFor({ state: "detached" });
      await until(async () => (await stored("Lab report")).length === 0, "the task is gone");
      assert.match(await toast(page, "Lab report").innerText(), /Task deleted/);
      await toast(page, "Lab report").getByRole("button", { name: "Undo" }).click();
      await row.waitFor();
      await has("Lab report", "todo");
    }, place.side ? { storage: { "kitty.calendar.side": "1" } } : {});
  });
}

test("a drag that never said it ended leaves every box and title working", async () => {
  await clear();
  await add("Dragged", { due: at(9) });
  await add("Beside it", { due: at(11) });
  await calendar(async (page) => {
    const week = page.locator(".time-days");
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    await week.getByRole("group", { name: "Dragged", exact: true }).dispatchEvent("dragstart", { dataTransfer: transfer });
    await box(week, "Beside it").click();
    await has("Beside it", "done");
    await opener(week, "Dragged").click();
    await page.getByRole("dialog", { name: "Task" }).waitFor();
  });
});

test("the box of a dragged-in task works right after the drop", async () => {
  await clear();
  await add("Drop me", { due: localDay() });
  await calendar(async (page) => {
    const [left, top] = await centre(opener(page.locator(".time-header"), "Drop me"));
    const [toLeft, toTop] = await centre(page.getByRole("button", { name: `Create event ${localDay()} 13:00`, exact: true }));
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move((left + toLeft) / 2, (top + toTop) / 2, { steps: 4 });
    await page.mouse.move(toLeft, toTop, { steps: 4 });
    await page.mouse.up();
    await box(page.locator(".time-days"), "Drop me").click();
    await has("Drop me", "done");
    assert.equal(new Date((await stored("Drop me"))[0].due).getHours(), 13);
  });
});

test("presses made while others are still being saved all count", async () => {
  await clear();
  for (const [index, title] of ["One", "Two", "Three"].entries()) await add(title, { due: at(9 + index) });
  await calendar(async (page) => {
    await page.route("**/api/calendar/tasks", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.continue();
    });
    const week = page.locator(".time-days");
    for (const title of ["One", "Two", "Three", "Two"]) await box(week, title).click();
    assert.deepEqual(await Promise.all(["One", "Two", "Three"].map((title) => box(week, title).isChecked())), [true, false, true]);
    await page.getByRole("img", { name: "Saving…" }).waitFor({ state: "detached" });
    assert.deepEqual((await Promise.all(["One", "Two", "Three"].map(stored))).map(([task]) => task.status), ["done", "todo", "done"]);
    assert.deepEqual(await Promise.all(["One", "Two", "Three"].map((title) => box(week, title).isChecked())), [true, false, true]);
  });
});

test("a task changed elsewhere since the page read it is still ticked, and keeps that change", async () => {
  await clear();
  const task = await add("Essay", { due: at(9) });
  await calendar(async (page) => {
    await box(page.locator(".time-days"), "Essay").waitFor();
    await page.route("**/api/calendar?**", (route) => route.continue());
    await save({ id: task.id, revision: task.revision, description: "From Rika" });
    await box(page.locator(".time-days"), "Essay").click();
    await has("Essay", "done");
    assert.equal((await stored("Essay"))[0].description, "From Rika");
    assert.equal(await page.getByRole("alert").count(), 0);
  });
});

test("ticking a task beside its open editor leaves the editor able to save", async () => {
  await clear();
  await add("Draft", { due: at(9) });
  await calendar(async (page) => {
    const week = page.locator(".time-days");
    await opener(week, "Draft").click();
    const editor = page.getByRole("dialog", { name: "Task" });
    await editor.getByLabel("Title").fill("Draft two");
    await box(week, "Draft").click();
    await editor.getByRole("button", { name: "Reopen" }).waitFor();
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.waitFor({ state: "detached" });
    await has("Draft two", "done");
  });
});

test("Delete removes the clicked or focused task; typing there goes to its title instead", async () => {
  await clear();
  await add("Clicked", { due: at(9) });
  await add("Focused", { due: at(11) });
  await calendar(async (page) => {
    const week = page.locator(".time-days");
    const editor = page.getByRole("dialog", { name: "Task" });
    await opener(week, "Clicked").click();
    await editor.waitFor();
    await page.keyboard.type("!");
    assert.equal(await editor.getByLabel("Title").inputValue(), "Clicked!");
    await page.keyboard.press("Backspace");
    assert.equal(await editor.getByLabel("Title").inputValue(), "Clicked");
    await opener(week, "Clicked").click();
    await page.keyboard.press("Delete");
    await until(async () => (await stored("Clicked")).length === 0, "the clicked task is gone");
    await editor.waitFor({ state: "detached" });
    await opener(week, "Focused").focus();
    await page.keyboard.press("Tab");
    assert.equal(await x(week, "Focused").evaluate((node) => node === document.activeElement), true, "Tab does not reach the x");
    await box(week, "Focused").focus();
    await page.keyboard.press("Delete");
    await until(async () => (await stored("Focused")).length === 0, "the focused task is gone");
  });
});

test("a repeating task is ticked and reopened, and asks which of its days go", async () => {
  await clear();
  await add("Vitamins", { due: localDay(), repeat_frequency: "DAILY" });
  await calendar(async (page) => {
    await show(page, "Month");
    const month = page.getByRole("grid", { name: "Month calendar" });
    const today = month.locator(`[data-date="${localDay()}"]`);
    const dues = async () => (await stored("Vitamins")).map((task) => `${task.due} ${task.status}`).sort();
    await box(today, "Vitamins").click();
    await until(async () => (await stored("Vitamins")).length === 2, "the next one is made");
    await box(today, "Vitamins").click();
    await until(async () => (await dues()).join() === `${localDay()} todo`, "reopening takes the next one back");
    await opener(today, "Vitamins").hover();
    await x(today, "Vitamins").click();
    const asked = page.getByRole("dialog", { name: "Delete “Vitamins”?" });
    await asked.getByRole("button", { name: "Keep" }).click();
    assert.deepEqual(await dues(), [`${localDay()} todo`]);
    await opener(today, "Vitamins").hover();
    await x(today, "Vitamins").click();
    await asked.getByRole("button", { name: "This one" }).click();
    await until(async () => (await dues()).join() === `${localDay(1)} todo`, "the series goes on tomorrow");
    await toast(page, "Vitamins").getByRole("button", { name: "Undo" }).click();
    await until(async () => (await dues()).join() === `${localDay()} todo`, "Undo brings today back");
    await opener(today, "Vitamins").hover();
    await x(today, "Vitamins").click();
    await asked.getByRole("button", { name: "All of them" }).click();
    await until(async () => (await dues()).length === 0, "the series is gone");
  });
});

test("a pen that slips ticks too, and a finger reaches the x after a tap", async () => {
  await clear();
  await add("By hand", { due: at(9) });
  await calendar(async (page) => {
    const week = page.locator(".time-days");
    const [left, top] = await centre(box(week, "By hand"));
    const cdp = await page.context().newCDPSession(page);
    const pen = (type, dx, buttons) => cdp.send("Input.dispatchMouseEvent", { type, x: left + dx, y: top, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, pointerType: "pen" });
    await pen("mouseMoved", 0, 0);
    await pen("mousePressed", 0, 1);
    for (const dx of [2, 4, 6]) await pen("mouseMoved", dx, 1);
    await pen("mouseReleased", 6, 0);
    await has("By hand", "done");
    await box(week, "By hand").tap();
    await has("By hand", "todo");
    await opener(week, "By hand").tap();
    await until(() => x(week, "By hand").evaluate((node) => getComputedStyle(node).pointerEvents === "auto"), "the x shows on the tapped task");
    await x(week, "By hand").tap();
    await until(async () => (await stored("By hand")).length === 0, "the task is gone");
  }, { touch: true });
});

test("a long title runs on over the lines its row has", async () => {
  await clear();
  const title = "Finish the write-up of the second laboratory report";
  await add(title, { due: at(9) });
  await calendar(async (page) => {
    const row = page.locator(".time-days").getByRole("group", { name: title });
    const lines = await row.locator("strong").evaluate((node) => new Set([...node.getClientRects()].map((r) => Math.round(r.top))).size);
    assert.ok(lines >= 2, `the title has ${lines} line`);
    const [text, whole] = [await row.locator(".flow").boundingBox(), await row.boundingBox()];
    assert.ok(text.y >= whole.y && text.y + text.height <= whole.y + whole.height + 0.5, "the lines are cut by the row");
  });
});
