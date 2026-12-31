// Deleting calendar events in a real browser against a real rika! server (`kitty-web --demo`:
// a disposable synthetic workspace; tests/app.mjs). An x in an event's top-right corner
// on hover or keyboard focus; a click opens the event where it stands, and Delete
// or Backspace still removes it; the keys are the text field's while typing; a read-only calendar's
// events offer neither; a single event goes at once with an Undo toast, a repeating one asks which.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/calendarDelete.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";
import { card, idle, line, pill, show, view as region } from "./calendarHands.mjs";

let app;
let kitty;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

before(async () => {
  app = await startApp();
  kitty = app.kitty;
});
after(() => app?.stop());

/** Today at `hour`:`minute` local time, as an ISO instant. */
function at(hour, minute = 0, dayOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}
/** Creates an event through the real API, early in the day where the demo has none; without a reminder, whose toast would lie over the grid. */
const addEvent = (title, hour, extra = {}) =>
  kitty.request("/calendar/events", { calendar_id: "personal", timezone: zone, title, start: at(hour), end: at(hour + 1), reminders: [], ...extra });
/** The server's events of the weeks around today with this title. */
async function saved(title) {
  const query = new URLSearchParams({ start: at(0, 0, -8), end: at(0, 0, 40), timezone: zone, hidden: "1" });
  return (await kitty.request(`/calendar?${query}`)).events.filter((event) => event.title === title);
}
/** Removes every event, for a test that counts what a day shows. */
async function clearEvents() {
  const query = new URLSearchParams({ start: at(0, 0, -8), end: at(0, 0, 40), timezone: zone, hidden: "1" });
  const events = (await kitty.request(`/calendar?${query}`)).events;
  for (const id of new Set(events.map((event) => event.id))) {
    const event = await kitty.request(`/calendar/events/${id}`);
    await kitty.request(`/calendar/events/${id}`, { revision: event.revision, scope: "all", changes: {}, delete: true });
  }
}
async function until(check, what) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}

/** The calendar on this week. `setup(context)` adds routes before the first load. */
async function calendar(setup) {
  const opened = await app.open("calendar", { setup });
  opened.page.setDefaultTimeout(8000);
  await idle(opened.page);
  await week(opened.page).waitFor({ timeout: 60000 });
  return opened;
}
const week = (page) => region(page, "Week");
const block = (page, title) => week(page).getByRole("group", { name: title, exact: true });
const edit = (page, title) => block(page, title).getByRole("button", { name: new RegExp(`^Edit ${title},`) });
const remove = (scope, title) => scope.getByRole("button", { name: `Delete ${title}`, exact: true });
const shown = (locator) => locator.evaluate((node) => getComputedStyle(node).opacity === "1" && getComputedStyle(node).pointerEvents !== "none");
/** Whether `inner` lies in the top-right quarter of `outer`, to half a pixel. */
function inTopRight(inner, outer) {
  return inner.x >= outer.x + outer.width / 2 - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5
    && inner.y >= outer.y - 0.5 && inner.y + inner.height <= outer.y + outer.height / 2 + 0.5;
}

test("hovering an event shows Delete in its top-right corner; pressing it removes the event without opening it", async () => {
  await addEvent("Hover target", 1, { end: at(3) });
  const { page, context, problems } = await calendar();
  const event = block(page, "Hover target");
  await event.scrollIntoViewIfNeeded();
  const x = remove(event, "Hover target");
  assert.equal(await shown(x), false, "the x shows before the pointer is over the event");
  await event.hover({ position: { x: 12, y: 40 } });
  await until(() => shown(x), "the x shows on hover");
  const [corner, whole] = [await x.boundingBox(), await event.boundingBox()];
  assert.ok(corner.width >= 24 && corner.height >= 24, `the x is a ${corner.width}x${corner.height} target`);
  assert.ok(inTopRight(corner, whole), `the x ${JSON.stringify(corner)} is not in the top-right quarter of ${JSON.stringify(whole)}`);
  assert.ok(await x.locator("svg").count(), "the x is the app's close icon");

  // The event must never open, not even for a moment.
  await page.evaluate(() => {
    window.openSeen = false;
    new MutationObserver(() => { window.openSeen ||= !!document.querySelector(".grown"); }).observe(document.body, { childList: true, subtree: true });
  });
  await x.click();
  await event.waitFor({ state: "detached" });
  await until(async () => (await saved("Hover target")).length === 0, "the event is gone from GET /api/calendar");
  assert.equal(await page.evaluate(() => window.openSeen), false, "the x opened the event");
  assert.equal(await card(page).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

/** A thing's x, its name and what is to be read of its time: the words, and the box around their letters. */
const words = (thing) => thing.evaluate((node) => {
  const box = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
  const lettered = (spans) => {
    const all = spans.flatMap((span) => [...span.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE && child.data.trim()));
    return { text: all.map((child) => child.data).join(" ").replace(/\s+/g, " ").trim(), boxes: all.map((child) => { const range = document.createRange(); range.selectNodeContents(child); return box(range.getBoundingClientRect()); }) };
  };
  const seen = [...node.querySelectorAll(".when, .end")].filter((span) => getComputedStyle(span).opacity === "1");
  return { whole: box(node.getBoundingClientRect()), wide: node.offsetWidth, x: box(node.querySelector(".event-x").getBoundingClientRect()),
    name: lettered([...node.querySelectorAll(".words > span:not(.when)")]), time: lettered(seen) };
});
const still = (thing) => thing.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));

test("the x never covers the time: it steps aside whole, or only its start stands, and the name stays", async () => {
  await clearEvents();
  await kitty.request("/calendar/tasks", { title: "Pre-lab", due: at(15), timezone: zone });
  await addEvent("Gym", 9, { end: at(9, 30) });
  await addEvent("PHYS 206", 12, { start: at(12, 40), end: at(13, 10) });
  await addEvent("Algebra", 10, { end: at(11, 30) });
  await addEvent("Biology", 10, { end: at(11, 30) });
  const { page, context, problems } = await calendar();
  const check = async (title, wide, rest, pointed) => {
    const thing = block(page, title), x = remove(thing, title), before = await words(thing);
    assert.equal(before.wide, wide, `${title} is ${before.wide} px wide`);
    assert.equal(before.time.text, rest, title);
    for (const [how, reach, leave] of [
      ["pointed at", () => thing.hover({ position: { x: 12, y: 12 } }), () => idle(page)],
      ["by keyboard", () => thing.locator("button.words").focus(), () => page.evaluate(() => document.activeElement.blur())],
    ]) {
      await reach();
      await until(() => shown(x), `${title}: the x shows`);
      await still(thing);
      const now = await words(thing);
      assert.equal(now.time.text, pointed, `${title}, ${how}`);
      assert.deepEqual(now.name, before.name, `${title}, ${how}: the name moved`);
      for (const letters of now.time.boxes) {
        assert.ok(letters.right <= now.x.left || letters.top >= now.x.bottom, `${title}, ${how}: the x ${JSON.stringify(now.x)} lies on the time ${JSON.stringify(letters)}`);
        assert.ok(letters.left >= now.whole.left && letters.right <= now.whole.right && letters.bottom <= now.whole.bottom, `${title}, ${how}: the time is cut`);
        assert.ok(letters.top >= now.name.boxes.at(-1).bottom - 4 || letters.left >= now.name.boxes[0].right + 4, `${title}, ${how}: the time lies on the name`);
      }
      await leave();
      await until(async () => !(await shown(x)), `${title}: the x goes`);
      await still(thing);
      assert.deepEqual(await words(thing), before, `${title}, ${how}: the time does not come back`);
    }
  };
  // Seven columns of 164 px, and one half as wide where two stand side by side.
  await page.setViewportSize({ width: 1292, height: 850 });
  await until(async () => (await block(page, "Gym").evaluate((node) => node.offsetWidth)) === 164, "the columns are 164 px wide");
  await check("Gym", 164, "9:00 – 9:30", "9:00 – 9:30");
  await check("PHYS 206", 164, "12:40 – 1:10", "12:40");
  await check("Biology", 78, "10:00 – 11:30", "10:00 – 11:30");
  await check("Pre-lab", 164, "", "");
  // Room for the x beside both.
  await page.setViewportSize({ width: 1537, height: 850 });
  await until(async () => (await block(page, "Gym").evaluate((node) => node.offsetWidth)) === 199, "the columns are 199 px wide");
  await check("PHYS 206", 199, "12:40 – 1:10", "12:40 – 1:10");
  // Dragged it has no x, and says all of its time.
  await page.setViewportSize({ width: 1292, height: 850 });
  await until(async () => (await block(page, "PHYS 206").evaluate((node) => node.offsetWidth)) === 164, "the columns are 164 px wide");
  const { x, y } = await block(page, "PHYS 206").boundingBox();
  await page.mouse.move(x + 12, y + 12);
  await page.mouse.down();
  await page.mouse.move(x + 12, y + 60, { steps: 4 });
  await still(block(page, "PHYS 206"));
  assert.match((await words(block(page, "PHYS 206"))).time.text, /–/, "a dragged class hides its end");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(problems, []);
  await context.close();
});

test("clicking an event opens it; Delete then removes it", async () => {
  await addEvent("Press Delete", 3);
  const { page, context, problems } = await calendar();
  await edit(page, "Press Delete").click();
  assert.equal(await card(page).getByLabel("Name", { exact: true }).inputValue(), "Press Delete");
  await page.keyboard.press("Delete");
  await block(page, "Press Delete").waitFor({ state: "detached" });
  await card(page).waitFor({ state: "detached" });
  await until(async () => (await saved("Press Delete")).length === 0, "the event is gone from GET /api/calendar");
  assert.deepEqual(problems, []);
  await context.close();
});

test("clicking one event after another leaves the keys to the second: typing edits it, Delete removes it", async () => {
  await clearEvents();
  await addEvent("First click", 2);
  await addEvent("Second click", 14);
  const { page, context, problems } = await calendar();
  const both = async () => {
    await edit(page, "First click").click();
    await card(page).waitFor();
    await edit(page, "Second click").click();
    await until(async () => (await card(page).count()) === 1 && (await card(page).getByLabel("Name", { exact: true }).inputValue()) === "Second click", "the second is open, alone");
  };
  await both();
  await page.keyboard.press("Delete");
  await until(async () => (await saved("Second click")).length === 0, "the second event is gone");
  assert.equal((await saved("First click")).length, 1, "Delete removed the event clicked before");
  await page.getByRole("list", { name: "Calendar changes" }).getByRole("button", { name: "Undo" }).click();
  await block(page, "Second click").waitFor();
  await both();
  await page.keyboard.type("y");
  await week(page).waitFor();
  assert.equal(await card(page).getByLabel("Name", { exact: true }).inputValue(), "Second clicky");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Backspace removes the clicked event too, and the page stays where it is", async () => {
  await addEvent("Press Backspace", 4);
  const { page, context, problems } = await calendar();
  const address = page.url();
  await edit(page, "Press Backspace").click();
  await card(page).waitFor();
  await page.keyboard.press("Backspace");
  await block(page, "Press Backspace").waitFor({ state: "detached" });
  await until(async () => (await saved("Press Backspace")).length === 0, "the event is gone from GET /api/calendar");
  assert.equal(page.url(), address, "Backspace navigated");
  await week(page).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("from the keyboard: a focused event shows its x, and Delete removes it without a click", async () => {
  await addEvent("Keyboard only", 5);
  const { page, context, problems } = await calendar();
  await edit(page, "Keyboard only").focus();
  await until(() => shown(remove(block(page, "Keyboard only"), "Keyboard only")), "the x shows while the event has focus");
  await page.keyboard.press("Tab");
  assert.equal(await remove(block(page, "Keyboard only"), "Keyboard only").evaluate((node) => node === document.activeElement), true, "Tab does not reach the x");
  await edit(page, "Keyboard only").focus();
  await page.keyboard.press("Delete");
  await block(page, "Keyboard only").waitFor({ state: "detached" });
  await until(async () => (await saved("Keyboard only")).length === 0, "the event is gone from GET /api/calendar");
  assert.equal(await card(page).count(), 0);
  // Focus stays in the calendar, so what is typed goes on into its line.
  await page.keyboard.type("m");
  assert.equal(await line(page).inputValue(), "m");
  assert.deepEqual(problems, []);
  await context.close();
});

test("while typing, Backspace and Delete edit the text and no event", async () => {
  await addEvent("Stays put", 6);
  const { page, context, problems } = await calendar();
  await edit(page, "Stays put").click();
  await card(page).waitFor();
  // A click leaves the focus on the opened event itself, and typing goes on in its name: not in the line, and no delete.
  const title = card(page).getByLabel("Name", { exact: true });
  assert.equal(await card(page).evaluate((node) => node === document.activeElement), true, "the click did not leave focus on the event");
  await page.keyboard.type("xy");
  assert.equal(await title.evaluate((node) => node === document.activeElement), true, "typing did not move to the title");
  await week(page).waitFor();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  assert.equal(await title.inputValue(), "Stays putx");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Delete");
  assert.equal(await title.inputValue(), "Stays put");
  // The line at the foot, reached by key so the event stays open.
  const phrase = line(page);
  await phrase.focus();
  assert.equal(await card(page).count(), 1, "the event closed");
  await page.keyboard.type("gym");
  await page.keyboard.press("Backspace");
  assert.equal(await phrase.inputValue(), "gy");
  await page.waitForTimeout(300);
  assert.equal((await saved("Stays put")).length, 1, "typing deleted the selected event");
  assert.equal(await block(page, "Stays put").count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Escape clears the selection, so Delete then removes nothing", async () => {
  await addEvent("Let go", 7);
  const { page, context, problems } = await calendar();
  await edit(page, "Let go").click();
  await card(page).waitFor();
  await page.keyboard.press("Escape");
  await card(page).waitFor({ state: "detached" });
  assert.equal(await edit(page, "Let go").getAttribute("aria-current"), null, "Escape left the event selected");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(300);
  assert.equal((await saved("Let go")).length, 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("an event of a read-only calendar has no x and survives the keys", async () => {
  const outlook = await kitty.request("/calendar/calendars", { name: "Campus (Outlook)" });
  await addEvent("Design review", 10, { calendar_id: outlook.id });
  await addEvent("Mine nearby", 12);
  // The server marks a calendar imported from Outlook (`calendar_remote`, tests/test_calendar.py);
  // the demo has none, so this window's snapshot marks the one made above. The server would
  // still delete its event if the page asked, which is what this test would then catch.
  const { page, context, problems } = await calendar((context) => context.route(/\/api\/calendar\?/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const cal of body.calendars) if (cal.id === outlook.id) cal.read_only = 1;
    await route.fulfill({ response, json: body });
  }));
  await block(page, "Mine nearby").waitFor();
  await block(page, "Design review").hover();
  assert.equal(await remove(page, "Design review").count(), 0, "a read-only event offers Delete");
  assert.equal(await remove(block(page, "Mine nearby"), "Mine nearby").count(), 1, "an ordinary event beside it lost its x");
  await edit(page, "Design review").click();
  await card(page).getByText("Read only", { exact: true }).waitFor();
  assert.equal(await card(page).getByRole("button", { name: "Delete" }).count(), 0);
  assert.deepEqual(await card(page).getByRole("textbox").evaluateAll((nodes) => nodes.map((node) => node.readOnly)), [true, true, true, true]);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await card(page).waitFor({ state: "detached" });
  await edit(page, "Design review").focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(400);
  assert.equal((await saved("Design review")).length, 1, "the keys deleted a read-only event");
  assert.equal(await block(page, "Design review").count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a single event goes at once with an Undo toast; Undo brings it back", async () => {
  await addEvent("Oops", 0);
  const { page, context, problems } = await calendar();
  page.on("dialog", () => assert.fail("a single event asked before deleting"));
  await block(page, "Oops").hover();
  await remove(block(page, "Oops"), "Oops").click();
  await block(page, "Oops").waitFor({ state: "detached" });
  const toast = page.getByRole("list", { name: "Calendar changes" }).getByRole("listitem").filter({ hasText: "Oops" });
  await toast.waitFor();
  assert.match(await toast.innerText(), /Event deleted/i);
  await toast.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
  const [said, tools] = [await toast.boundingBox(), await pill(page).boundingBox()];
  assert.ok(said.y + said.height <= tools.y, "the toast lies on the pill");
  await toast.getByRole("button", { name: "Undo", exact: true }).click();
  await block(page, "Oops").waitFor();
  await toast.waitFor({ state: "detached" });
  assert.equal((await saved("Oops")).length, 1, "Undo did not restore the event");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a repeating event asks which of its days go; Keep and Escape take none", async () => {
  // Today and the two days after: at least today's occurrence is in this week.
  await addEvent("Standup", 22, { rrule: "FREQ=DAILY;COUNT=3" });
  const { page, context, problems } = await calendar();
  assert.equal((await saved("Standup")).length, 3);
  const asked = page.getByRole("dialog", { name: "Delete “Standup”?" });
  const ask = async () => {
    await block(page, "Standup").first().getByRole("button", { name: /^Edit Standup,/ }).focus();
    await page.keyboard.press("Delete");
    await asked.waitFor();
  };
  await ask();
  await asked.getByRole("button", { name: "Keep" }).click();
  await asked.waitFor({ state: "detached" });
  await ask();
  await page.keyboard.press("Escape");
  await asked.waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.equal((await saved("Standup")).length, 3, "declining still deleted");
  await ask();
  await asked.getByRole("button", { name: "This one" }).click();
  await until(async () => (await saved("Standup")).length === 2, "one occurrence is gone");
  await page.getByRole("list", { name: "Calendar changes" }).getByRole("button", { name: "Undo" }).click();
  await until(async () => (await saved("Standup")).length === 3, "Undo brings it back");
  await block(page, "Standup").first().getByRole("button", { name: /^Edit Standup,/ }).click();
  await card(page).getByRole("button", { name: "Delete", exact: true }).click();
  await asked.waitFor();
  await page.keyboard.press("Escape");
  await asked.waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.equal(await card(page).count(), 1, "Escape on the question also closed the event");
  await card(page).getByRole("button", { name: "Delete", exact: true }).click();
  await asked.getByRole("button", { name: "All of them" }).click();
  await until(async () => (await saved("Standup")).length === 0, "the series is gone");
  await card(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("agenda rows and the day plan carry the same x", async () => {
  await clearEvents();
  await addEvent("Everywhere", 9);
  const { page, context, problems } = await calendar();
  const places = [
    ["Agenda", page.getByRole("region", { name: "Agenda" })],
    ["Plan", page.getByRole("region", { name: "Day plan" })],
  ];
  for (const [name, place] of places) {
    await show(page, name);
    const x = remove(place, "Everywhere");
    await x.waitFor({ state: "attached" });
    const row = place.locator("[data-event]").filter({ has: remove(page, "Everywhere") });
    assert.equal(await shown(x), false, `${name}: the x shows without hover`);
    await row.hover({ position: { x: 6, y: 6 } });
    await until(() => shown(x), `${name}: the x shows on hover`);
    const [corner, whole] = [await x.boundingBox(), await row.boundingBox()];
    assert.ok(corner.width >= 24 && corner.height >= 24, `${name}: the x is a ${corner.width}x${corner.height} target`);
    assert.ok(corner.x >= whole.x + whole.width / 2 && whole.x + whole.width - corner.x - corner.width <= 15,
      `${name}: the x ${JSON.stringify(corner)} is not at the right end of ${JSON.stringify(whole)}`);
    assert.ok(corner.y <= whole.y + 0.5, `${name}: the x is not at the top of its event`);
  }
  // From the plan it deletes as anywhere else.
  await remove(places[1][1], "Everywhere").click();
  await until(async () => (await saved("Everywhere")).length === 0, "the event is gone from GET /api/calendar");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the second press of a double-click does not delete the event that moved under the pointer", async () => {
  await clearEvents();
  await addEvent("First of two", 13);
  await addEvent("Second of two", 14);
  const { page, context, problems } = await calendar();
  await show(page, "Agenda");
  const list = page.getByRole("region", { name: "Agenda" });
  const first = remove(list, "First of two");
  await list.locator("[data-event]").filter({ has: remove(page, "First of two") }).hover();
  await until(() => shown(first), "the x shows on hover");
  await first.hover();
  const spot = await first.boundingBox();
  const [x, y] = [spot.x + spot.width / 2, spot.y + spot.height / 2];
  await page.mouse.down();
  await page.mouse.up();
  await first.waitFor({ state: "detached" });
  // The next row now lies under the still pointer, its x where the first one was.
  const second = remove(list, "Second of two");
  await until(() => shown(second), "the next row's x is under the pointer");
  const moved = await second.boundingBox();
  assert.ok(x > moved.x && x < moved.x + moved.width && y > moved.y && y < moved.y + moved.height, "the next x did not move under the pointer");
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(400);
  assert.equal((await saved("Second of two")).length, 1, "a double-click deleted two events");
  assert.equal((await saved("First of two")).length, 0);
  assert.deepEqual(problems, []);
  await context.close();
});
