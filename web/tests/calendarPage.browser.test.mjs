// The calendar as a person uses it, against a real `kitty-web --demo` (app.mjs): one header over one surface, its six
// views and their keys, dragging, the editor, the side panel, tasks, and the import page.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const VIEWS = ["Day", "Week", "Month", "Agenda", "Year", "Plan"];
/** Local wall time `hour:minute`, `day` days from today, as an ISO instant. */
const at = (day, hour, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + day);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
/** Local `YYYY-MM-DD`, `offset` days from today. */
const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const addEvent = (title, start, end, extra = {}) =>
  app.kitty.request("/calendar/events", { calendar_id: "personal", timezone, title, start, end, reminders: [], ...extra });
const addTask = (title, extra = {}) => app.kitty.request("/calendar/tasks", { title, timezone, priority: "normal", status: "todo", ...extra });

const week = (page) => page.getByRole("region", { name: "Week calendar" });
const tabs = (page) => page.getByRole("navigation", { name: "Calendar views" });
const show = (page, view) => tabs(page).getByRole("button", { name: view, exact: true }).click();
const period = (page) => page.getByRole("group", { name: "Period" });
const side = (page) => page.getByRole("complementary", { name: "Side panel" });
const block = (page, title) => page.getByRole("group", { name: title, exact: true });
const slot = (page, day, time) => page.getByRole("button", { name: `Create event ${day} ${time}`, exact: true });
const quick = (page) => page.getByRole("dialog", { name: "New event" });
/** One of a few choices drawn side by side (ui/Select.svelte). */
const choice = (scope, name) => scope.getByRole("radio", { name, exact: true }).or(scope.getByRole("button", { name, exact: true }));
/** Presses an item of the header's ⋯ menu. */
async function menu(page, name) {
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
}
/** Native automated drags are flaky in Chromium; this sends the DOM events a drag fires. */
async function dropOnto(page, source, target) {
  // Nothing can be dragged while the last change is being saved.
  await page.getByRole("img", { name: "Saving…" }).waitFor({ state: "detached" });
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent("dragstart", { dataTransfer: transfer });
  await target.dispatchEvent("dragover", { dataTransfer: transfer });
  await target.dispatchEvent("drop", { dataTransfer: transfer });
  await source.dispatchEvent("dragend", { dataTransfer: transfer });
}
/** Runs `body` on an open calendar, then checks that the page raised no error. */
async function calendar(options, body, hash = "calendar") {
  const { page, problems, context } = await open(hash, options);
  page.setDefaultTimeout(10_000);
  if (hash === "calendar") await page.getByRole("region", { name: options.viewport === PHONE ? "Day calendar" : "Week calendar" }).waitFor({ timeout: 60_000 });
  await body(page);
  assert.deepEqual(problems, []);
  await context.close();
}

describe("one surface", () => {
  // Seven columns cannot be read on a phone.
  test("a window opens on the week, a phone on today", async () => {
    for (const [viewport, view] of [[DESKTOP, "Week"], [PHONE, "Day"]]) await calendar({ viewport }, async (page) => {
      assert.equal(await tabs(page).locator('[aria-current="page"]').textContent(), view);
    });
  });

  for (const [name, viewport] of [["the owner's window", DESKTOP], ["a phone", PHONE]])
    test(`in ${name} every view starts right under the header, fills the pane and scrolls only inside, never sideways`, () => calendar({ viewport }, async (page) => {
      for (const view of VIEWS) {
        await show(page, view);
        await page.waitForTimeout(200);
        const [head, body, pane] = [await rect(page.locator(".page-head")), await rect(page.getByRole("region", { name: "Calendar workspace" })), await rect(page.locator("main"))];
        if (viewport === DESKTOP) assert.ok(Math.abs(head.height - 52) <= 1, `${view}: the header is ${head.height}px tall`);
        assert.ok(Math.abs(body.top - head.bottom) <= 1, `${view}: ${body.top - head.bottom}px lie between the header and the calendar`);
        for (const edge of ["left", "right", "bottom"]) assert.ok(Math.abs(body[edge] - pane[edge]) <= 2, `${view}: the ${edge} edge is ${body[edge]}, the pane's ${pane[edge]}`);
        const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("main, main *")]
          .filter((node) => node.scrollWidth > node.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(node).overflowX)).map((node) => node.className || node.tagName));
        assert.deepEqual(sideways, [], `${view} scrolls sideways`);
      }
    }));

  test("Ctrl+F and ⋯ Full screen give the calendar the whole window; Escape gives it back", () => calendar({ viewport: DESKTOP }, async (page) => {
    const full = () => page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
    const back = () => page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-fullscreen"));
    for (const enter of [() => page.keyboard.press("Control+f"), () => menu(page, /^Full screen/)]) {
      await enter();
      await full();
      const body = await rect(page.getByRole("region", { name: "Calendar workspace" }));
      assert.ok(DESKTOP.width - body.right <= 16 && DESKTOP.height - body.bottom <= 16 && body.left <= 16, `full screen is ${JSON.stringify(body)}`);
      await page.keyboard.press("Escape");
      await back();
    }
  }));
});

describe("the header", () => {
  test("its tabs are the views; ‹ › step the period, whose name goes back to today and turns to the accent away from it", () => calendar({}, async (page) => {
    assert.deepEqual((await tabs(page).getByRole("button").allTextContents()).map((text) => text.trim()), VIEWS);
    const name = period(page).getByRole("button", { name: /back to today$/ });
    // Its colour once the change has faded in.
    const colour = async () => { await page.waitForTimeout(400); return name.evaluate((node) => getComputedStyle(node).color); };
    await page.mouse.move(0, 0);
    const [here, quiet] = [await name.getAttribute("aria-label"), await colour()];
    for (let i = 0; i < 6; i += 1) await period(page).getByRole("button", { name: "Next week" }).click();
    assert.notEqual(await name.getAttribute("aria-label"), here);
    assert.notEqual(await colour(), quiet, "the period reads the same with today off screen");
    await name.click();
    await page.mouse.move(0, 0);
    assert.equal(await name.getAttribute("aria-label"), here);
    assert.equal(await colour(), quiet);
  }));

  test("keys: D W M A Y P change the view, J K step, T returns, ← → walk the tabs; typing in search does none of it", () => calendar({}, async (page) => {
    const current = () => tabs(page).locator('[aria-current="page"]').textContent();
    for (const [key, view] of [["d", "Day"], ["m", "Month"], ["a", "Agenda"], ["y", "Year"], ["p", "Plan"], ["w", "Week"]]) {
      await page.keyboard.press(key);
      assert.equal((await current()).trim(), view);
    }
    await page.keyboard.press("ArrowRight");
    assert.equal((await current()).trim(), "Month");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("d");
    const name = period(page).getByRole("button", { name: /back to today$/ });
    const today = await name.getAttribute("aria-label");
    await page.keyboard.press("k");
    assert.notEqual(await name.getAttribute("aria-label"), today, "K did not step");
    await page.keyboard.press("j");
    assert.equal(await name.getAttribute("aria-label"), today, "J did not step back");
    await page.keyboard.press("k");
    await page.keyboard.press("t");
    assert.equal(await name.getAttribute("aria-label"), today, "T did not return");
    await menu(page, "Search");
    const field = page.getByRole("searchbox", { name: "Search the calendar" });
    await page.keyboard.type("wmn");
    assert.equal(await field.inputValue(), "wmn");
    assert.equal((await current()).trim(), "Day", "typing in search changed the view");
    await page.keyboard.press("Escape");
    await field.waitFor({ state: "detached" });
  }));

  test("search leaves only what matches in the view, until it closes", async () => {
    await addEvent("Findable seminar", at(0, 9), at(0, 10));
    await addEvent("Other thing", at(0, 11), at(0, 12));
    await calendar({}, async (page) => {
      await block(page, "Other thing").waitFor();
      await menu(page, "Search");
      await page.keyboard.type("findable");
      await block(page, "Other thing").waitFor({ state: "detached" });
      await block(page, "Findable seminar").waitFor();
      await page.getByRole("button", { name: "Close search" }).click();
      await block(page, "Other thing").waitFor();
    });
  });

  test("⋯ Calendars shows and hides one, renames it, and sets the zone the page reads in", async () => {
    const club = await app.kitty.request("/calendar/calendars", { name: "Chess club" });
    await addEvent("Club night", at(0, 13), at(0, 14), { calendar_id: club.id });
    await calendar({}, async (page) => {
      await block(page, "Club night").waitFor();
      await menu(page, "Calendars");
      const drawer = page.getByRole("dialog", { name: "Calendars" });
      await drawer.getByRole("checkbox", { name: "Chess club" }).uncheck();
      await block(page, "Club night").waitFor({ state: "detached" });
      await drawer.getByRole("checkbox", { name: "Chess club" }).check();
      await block(page, "Club night").waitFor();
      await drawer.getByRole("button", { name: "Edit Chess club" }).click();
      const edit = page.getByRole("dialog", { name: "Edit calendar" });
      await edit.getByLabel("Name").fill("Chess");
      await edit.getByRole("button", { name: "Save" }).click();
      await drawer.getByRole("checkbox", { name: "Chess", exact: true }).waitFor();
      await drawer.getByRole("combobox", { name: "Show times in" }).click();
      await page.getByRole("searchbox", { name: "Search Show times in" }).fill("tokyo");
      await page.getByRole("option", { name: /Tokyo/ }).click();
      await week(page).getByText("GMT+9", { exact: true }).waitFor();
    });
  });
});

describe("the grid", () => {
  test("the week reads a 12-hour clock with 72px hours; blocks keep their text readable in every kind of theme", async () => {
    await addEvent("Clear inbox", at(0, 11), at(0, 12));
    await addEvent("Course outline", at(0, 12), at(0, 16));
    await addEvent("Weekly review", at(0, 17), at(0, 18), { rrule: "FREQ=DAILY;COUNT=2" });
    for (const theme of ["harness", "speed", "gruvbox"])
      await calendar({ theme }, async (page) => {
        await block(page, "Clear inbox").getByText("11 AM – 12 PM", { exact: true }).waitFor();
        await block(page, "Course outline").getByText("12 – 4 PM", { exact: true }).waitFor();
        await block(page, "Weekly review").first().getByRole("img", { name: "Repeats" }).waitFor();
        assert.equal(await block(page, "Clear inbox").getByRole("img", { name: "Repeats" }).count(), 0);
        const labels = (await week(page).locator(".time-label").allTextContents()).map((text) => text.trim());
        for (const want of ["12 AM", "11 AM", "12 PM", "11 PM"]) assert.ok(labels.includes(want), `the gutter has no "${want}"`);
        const hour = week(page).getByRole("group", { name: `${localDay()} 10:00`, exact: true });
        assert.equal(await hour.evaluate((node) => node.offsetHeight + node.nextElementSibling.offsetHeight), 72);
        const ratios = await block(page, "Clear inbox").evaluate((node) => {
          const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
          const rgb = (value) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
          const lum = (value) => { const [r, g, b] = rgb(value).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const back = lum(getComputedStyle(node).backgroundColor);
          return ["strong", ".when"].map((part) => { const [a, b] = [lum(getComputedStyle(node.querySelector(part)).color), back].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); });
        });
        for (const ratio of ratios) assert.ok(ratio >= 4.5, `${theme}: a block's text reads at ${ratio.toFixed(2)}`);
      });
  });

  test("the week opens on the working day, not midnight, and on now once the day is under way", async () => {
    const pinned = (hour, minute = 0) => ({ setup: async (context) => { const d = new Date(); d.setHours(hour, minute, 0, 0); await context.clock.setFixedTime(d); } });
    await calendar({ viewport: DESKTOP, ...pinned(2) }, async (page) => {
      const [frame, mark] = [await rect(page.locator(".time-scroll")), await rect(week(page).locator(".time-label").filter({ hasText: /^8 AM$/ }))];
      assert.ok(mark.top > frame.top && mark.top < frame.top + 200, `8 AM (${mark.top}) is not near the top of the grid (${frame.top})`);
    });
    await calendar({ viewport: DESKTOP, ...pinned(20, 30) }, async (page) => {
      const [frame, now] = [await rect(page.locator(".time-scroll")), await rect(week(page).getByRole("img", { name: "Now 8:30 PM" }))];
      assert.ok(now.top > frame.top + 60 && now.top < frame.bottom - 40, `now (${now.top}) is outside the opened grid (${frame.top}–${frame.bottom})`);
    });
  });

  test("every hour line runs across all seven days at a fractional screen scale", () => calendar({ viewport: DESKTOP }, async (page) => {
    // The owner's screen scale, where lines drawn per cell came out in some columns and not in others.
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setDeviceMetricsOverride", { ...DESKTOP, deviceScaleFactor: 1.25, mobile: false });
    await page.locator(".time-scroll").evaluate((node) => (node.scrollTop = 0));
    await page.waitForTimeout(200);
    const png = (await page.screenshot()).toString("base64");
    const { missing, sampled } = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const scale = img.width / innerWidth;
      const px = (x, y) => ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
      const frame = document.querySelector(".time-scroll").getBoundingClientRect();
      const columns = [...document.querySelectorAll(".time-day")].map((day) => day.getBoundingClientRect());
      const missing = [];
      let sampled = 0;
      for (const slot of document.querySelector(".time-day").querySelectorAll("[data-slot]")) {
        const y = slot.getBoundingClientRect().top;
        if (Number(slot.dataset.slot) % 2 || y < frame.top + 4 || y > frame.bottom - 12) continue;
        columns.forEach((column, i) => {
          const x = column.left + column.width / 2;
          if (document.elementFromPoint(x, y + 0.5)?.closest("[draggable]")) return;
          sampled += 1;
          const below = px(x, y + 9);
          const far = Math.max(...[-1, 0, 1].map((dy) => { const p = px(x, y + dy / scale); return Math.abs(p[0] - below[0]) + Math.abs(p[1] - below[1]) + Math.abs(p[2] - below[2]); }));
          if (far < 8) missing.push(`${Number(slot.dataset.slot) / 2}h on day ${i + 1}`);
        });
      }
      return { missing, sampled };
    }, png);
    assert.ok(sampled >= 35, `only ${sampled} spots on hour lines were sampled`);
    assert.deepEqual(missing, []);
  }));

  test("a slot opens the quick add at its time by key, and a drag over slots at its range", () => calendar({}, async (page) => {
    const day = localDay();
    await slot(page, day, "14:00").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await quick(page).getByText("2:30 – 3:30 PM").waitFor();
    await page.keyboard.press("Escape");
    await quick(page).waitFor({ state: "detached" });
    // Early tomorrow or yesterday: an hour the other tests leave empty.
    const free = localDay(new Date().getDay() === 0 ? -1 : 1);
    await slot(page, free, "05:00").scrollIntoViewIfNeeded();
    const [from, to] = [await slot(page, free, "04:00").boundingBox(), await slot(page, free, "05:00").boundingBox()];
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
    await page.mouse.up();
    await quick(page).getByText("4 – 5:30 AM").waitFor();
    await page.keyboard.press("Escape");
    await quick(page).waitFor({ state: "detached" });
    await page.getByRole("button", { name: `Create all-day event on ${free}` }).focus();
    await page.keyboard.press("Enter");
    await quick(page).getByText("All day").waitFor();
  }));

  test("dragging an event moves it, its foot resizes it, and the all-day row and the hours trade places with it", async () => {
    await addEvent("Move me", at(0, 9), at(0, 10));
    const created = await addEvent("Eat at 7", localDay(), localDay(1), { all_day: true });
    const saved = () => app.kitty.request(`/calendar/events/${created.id}`);
    await calendar({}, async (page) => {
      const day = localDay();
      await dropOnto(page, block(page, "Move me"), slot(page, day, "12:00"));
      await block(page, "Move me").getByText("12 – 1 PM").waitFor();
      await dropOnto(page, block(page, "Move me").getByRole("button", { name: "Resize Move me" }), slot(page, day, "14:30"));
      await block(page, "Move me").getByText("12 – 2:30 PM").waitFor();

      const row = page.getByRole("group", { name: `All-day events and tasks on ${day}` });
      const chip = row.getByRole("button", { name: "Eat at 7", exact: true });
      await dropOnto(page, chip, slot(page, day, "13:00"));
      await block(page, "Eat at 7").getByText(/1 (– 2 )?PM/).waitFor();
      assert.equal(await chip.count(), 0, "the event is still in the all-day row");
      const timed = await saved();
      assert.deepEqual([timed.all_day, new Date(timed.start).getHours(), Date.parse(timed.end) - Date.parse(timed.start)], [false, 13, 3600000]);
      await menu(page, /^Undo last change/);
      await chip.waitFor();
      assert.equal((await saved()).all_day, true, "Undo did not restore the all-day event");
      await dropOnto(page, chip, slot(page, day, "10:00"));
      await block(page, "Eat at 7").waitFor();
      await dropOnto(page, block(page, "Eat at 7"), row);
      await chip.waitFor();
      const back = await saved();
      assert.deepEqual([back.all_day, back.start, back.end], [true, day, localDay(1)]);
    });
  });

  test("a month's day shows what fits and +N more, which opens the day; the arrows walk its days and Enter adds", async () => {
    const on20 = (hour) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 20, hour).toISOString(); };
    for (const hour of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) await addEvent(`Dot ${hour}`, on20(hour), on20(hour + 1));
    await calendar({}, async (page) => {
      await show(page, "Month");
      const grid = page.getByRole("grid", { name: "Month calendar" });
      const cell = grid.getByRole("gridcell", { name: / 20, \d+ events$/ }).first();
      const chips = cell.getByRole("button", { name: /^Dot \d+/ });
      await chips.first().waitFor();
      const shown = await chips.count();
      assert.ok(shown >= 2 && shown < 10, `${shown} of ten events are drawn in one day`);
      const [last, box] = [await rect(cell.getByRole("button", { name: /^\+\d+/ })), await rect(cell)];
      assert.ok(last.bottom <= box.bottom + 1, "+N more is cut off");
      await cell.getByRole("button", { name: /^\+\d+/ }).click();
      const day = page.getByRole("region", { name: "Day calendar" });
      for (const hour of [1, 10]) await day.getByRole("group", { name: `Dot ${hour}`, exact: true }).waitFor();
      await page.keyboard.press("m");
      await grid.locator('[aria-selected="true"]').focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-date")?.endsWith("-21"));
      await page.keyboard.press("Enter");
      await quick(page).getByText(/ 21/).waitFor();
      await quick(page).getByText("All day").waitFor();
    });
  });

  test("the year deepens booked days and opens one; Plan puts a task into the first free half hour and takes it back", async () => {
    const day = localDay(3);
    await addEvent("Plan busy 1", at(3, 8), at(3, 9));
    await addEvent("Plan busy 2", at(3, 9), at(3, 10, 30));
    await addTask("Plan me");
    await calendar({ viewport: DESKTOP }, async (page) => {
      await show(page, "Plan");
      for (let step = 0; step < 3; step += 1) await period(page).getByRole("button", { name: "Next day" }).click();
      const plan = page.getByRole("region", { name: "Day plan" });
      await plan.getByRole("button", { name: /^Plan busy 2/ }).waitFor();
      await plan.getByRole("button", { name: "Plan Plan me", exact: true }).click();
      await plan.getByRole("button", { name: "Unplan Plan me (10:30 AM)" }).waitFor();
      assert.equal(await plan.locator(".timeline").getByText("Plan me").count(), 1, "the planned task is not drawn on the hours");
      await plan.getByRole("button", { name: "Unplan Plan me (10:30 AM)" }).click();
      await plan.getByRole("button", { name: "Plan Plan me", exact: true }).waitFor();
      await show(page, "Year");
      const year = page.getByRole("region", { name: "Year overview" });
      assert.equal(await year.getByRole("group").count(), 12);
      await year.getByRole("button", { name: `${day}: 2h 30m booked` }).click();
      await page.getByRole("region", { name: "Day calendar" }).getByRole("group", { name: "Plan busy 1" }).waitFor();
    });
  });
});

describe("beside the grid", () => {
  test("] opens the side panel, whose month jumps to a day; the choice is remembered and ⋯ offers it", () => calendar({ viewport: DESKTOP }, async (page) => {
    assert.equal(await side(page).count(), 0, "the side panel is open on a first visit");
    const wide = (await rect(week(page))).width;
    await page.keyboard.press("]");
    await side(page).waitFor();
    assert.ok((await rect(week(page))).width < wide - 200, "the side panel lies over the grid");
    const other = localDay(new Date().getDay() === 1 ? 8 : 7);
    if (other.slice(0, 7) !== localDay().slice(0, 7)) await side(page).getByRole("button", { name: "Next month" }).click();
    await side(page).getByRole("button", { name: `Go to ${other}` }).click();
    await slot(page, other, "09:00").waitFor({ state: "attached" });
    await page.reload();
    await side(page).waitFor();
    await menu(page, /^Hide side panel/);
    await side(page).waitFor({ state: "detached" });
  }));

  test("a task dragged onto a time leaves Tasks to schedule, and its box on the grid completes and reopens it", async () => {
    await addTask("Write summary");
    await addEvent("Side by side", at(0, 15), at(0, 16));
    await calendar({ viewport: DESKTOP, storage: { "kitty.calendar.side": "1" } }, async (page) => {
      const waiting = side(page).getByRole("button", { name: /^Write summary/ });
      await dropOnto(page, waiting, slot(page, localDay(), "15:00"));
      await waiting.waitFor({ state: "detached" });
      const task = block(page, "Write summary");
      await task.waitFor();
      const [a, b] = [await rect(task), await rect(block(page, "Side by side"))];
      assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1, "the task is drawn over the event");
      // A press right after a drop is taken for the end of the drag.
      await page.waitForTimeout(400);
      await task.getByRole("checkbox", { name: "Complete Write summary" }).click();
      await task.getByRole("checkbox", { name: "Reopen Write summary" }).click();
      await task.getByRole("checkbox", { name: "Complete Write summary" }).waitFor();
    });
  });

  test("quick add's More opens the new event's editor; what is typed there shows on the grid at once and is saved by Save alone", () => calendar({ viewport: DESKTOP }, async (page) => {
    await page.keyboard.press("n");
    await page.getByRole("textbox", { name: "New event" }).fill("lunch with Mira today 12:30 at Café Rose");
    await quick(page).getByText("12:30 – 1:30 PM").waitFor();
    await quick(page).getByText("Café Rose").waitFor();
    await quick(page).getByRole("button", { name: /^More/ }).click();
    const editor = page.getByRole("dialog", { name: "Event" });
    assert.equal(await editor.getByLabel("Title").inputValue(), "Lunch with Mira");
    assert.equal(await editor.getByLabel("Place").inputValue(), "Café Rose");
    const [edge, pane] = [await rect(editor), await rect(page.locator("main"))];
    assert.ok(Math.abs(edge.right - pane.right) <= 3 && edge.top >= (await rect(page.locator(".page-head"))).bottom - 1, "the editor is not docked beside the grid");
    const event = page.locator("[data-event]").filter({ has: page.getByRole("button", { name: /^Edit Lunch with/ }) });
    // A later start keeps the hour's length.
    await editor.getByRole("combobox", { name: "Start time" }).click();
    await page.getByRole("option", { name: "1:15 PM", exact: true }).click();
    await editor.getByRole("combobox", { name: "End time" }).filter({ hasText: "2:15 PM" }).waitFor();
    await editor.getByLabel("Title").fill("Lunch with everyone");
    await event.getByRole("button", { name: /^Edit Lunch with everyone, .*1:15/ }).waitFor();
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached" });
    await event.getByRole("button", { name: /^Edit Lunch with Mira, .*12:30/ }).click();
    await editor.getByLabel("Title").fill("Late lunch");
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Edit Late lunch,/ }).waitFor();
  }));

  test("an all-day event ends on the day it says, and turning All day off gives it hours", async () => {
    const trip = await addEvent("Field trip", localDay(), localDay(2), { all_day: true });
    await calendar({ viewport: DESKTOP }, async (page) => {
      const row = page.getByRole("group", { name: `All-day events and tasks on ${localDay()}` });
      await row.getByRole("button", { name: "Field trip", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "Event" });
      const long = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(at(1, 12)));
      await editor.getByRole("button", { name: new RegExp(`^${long} ?, Choose end date$`) }).waitFor();
      await editor.getByRole("checkbox", { name: "All day" }).uncheck();
      await editor.getByRole("button", { name: "Save" }).click();
      await editor.waitFor({ state: "detached" });
      const saved = await app.kitty.request(`/calendar/events/${trip.id}`);
      assert.deepEqual([saved.all_day, saved.start, saved.end].map((value) => (typeof value === "string" ? new Date(value).toISOString() : value)), [false, at(0, 9), at(1, 10)]);
    });
  });

  test("a repeating event's edit goes to this one, or to all of them", async () => {
    const series = await addEvent("Seminar", at(0, 6), at(0, 7), { rrule: "FREQ=DAILY;COUNT=2" });
    const titles = async () => (await app.kitty.request(`/calendar?${new URLSearchParams({ start: at(-1, 0), end: at(3, 0), timezone })}`)).events
      .filter((event) => event.id === series.id || /Seminar|Colloquium/.test(event.title)).map((event) => event.title).sort();
    await calendar({}, async (page) => {
      const editor = page.getByRole("dialog", { name: "Event" });
      const rename = async (from, to, scope) => {
        await page.getByRole("button", { name: new RegExp(`^Edit ${from},`) }).first().click();
        if (scope) await choice(editor, scope).click();
        await editor.getByLabel("Title").fill(to);
        await editor.getByRole("button", { name: "Save" }).click();
        await editor.waitFor({ state: "detached" });
      };
      await rename("Seminar", "Seminar A");
      assert.deepEqual(await titles(), ["Seminar", "Seminar A"]);
      await rename("Seminar A", "Colloquium", "All");
      assert.deepEqual(await titles(), ["Colloquium", "Seminar A"]);
    });
  });

  test("what is typed in an editor is still there after a visit to another tab", async () => {
    await addEvent("Half typed", at(0, 2), at(0, 3));
    await addTask("Half done", { due: localDay() });
    await calendar({}, async (page) => {
      for (const [open, name] of [[page.getByRole("button", { name: /^Edit Half typed,/ }), "Event"], [page.getByRole("button", { name: "Half done", exact: true }), "Task"]]) {
        await open.click();
        const title = page.getByRole("dialog", { name, exact: true }).getByLabel("Title");
        await title.fill("Not saved yet");
        await page.keyboard.press("Control+t");
        await week(page).waitFor({ state: "hidden" });
        await page.keyboard.press("Control+PageDown");
        await week(page).waitFor();
        assert.equal(await title.inputValue(), "Not saved yet", `the ${name} editor lost what was typed`);
        await page.getByRole("dialog", { name, exact: true }).getByRole("button", { name: /^Close/ }).click();
      }
    });
  });

  test("a tick that could not be saved goes back", async () => {
    await addTask("Stubborn", { due: at(0, 8) });
    await calendar({ viewport: DESKTOP }, async (page) => {
      const refuse = (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "The disk is full." } }) : route.continue());
      await page.route("**/api/calendar/tasks", refuse);
      await page.route("**/api/calendar/calendars", refuse);
      const refused = async (box, ticked, where) => {
        await box.click();
        await page.getByRole("alert").filter({ hasText: "The disk is full." }).waitFor();
        assert.equal(await box.isChecked(), ticked, `${where}: the box shows what was not saved`);
      };
      const box = () => page.getByRole("checkbox", { name: "Complete Stubborn" });
      await refused(box(), false, "Week");
      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      await show(page, "Plan");
      await refused(box(), false, "Plan");
      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      await menu(page, "Calendars");
      await refused(page.getByRole("dialog", { name: "Calendars" }).getByRole("checkbox", { name: "Personal" }), true, "Calendars");
      await page.keyboard.press("Escape");
      await menu(page, "All tasks");
      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      await refused(box(), false, "All tasks");
    });
  });

  test("an event's reminders stay as they are until another is picked", async () => {
    const event = await addEvent("Two reminders", at(0, 4), at(0, 5), { reminders: [10, 45] });
    const reminders = async () => (await app.kitty.request(`/calendar/events/${event.id}`)).reminders;
    await calendar({}, async (page) => {
      const editor = page.getByRole("dialog", { name: "Event" });
      const save = async () => {
        await editor.getByRole("button", { name: "Save" }).click();
        await editor.waitFor({ state: "detached" });
      };
      await page.getByRole("button", { name: /^Edit Two reminders,/ }).click();
      await editor.getByLabel("Title").fill("Still two");
      await save();
      assert.deepEqual(await reminders(), [10, 45]);
      await page.getByRole("button", { name: /^Edit Still two,/ }).click();
      await editor.getByText("More", { exact: true }).click();
      await editor.getByRole("combobox", { name: "Reminder" }).click();
      await page.getByRole("option", { name: "1 hour before" }).click();
      await save();
      assert.deepEqual(await reminders(), [60]);
    });
  });

  test("All tasks ignores the calendar's search, and N there adds a task", async () => {
    await addTask("Unrelated chore");
    await calendar({}, async (page) => {
      await menu(page, "Search");
      await page.keyboard.type("zzz");
      await menu(page, "All tasks");
      await page.getByRole("region", { name: "All tasks" }).getByRole("button", { name: "Unrelated chore" }).waitFor();
      await page.keyboard.press("n");
      await page.getByRole("textbox", { name: "New task" }).waitFor();
    });
  });

  test("All tasks lists every task, opens one, completes it and adds another", async () => {
    await addTask("Undated errand");
    await calendar({}, async (page) => {
      await menu(page, "All tasks");
      assert.equal(await page.evaluate(() => location.hash), "#calendar/tasks");
      const list = page.getByRole("region", { name: "All tasks" });
      await list.getByRole("button", { name: "Undated errand" }).click();
      const editor = page.getByRole("dialog", { name: "Task" });
      await editor.getByLabel("Title").fill("Errand in town");
      await editor.getByRole("button", { name: "Save" }).click();
      await list.getByRole("button", { name: "Errand in town" }).waitFor();
      await list.getByRole("checkbox", { name: "Complete Errand in town" }).click();
      await list.getByText("Finished", { exact: true }).click();
      await list.getByRole("checkbox", { name: "Reopen Errand in town" }).waitFor();
      await page.getByRole("button", { name: "New task" }).click();
      await page.getByRole("textbox", { name: "New task" }).fill("water plants");
      await page.keyboard.press("Enter");
      await list.getByRole("button", { name: "Water plants" }).waitFor();
      await page.getByRole("button", { name: "Calendar", exact: true }).and(page.locator(".crumb")).click();
      await week(page).waitFor();
      await page.goBack();
      await list.waitFor();
    });
  });
});

describe("import and sync", () => {
  test("a picked ICS or CSV file is read back before anything is added; Google's setup is folded away", () => calendar({}, async (page) => {
    const files = page.getByRole("region", { name: "Files" });
    const chooser = page.waitForEvent("filechooser");
    await files.getByRole("button", { name: "Import ICS…" }).click();
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//rika test//EN", "BEGIN:VEVENT", "UID:file-button-1@test", "DTSTAMP:20261101T000000Z",
      "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "SUMMARY:Imported lecture", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
    await (await chooser).setFiles({ name: "term.ics", mimeType: "text/calendar", buffer: Buffer.from(ics) });
    await files.getByText("term.ics").waitFor();
    await files.getByText(/Imported lecture/).waitFor();
    await files.getByRole("button", { name: "Cancel", exact: true }).click();
    await files.locator('input[type="file"][accept*="csv"]').setInputFiles({ name: "dates.csv", mimeType: "text/csv", buffer: Buffer.from("title,date\nCSV deadline,2026-12-03\n") });
    await files.getByText(/CSV deadline/).waitFor();
    await files.getByRole("button", { name: "Import selected" }).click();
    await page.getByRole("status").filter({ hasText: "Imported 1" }).waitFor();
    const google = page.getByRole("region", { name: "Google Calendar" });
    const step = google.getByRole("listitem").filter({ hasText: "Desktop app OAuth client" });
    assert.equal(await step.isVisible(), false, "the setup steps are always shown");
    await google.getByText("How to set up", { exact: true }).click();
    await step.waitFor();
  }, "calendar/imports"));

  test("a connected account offers its linked calendars, and nothing syncs before it is approved", () => calendar({
    setup: async (context) => {
      await context.route("**/api/bootstrap", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), demo: false } });
      });
      await context.route("**/api/calendar/google/status", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), authorized: true, client_present: true,
          selected: [{ id: "g1", name: "Campus", color: "c2", timezone, visible: 1, revision: 1, google_id: "campus@example.com" }] } });
      });
    },
  }, async (page) => {
    const google = page.getByRole("region", { name: "Google Calendar" });
    await google.getByRole("checkbox", { name: "Campus" }).waitFor();
    const sync = google.getByRole("button", { name: "Sync", exact: true });
    assert.equal(await sync.isDisabled(), true);
    await google.getByRole("checkbox", { name: /^Approve fetching/ }).check();
    assert.equal(await sync.isDisabled(), false);
    await choice(google, "Both ways").click();
    assert.equal(await sync.isDisabled(), true, "sending changes kept the approval given for fetching");
    assert.equal(await google.getByRole("checkbox", { name: /^Approve these changes/ }).isDisabled(), true, "changes can be approved before they are shown");
  }, "calendar/imports"));

  test("both versions sit on the day grid, rika's solid and Google's dashed; picking one strikes out what is lost", async () => {
    const event = (fields) => ({ title: "Linear algebra lecture", start: "2026-11-02T09:00:00+00:00", end: "2026-11-02T10:30:00+00:00", all_day: false,
      timezone: "UTC", location: "Hall B", description: "Bring problem set 6", reminders: [15], rrule: "", ...fields });
    const resolved = [];
    const { page, problems, context } = await open("calendar/imports", {
      setup: async (context) => {
        await context.route("**/api/bootstrap", async (route) => {
          const response = await route.fetch();
          await route.fulfill({ response, json: { ...(await response.json()), demo: false } });
        });
        await context.route("**/api/calendar/google/conflicts", (route) => route.fulfill({ json: { items: [{
          id: 41, local_revision: 7, remote_json: { summary: "raw" },
          local: event({ revision: 7, deleted: false }),
          remote: event({ title: "Linear Algebra — Lecture 14", start: "2026-11-02T09:15:00+00:00", end: "2026-11-02T10:45:00+00:00", location: "Room 204" }),
        }] } }));
        await context.route("**/api/calendar/google/resolve", (route) => {
          resolved.push(route.request().postDataJSON());
          return route.fulfill({ json: { task: { id: "t-41", kind: "calendar-google", status: "completed", started_at: "", finished_at: "", result: { ok: true }, error: null } } });
        });
      },
    });
    const conflict = page.getByRole("article", { name: "Conflict: Linear algebra lecture" });
    await conflict.waitFor();
    assert.equal(await page.locator("pre").filter({ hasText: '"summary": "raw"' }).count(), 0, "raw JSON is still shown");
    const mine = conflict.getByRole("button", { name: /^rika's version/ });
    const google = conflict.getByRole("button", { name: /^Google's version/ });
    const style = (locator) => locator.evaluate((node) => getComputedStyle(node).borderTopStyle);
    assert.equal(await style(mine), "solid");
    assert.equal(await style(google), "dashed");
    // Google's block starts a quarter hour later, so it sits lower on the grid.
    assert.ok((await google.boundingBox()).y > (await mine.boundingBox()).y);
    const changes = conflict.getByRole("list", { name: "What changes" });
    assert.deepEqual(await changes.locator("li > span").allTextContents(), ["Title", "Time", "Where"]);
    const keep = conflict.getByRole("button", { name: "Pick a block" });
    assert.equal(await keep.isDisabled(), true);
    await google.click();
    assert.equal(await google.getAttribute("aria-pressed"), "true");
    // Choosing Google's version loses rika's values.
    assert.equal(await changes.locator('[data-side="local"].lost').count(), 3);
    assert.equal(await changes.locator('[data-side="remote"].lost').count(), 0);
    assert.equal(await changes.locator('[data-side="local"]').first().evaluate((node) => getComputedStyle(node).textDecorationLine), "line-through");
    await mine.click();
    assert.equal(await changes.locator('[data-side="remote"].lost').count(), 3);
    await google.click();
    await conflict.getByRole("button", { name: "Use Google's" }).click();
    assert.deepEqual(resolved, [{ id: 41, revision: 7, choice: "remote", confirmed: true }]);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
