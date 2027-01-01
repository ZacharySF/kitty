// The calendar as a person uses it, against a real `kitty-web --demo` (app.mjs): nothing but its page, the line and the
// pill at its foot, coming closer and going on in time, dragging, what opens where it stands, the side panel, tasks, the import page.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";
import { atRest, away, beside, block, card, dragTo, faint, idle, line, localDay, menu, pill, rewrite, say, settled, show, spot, until, view } from "./calendarHands.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const VIEWS = ["Day", "Week", "Month", "Year", "Agenda", "Plan"];
/** Local wall time `hour:minute`, `day` days from today, as an ISO instant. */
const at = (day, hour, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + day);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** `beside()`, flipped when it would land in another month: a day a test zooms to or reads the year of must stay in today's month. */
const closeBy = (day = beside()) => (localDay(day).slice(0, 7) === localDay(0).slice(0, 7) ? day : -day);
const addEvent = (title, start, end, extra = {}) =>
  app.kitty.request("/calendar/events", { calendar_id: "personal", timezone, title, start, end, reminders: [], ...extra });
const addTask = (title, extra = {}) => app.kitty.request("/calendar/tasks", { title, timezone, priority: "normal", status: "todo", ...extra });
/** What the server holds of the weeks around today. */
const stored = async () => app.kitty.request(`/calendar?${new URLSearchParams({ start: at(-40, 0), end: at(60, 0), timezone })}`);
/** An empty calendar, for a test that says where things stand. */
async function clear() {
  const { events, tasks } = await stored();
  for (const id of new Set(events.filter((event) => !event.source_key).map((event) => event.id))) {
    const event = await app.kitty.request(`/calendar/events/${id}`);
    await app.kitty.request(`/calendar/events/${id}`, { revision: event.revision, scope: "all", changes: {}, delete: true });
  }
  for (const task of tasks) await app.kitty.request("/calendar/tasks", { id: task.id, revision: task.revision, delete: true });
}

const week = (page) => view(page, "Week");
const side = (page) => page.getByRole("complementary", { name: "Side panel" });
const title = (page) => page.locator("h1.title");
const words = (day, options) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
/** One of a few choices drawn side by side (ui/Select.svelte). */
const choice = (scope, name) => scope.getByRole("radio", { name, exact: true }).or(scope.getByRole("button", { name, exact: true }));
/** Runs `body` on an open calendar, then checks that the page raised no error. */
async function calendar(options, body, hash = "calendar") {
  const { page, problems, context } = await open(hash, options);
  page.setDefaultTimeout(10_000);
  await idle(page);
  if (hash === "calendar") await view(page, options.viewport === PHONE ? "Day" : "Week").waitFor({ timeout: 60_000 });
  await body(page, context);
  assert.deepEqual(problems, []);
  await context.close();
}
/** Turns the wheel over a point, with Ctrl as a pinch on the touchpad does. */
const wheel = (page, deltaY, [x, y] = [800, 400], ctrlKey = false, deltaX = 0) => page.locator(".main").evaluate((node, event) =>
  void node.dispatchEvent(new WheelEvent("wheel", { ...event, bubbles: true, cancelable: true })), { deltaX, deltaY, ctrlKey, clientX: x, clientY: y });
/** The hours one sees, as they are written: the first and the last. */
const hoursSeen = (page) => page.locator(".sheet .part").evaluate((part) => {
  const box = part.getBoundingClientRect();
  const seen = [...part.querySelectorAll("[data-hour]")].filter((node) => { const { top, bottom } = node.getBoundingClientRect(); return top >= box.top - 1 && bottom <= box.bottom + 1; });
  return [seen[0], seen.at(-1)].map((node) => Number(node.dataset.hour));
});

describe("the page alone", () => {
  // Seven columns cannot be read on a phone.
  test("a window opens on the week, a phone on today; neither has a header, tabs or a New button", async () => {
    for (const [viewport, name] of [[DESKTOP, "Week"], [PHONE, "Day"]]) await calendar({ viewport }, async (page) => {
      assert.equal(await pill(page).getByRole("button", { pressed: true }).getAttribute("aria-label"), name);
      assert.equal(await page.locator(".page-head:visible").count(), 0);
      assert.equal(await title(page).textContent(), words(localDay(), { month: "long" }));
    });
  });

  for (const [name, viewport] of [["the owner's window", DESKTOP], ["a narrow one", { width: 952, height: 830 }], ["a phone", PHONE]])
    test(`in ${name} every view reaches the edges of the window and nothing scrolls sideways or lies under the foot`, () => calendar({ viewport }, async (page) => {
      for (const name of VIEWS) {
        await show(page, name);
        const body = await rect(page.getByRole("region", { name: "Calendar workspace" }));
        assert.ok(Math.abs(body.top) <= 1 && Math.abs(body.right - viewport.width) <= 1, `${name}: the page is ${JSON.stringify(body)}`);
        const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("main, main *")]
          .filter((node) => node.scrollWidth > node.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(node).overflowX)).map((node) => node.className || node.tagName));
        assert.deepEqual(sideways, [], `${name} scrolls sideways`);
        const [last, foot] = await page.evaluate(() => [Math.max(0, ...[...document.querySelectorAll(".sheet .part, .main > .list:not([hidden])")].map((node) => node.getBoundingClientRect().bottom)), document.querySelector(".calendar .foot").getBoundingClientRect().top]);
        assert.ok(last <= foot + 8, `${name} reaches ${last}, under the foot at ${foot}`);
      }
    }));

  test("Ctrl+F and ⋯ Full screen give it the whole window; Escape gives it back; a bare F is a letter", () => calendar({ viewport: DESKTOP }, async (page) => {
    const full = () => page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
    const back = () => page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-fullscreen"));
    for (const enter of [() => page.keyboard.press("Control+f"), () => menu(page, /^Full screen/)]) {
      await enter();
      await full();
      const body = await rect(page.getByRole("region", { name: "Calendar workspace" }));
      assert.ok(DESKTOP.width - body.right <= 1 && DESKTOP.height - body.bottom <= 1 && body.left <= 1, `full screen is ${JSON.stringify(body)}`);
      await page.keyboard.press("Escape");
      await back();
    }
    await page.keyboard.type("fri");
    assert.equal(await line(page).inputValue(), "fri");
    await back();
  }));

  test("Rika's card over the page leaves the pill in reach", () => calendar({ viewport: DESKTOP }, async (page) => {
    const right = async () => { const { x, width } = await pill(page).boundingBox(); return Math.round(x + width); }, was = await right(), rika = page.locator(".dock");
    await page.keyboard.press("Control+r");
    await rika.waitFor();
    await until(async () => (await right()) < (await rika.boundingBox()).x, "the pill stands beside her");
    await page.keyboard.press("Escape");
    await rika.waitFor({ state: "detached" });
    await until(async () => (await right()) === was, "the pill is back at the right");
  }));

  test("the short line under the pill closes it, and it stays closed where it is; the line to write in stays", () => calendar({}, async (page) => {
    const short = page.getByRole("button", { name: /^(Hide|Show) calendar tools$/ }), middle = async () => { const { x, width } = await short.boundingBox(); return x + width / 2; }, was = await middle();
    await short.click();
    await pill(page).waitFor({ state: "detached" });
    assert.ok(Math.abs((await middle()) - was) <= 1, "the line went from under the pointer");
    await page.reload();
    await week(page).waitFor();
    assert.equal(await pill(page).count(), 0);
    await say(page, "month");
    await view(page, "Month").waitFor();
    await page.getByRole("button", { name: "Show calendar tools" }).click();
    await pill(page).waitFor();
  }));
});

describe("the page and the sidebar", () => {
  for (const viewport of [{ width: 1536, height: 960 }, { width: 1920, height: 1080 }])
    test(`at ${viewport.width} the hours and Monday are reached without the sidebar coming, and it can stand beside them`, () => calendar({ viewport }, async (page) => {
      const seen = () => page.locator(".side:is(.out, .beside)").count();
      const hour = await rect(page.locator("[data-hour]").first()), monday = await rect(page.locator(".sheet [data-date]").first());
      for (const x of [hour.left + 1, monday.left + 1]) {
        // As a hand does it: slower towards the end.
        for (const left of [300, 120, 40, 12, 3, 0]) await page.mouse.move(x + left, 420);
        await page.waitForTimeout(250);
        assert.equal(await seen(), 0, `the sidebar comes at ${x}`);
      }
      assert.equal((await rect(page.locator("main"))).left, 0);
      await idle(page);
      await page.locator("main").focus();
      await page.keyboard.press("[");
      await until(async () => {
        const [side, main] = [await rect(page.locator(".side")), await rect(page.locator("main"))];
        return side.left === 8 && main.left === side.right + 8 && main.right === viewport.width;
      }, "the page stands beside it");
      const [side, first] = [await rect(page.locator(".side")), await rect(page.locator("[data-hour]").first())];
      assert.ok(first.left > side.right, "the sidebar lies over the hours");
    }));
});

describe("the line", () => {
  test("it takes what is typed wherever the keyboard rests: on nothing, on the window's page, on the calendar", () => calendar({}, async (page) => {
    for (const rest of [() => document.activeElement?.blur(), () => document.getElementById("main-content").focus(), () => document.querySelector(".calendar .columns").focus()]) {
      await page.evaluate(rest);
      await page.keyboard.type("january 25");
      assert.equal(await line(page).inputValue(), "january 25");
      await page.keyboard.press("Escape");
      await until(async () => (await line(page).inputValue()) === "", "Escape empties it");
    }
  }));

  test("a month that only borders on today stays where it is when one comes closer", async () => {
    const { page, problems, context } = await open("calendar", { viewport: DESKTOP });
    await page.clock.install({ time: new Date(2026, 11, 28, 10) });
    await page.reload();
    await idle(page);
    await week(page).waitFor();
    for (const said of ["january 25", "month", "week"]) { await say(page, said); await atRest(page); }
    await page.locator('.sheet [data-date="2027-01-25"]').waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("typing anywhere writes into it: a view, a month, a date and today go there", () => calendar({}, async (page) => {
    for (const name of ["Year", "Month", "Agenda", "Plan", "Day", "Week"]) await show(page, name);
    const year = Number(localDay().slice(0, 4)), month = Number(localDay().slice(5, 7));
    await say(page, "march");
    await until(async () => (await title(page).textContent()) === "March", "March shows");
    const monday = await page.locator(".sheet .day").first().getAttribute("data-date");
    assert.ok(monday.startsWith(`${year + (month > 3 ? 1 : 0)}-03-0`), `March begins with ${monday}`);
    await say(page, "today");
    await page.locator(`.sheet [data-date="${localDay()}"][aria-current="date"]`).waitFor();
    await say(page, "tomorrow");
    await view(page, "Day").waitFor();
    await view(page, "Day").getByText(`${words(localDay(1), { weekday: "short" })} ${Number(localDay(1).slice(8))}`, { exact: true }).waitFor();
    assert.equal(await line(page).inputValue(), "");
  }));

  test("while one writes, the thing stands faintly where it will land; Enter puts it there, Escape takes it away", async () => {
    await clear();
    await calendar({}, async (page) => {
      await page.keyboard.type("gym today 6pm 1h");
      await faint(page).getByText("6:00 – 7:00").waitFor();
      // Its evening is in sight although the page ended at 5 before.
      await until(async () => (await rect(faint(page))).bottom < (await rect(page.locator(".calendar .foot"))).top, "it stands on the page");
      await page.keyboard.press("Escape");
      await faint(page).waitFor({ state: "detached" });
      assert.equal(await line(page).inputValue(), "");
      await say(page, "gym today 6pm 1h");
      await block(page, "Gym").waitFor();
      await until(async () => (await line(page).inputValue()) === "", "the line is empty again");
      const [gym] = (await stored()).events;
      assert.deepEqual([gym.title, new Date(gym.start).getHours(), Date.parse(gym.end) - Date.parse(gym.start)], ["Gym", 18, 3_600_000]);
      await say(page, "pay rent today");
      await block(page, "Pay rent").getByRole("checkbox").waitFor();
      assert.equal((await stored()).tasks[0].due, localDay());
      await say(page, "lunch with Mira today 12:30 at Café Rose every week");
      await block(page, "Lunch with Mira").first().waitFor();
      const lunch = (await stored()).events.find((event) => event.title === "Lunch with Mira");
      assert.deepEqual([lunch.location, lunch.rrule], ["Café Rose", "FREQ=WEEKLY"]);
    });
  });

  test("what lands on another day says which one, and Enter goes there", async () => {
    await clear();
    await calendar({}, async (page) => {
      const day = localDay(21), name = words(day, { month: "short", day: "numeric" });
      await page.keyboard.type(`dentist ${name} 9:15`);
      await page.locator(".line output").getByText(`${words(day, { weekday: "short" })} ${name}, 9:15`).waitFor();
      assert.equal(await faint(page).count(), 0);
      await page.keyboard.press("Enter");
      await block(page, "Dentist").waitFor();
      await page.locator(`.sheet [data-date="${day}"]`).waitFor();
    });
  });

  test("what could not be saved stays written, with the reason", () => calendar({}, async (page) => {
    await page.route("**/api/calendar/events", (route) => route.fulfill({ status: 500, json: { error: "The disk is full." } }));
    await say(page, "gym today 6pm");
    await page.getByRole("alert").filter({ hasText: "The disk is full." }).waitFor();
    assert.equal(await line(page).inputValue(), "gym today 6pm");
  }));

  test("the arrows step in time, on the page and from the empty line; the window keeps its own keys", () => calendar({}, async (page) => {
    const first = () => page.locator(".sheet .day").first().getAttribute("data-date");
    const here = await first();
    await page.keyboard.press("ArrowRight");
    const next = await first();
    assert.equal(Date.parse(next) - Date.parse(here), 7 * 864e5);
    await line(page).click();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await first(), here);
    await page.keyboard.press("Escape");
    await pill(page).getByRole("button", { name: "On", exact: true }).click();
    assert.equal(await first(), next);
    await pill(page).getByRole("button", { name: "Today" }).click();
    assert.equal(await first(), here);
    await page.keyboard.press("?");
    await page.getByRole("dialog", { name: "Shortcuts" }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await line(page).inputValue(), "", "? was written into the line");
  }));

  test("Agenda and Plan have addresses, which work again and again", () => calendar({}, async (page) => {
    for (const [slug, name] of [["agenda", "Agenda"], ["plan", "Day plan"], ["agenda", "Agenda"]]) {
      await page.evaluate((slug) => { location.hash = `#calendar/${slug}`; }, slug);
      await page.getByRole("region", { name, exact: true }).waitFor();
    }
    await show(page, "Week");
    await page.evaluate(() => { location.hash = "#calendar/agenda"; });
    await page.getByRole("region", { name: "Agenda" }).waitFor();
  }));
});

describe("closer, farther, on in time", () => {
  test("the wheel with Ctrl goes one view at a time, coming closer to the day under the pointer", () => calendar({ viewport: DESKTOP }, async (page) => {
    const day = localDay(closeBy()), [x] = await spot(page, day);
    await wheel(page, 25, [x, 400], true);
    await view(page, "Month").waitFor();
    await atRest(page);
    const number = await rect(page.locator(`.sheet [data-date="${day}"]`));
    await wheel(page, -25, [number.left + 40, number.top + 40], true);
    await week(page).waitFor();
    await atRest(page);
    const [column] = await spot(page, day);
    await wheel(page, -25, [column, 400], true);
    await view(page, "Day").getByText(`${words(day, { weekday: "short" })} ${Number(day.slice(8))}`, { exact: true }).waitFor();
  }));

  test("+ and − do the same, and the four short lines show only meanwhile", () => calendar({}, async (page) => {
    const marks = () => page.locator(".depth").evaluate((node) => node.classList.contains("on"));
    assert.equal(await marks(), false);
    await page.keyboard.press("-");
    await until(marks, "the lines show");
    await view(page, "Month").waitFor();
    await atRest(page);
    assert.equal(await marks(), false);
    await page.keyboard.press("-");
    await view(page, "Year").waitFor();
    await atRest(page);
    await page.keyboard.press("+");
    await view(page, "Month").waitFor();
  }));

  test("with less motion the view changes without moving", () => calendar({ reducedMotion: "reduce" }, async (page) => {
    await page.evaluate(() => { window.drawn = 0; new MutationObserver(() => { window.drawn += document.querySelector(".main canvas:not([hidden])") ? 1 : 0; }).observe(document.querySelector(".main canvas"), { attributes: true }); });
    await show(page, "Month");
    await page.keyboard.press("ArrowRight");
    await wheel(page, -25, [800, 400], true);
    await week(page).waitFor();
    assert.equal(await page.evaluate(() => window.drawn), 0, "the page moved");
  }));

  test("two fingers pinch it", () => calendar({ viewport: DESKTOP, touch: true }, async (page) => {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, gap) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 800 - gap, y: 600, id: 1 }, { x: 800 + gap, y: 600, id: 2 }] });
    await touch("touchStart", 200);
    for (let gap = 190; gap >= 60; gap -= 10) await touch("touchMove", gap);
    await touch("touchEnd");
    await view(page, "Month").waitFor();
    await atRest(page);
    assert.equal(await faint(page).count(), 0, "a finger also picked a time");
  }));

  test("the wheel to the side goes on in time, one step a notch; a month goes on either way", () => calendar({}, async (page) => {
    const first = () => page.locator(".sheet .day").first().getAttribute("data-date");
    // A touchpad's run-out: many small events, the last ones smaller, never a multiple of 120.
    const swipe = (dir) => page.locator(".main").evaluate((node, dir) => {
      for (let n = 0; n < 40; n += 1) node.dispatchEvent(new WheelEvent("wheel", { deltaX: dir * Math.max(1, 20 - Math.floor(n / 3)), bubbles: true, cancelable: true }));
    }, dir);
    const here = await first();
    await wheel(page, 0, undefined, false, 100);
    assert.equal(Date.parse(await first()) - Date.parse(here), 7 * 864e5);
    await wheel(page, 0, undefined, false, -100);
    assert.equal(await first(), here);
    await wheel(page, 0, undefined, false, 30);
    assert.equal(await first(), here, "a nudge stepped");
    await wheel(page, 200);
    assert.equal(await first(), here, "up and down is for the hours");
    // However long its run-out goes on, a swipe is one step; the other way goes back at once.
    await swipe(1);
    assert.equal(Date.parse(await first()) - Date.parse(here), 7 * 864e5, "the run-out stayed one step");
    await swipe(-1);
    assert.equal(await first(), here, "the other way went back at once");
    // After a pause, the same way steps again.
    await swipe(1);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await swipe(1);
    assert.equal(Date.parse(await first()) - Date.parse(here), 14 * 864e5, "a swipe after the pause stepped again");
    await swipe(-1);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await swipe(-1);
    assert.equal(await first(), here, "back to where it started");
    await show(page, "Month");
    const month = await title(page).textContent();
    await wheel(page, 100);
    await until(async () => (await title(page).textContent()) !== month, "the month went on");
    const monthName = (offset) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset); return new Intl.DateTimeFormat("en-US", { month: "long" }).format(d); };
    // Three notches in quick succession are three months, not one.
    await wheel(page, 120);
    await wheel(page, 120);
    await wheel(page, 120);
    await until(async () => (await title(page).textContent()) === monthName(4), "three notches went on three months");
  }));
});

describe("the days", () => {
  /** Five past twelve, whatever time it is: the number of an hour gives way to the time beside it. */
  const pinned = { setup: async (context) => { const d = new Date(); d.setHours(12, 5, 0, 0); await context.clock.setFixedTime(d); } };

  test("a day opens on 8 to 5 and as long as what is on it, always whole but in a very low window", async () => {
    await clear();
    await calendar(pinned, async (page) => {
      assert.deepEqual(await hoursSeen(page), [8, 17]);
      await page.locator(".hour").getByText("12:05", { exact: true }).waitFor();
    });
    await addEvent("Early", at(0, 6, 30), at(0, 7, 30));
    await addEvent("Late", at(0, 21), at(0, 22, 15));
    await calendar(pinned, async (page) => {
      await block(page, "Late").waitFor();
      await until(async () => (await hoursSeen(page)).join() === "6,23", "all that is on it is seen");
    });
    await calendar({ ...pinned, viewport: { width: 1280, height: 420 } }, async (page) => {
      await block(page, "Late").waitFor();
      const [first, last] = await hoursSeen(page);
      assert.ok(first >= 6 && last < 23, `a low window shows ${first} to ${last}`);
    });
  });

  test("every hour is reached, 12 am to midnight: with the wheel over the hours or beside them, by key and with a finger; Today brings them back", async () => {
    await clear();
    await calendar({ ...pinned, viewport: DESKTOP, touch: true }, async (page, context) => {
      assert.deepEqual(await hoursSeen(page), [8, 17]);
      await page.mouse.move(800, 400);
      await page.mouse.wheel(0, -3000);
      await until(async () => (await hoursSeen(page))[0] === 0, "up to midnight");
      const [night, part] = [await rect(page.locator('[data-hour="0"]')), await rect(page.locator(".sheet .part"))];
      assert.ok(night.top >= part.top - 1, "12 am is cut");
      assert.equal(await page.locator('[data-hour="0"]').textContent(), "12 am");
      // Over the days' names the wheel means the hours too.
      await page.mouse.move(800, 50);
      await page.mouse.wheel(0, 6000);
      await until(async () => (await hoursSeen(page))[1] === 24, "down to midnight");
      assert.ok(await page.locator('[data-hour="24"]').isVisible());
      // The next week stands at the same hours, and Today opens as the calendar does.
      const down = () => page.locator(".sheet .part").evaluate((node) => node.scrollTop);
      const there = await down();
      await page.keyboard.press("ArrowRight");
      await until(async () => Math.abs((await down()) - there) < 2, "the next week forgot the hours");
      await say(page, "today");
      await until(async () => (await hoursSeen(page)).join() === "8,17", "Today brings them back");
      await say(page, "today");
      await page.keyboard.press("ArrowUp");
      await until(async () => (await hoursSeen(page))[0] === 7, "a key goes up an hour");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("PageDown");
      await until(async () => (await hoursSeen(page))[1] >= 23, "and a page down");
      const cdp = await context.newCDPSession(page), touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 1300, y, id: 1 }] });
      await page.evaluate(() => new MutationObserver(() => { if (document.querySelector(".thing.faint")) window.picked = true; }).observe(document.querySelector(".sheet"), { childList: true, subtree: true }));
      const before = await down();
      await touch("touchStart", 300);
      for (let y = 303; y <= 600; y += 9) await touch("touchMove", y);
      await touch("touchEnd");
      await until(async () => (await down()) < before - 200, "a finger moves them");
      assert.equal(await page.evaluate(() => window.picked), undefined, "the finger picked a time");
    });
  });

  test("what is being written comes in sight even when the hours are scrolled to midnight's end", async () => {
    await clear();
    await calendar({ ...pinned, viewport: DESKTOP }, async (page) => {
      await page.mouse.move(800, 400);
      await page.mouse.wheel(0, 3000);
      await until(async () => (await hoursSeen(page))[1] === 24, "down to midnight's end");
      await page.keyboard.type("gym today 9am");
      await faint(page).first().waitFor();
      await until(async () => {
        const [part, thing] = [await rect(page.locator(".sheet .part")), await rect(faint(page).first())];
        return thing.top >= part.top - 1 && thing.bottom <= part.bottom + 1;
      }, "9 am came into the visible hours");
      await page.keyboard.press("Escape");
    });
  });

  test("a time picked in the evening moves nothing: it stands where it was pressed, and so does what is written there", async () => {
    await clear();
    await calendar({ ...pinned, viewport: DESKTOP }, async (page) => {
      await page.mouse.move(800, 400);
      await page.mouse.wheel(0, 3000);
      await until(async () => (await hoursSeen(page))[1] === 24, "down to midnight");
      const eight = await rect(page.locator('[data-hour="20"]')), day = localDay();
      await page.mouse.click(...await spot(page, day, 20.1));
      await faint(page).first().waitFor();
      assert.deepEqual(await rect(page.locator('[data-hour="20"]')), eight, "the hours jumped under the hand");
      await say(page, "band practice");
      await until(async () => (await stored()).events.some((one) => one.title === "Band practice" && new Date(one.start).getHours() === 20), "it is at 8 pm");
      await block(page, "Band practice").waitFor();
      const [band, now] = [await rect(block(page, "Band practice")), await rect(page.locator('[data-hour="20"]'))];
      assert.deepEqual(now, eight, "the hours jumped when it was added");
      assert.ok(Math.abs(band.top - (now.top + 8)) <= 2);
      // Another week: the hours stay exactly where they were, and a press there moves nothing too.
      const seenBefore = await hoursSeen(page);
      await page.keyboard.press("ArrowRight");
      await until(async () => (await hoursSeen(page)).join() === seenBefore.join(), "the next week keeps the hours in sight");
      const there = await rect(page.locator('[data-hour="20"]'));
      await page.mouse.click(...await spot(page, localDay(7), 20.1));
      await faint(page).first().waitFor();
      assert.deepEqual(await rect(page.locator('[data-hour="20"]')), there, "the hours jumped after another week");
      await page.keyboard.press("Escape");
      await say(page, "today");
      await until(async () => (await hoursSeen(page)).join() === "8,21", "the page takes it in");
    });
  });

  test("what is carried to the lower edge goes on into the evening, and the zoom out begins where one looks", async () => {
    await clear();
    const created = await addEvent("Carry me", at(0, 14), at(0, 15));
    await calendar({ ...pinned, viewport: DESKTOP }, async (page) => {
      const event = block(page, "Carry me"), part = await rect(page.locator(".sheet .part")), box = await rect(event);
      await dragTo(page, event, [box.left + 34, part.bottom - 6], { drop: false });
      await until(async () => (await hoursSeen(page))[1] >= 22, "the hours go on under it");
      await page.mouse.move(box.left + 34, part.bottom - 120, { steps: 3 });
      await page.mouse.up();
      await settled(page);
      await until(async () => new Date((await app.kitty.request(`/calendar/events/${created.id}`)).start).getHours() >= 19, "it is in the evening");
      // Nothing of the hours that are out of sight is painted over the days' names while the page moves.
      const names = () => page.evaluate(() => {
        const canvas = document.querySelector(".main canvas"), k = canvas.width / canvas.clientWidth, over = document.querySelector(".sheet .part").offsetTop;
        const { data } = canvas.getContext("2d").getImageData(0, 0, Math.round(60 * k), Math.round((over - 2) * k));
        return data.some((value, n) => n % 4 === 3 && value > 0);
      });
      await pill(page).getByRole("button", { name: "Month", exact: true }).click();
      await page.waitForFunction(() => !document.querySelector(".main canvas").hidden);
      assert.equal(await names(), false, "hours are painted beside the days' names");
      await view(page, "Month").waitFor();
      await atRest(page);
      await show(page, "Week");
      await until(async () => (await hoursSeen(page))[0] === 8, "a week opened from the month opens as ever");
    });
  });

  test("words on a band read at 4.5:1 in every kind of theme, over or still to come", async () => {
    await clear();
    await addEvent("Clear inbox", at(0, 11), at(0, 12));
    await addEvent("Course outline", at(beside(), 12), at(beside(), 16), { color: "c5" });
    for (const theme of ["harness", "speed", "gruvbox", "c"]) await calendar({ theme }, async (page) => {
      await block(page, "Clear inbox").getByText("11:00 – 12:00", { exact: true }).waitFor();
      for (const name of ["Clear inbox", "Course outline"]) {
        const ratio = await block(page, name).evaluate((node) => {
          const lum = (value) => { const [r, g, b] = value.match(/[\d.]+/g).map(Number).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const word = getComputedStyle(node.querySelector(".words span")), [a, b] = [lum(word.color), lum(word.backgroundColor)].sort((x, y) => y - x);
          return (a + 0.05) / (b + 0.05);
        });
        assert.ok(ratio >= 4.5, `${theme}: “${name}” reads at ${ratio.toFixed(2)}`);
      }
    });
  });

  test("a week with nothing in it says the next date there is", async () => {
    await clear();
    const day = localDay(30);
    await addEvent("Registration ends", at(30, 17), at(30, 17, 30));
    await calendar({}, async (page) => {
      const says = `${words(day, { weekday: "short" })} ${words(day, { month: "short", day: "numeric" })}, 5 PM, Registration ends`;
      await week(page).getByText(says, { exact: true }).waitFor();
      await page.keyboard.type("gym today 6pm");
      await week(page).getByText(says, { exact: true }).waitFor({ state: "detached" });
    });
  });

  test("a press on an empty time takes that hour, a drag its length; the line gives it a name", async () => {
    await clear();
    await calendar({}, async (page) => {
      const day = localDay(beside());
      await page.mouse.click(...await spot(page, day, 14));
      await faint(page).getByText("2:00 – 3:00").waitFor();
      assert.equal(await line(page).evaluate((node) => node === document.activeElement), true);
      await page.keyboard.press("Escape");
      await faint(page).waitFor({ state: "detached" });
      const [from, to] = [await spot(page, day, 10), await spot(page, day, 11.4)];
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 5 });
      await page.mouse.up();
      await faint(page).getByText("10:00 – 11:30").waitFor();
      await say(page, "standup");
      await block(page, "Standup").waitFor();
      const [event] = (await stored()).events;
      assert.deepEqual([new Date(event.start).getDate(), new Date(event.start).getHours(), Date.parse(event.end) - Date.parse(event.start)], [Number(day.slice(8)), 10, 90 * 60_000]);
      // Over the hours it is a to-do; over several days in a month, one event.
      await page.mouse.click(...await spot(page, day));
      await say(page, "errand");
      await block(page, "Errand").getByRole("checkbox").waitFor();
      assert.equal((await stored()).tasks[0].due, day);
      await show(page, "Month");
      const month = localDay().slice(0, 8), corner = async (n) => { const box = await rect(page.locator(`.sheet [data-date="${month}${n}"]`)); return [box.left + 60, box.top + 70]; };
      await page.mouse.move(...await corner("09"));
      await page.mouse.down();
      await page.mouse.move(...await corner("10"), { steps: 5 });
      await page.mouse.up();
      await say(page, "trip");
      await until(async () => (await stored()).events.some((one) => one.title === "Trip" && one.start === `${month}09` && one.end === `${month}11`), "the trip spans two days");
    });
  });

  test("a drag moves an event by five minutes, its foot sets its end, and over the hours it lasts all day; Escape lets go", async () => {
    await clear();
    const created = await addEvent("Move me", at(0, 9), at(0, 10));
    const saved = () => app.kitty.request(`/calendar/events/${created.id}`);
    await calendar({ viewport: DESKTOP }, async (page) => {
      // Right after a drop the thing can measure 0,0 for a moment, before it is laid out again.
      const laid = async (locator) => { await until(async () => (await rect(locator)).height > 0, "it is laid out"); return rect(locator); };
      const day = localDay(beside()), event = block(page, "Move me"), top = async () => { const box = await laid(event); return [box.left + 34, box.top + 1]; };
      // Grabbed close to the event's own top edge, so the drop lands on the exact five minutes below.
      await dragTo(page, event, await spot(page, day, 12 + 5 / 60), { from: await top() });
      await settled(page);
      await event.getByText("12:05 – 1:05").waitFor();
      await until(async () => new Date((await saved()).start).getHours() === 12, "the drop is saved");
      assert.equal(new Date((await saved()).start).getDate(), Number(day.slice(8)));
      assert.equal(await page.getByRole("dialog", { name: "Event" }).count(), 0, "the drop opened the event");
      await event.waitFor();
      await until(async () => (await page.getByRole("alert").count()) === 0, "nothing failed");
      const foot = await laid(event.locator(".resize"));
      await dragTo(page, event, await spot(page, day, 14.5), { from: [foot.left + 20, foot.top + 4] });
      await event.getByText("12:05 – 2:30").waitFor();
      await until(async () => Date.parse((await saved()).end) - Date.parse((await saved()).start) === 145 * 60_000, "the end is saved");
      await dragTo(page, event, await spot(page, day));
      await until(async () => (await saved()).all_day === true, "it lasts all day");
      assert.deepEqual([(await saved()).start, await event.locator(".when").count()], [day, 0]);
      await menu(page, /^Undo last change/);
      await event.getByText("12:05 – 2:30").waitFor();
      await dragTo(page, event, await spot(page, day));
      await until(async () => (await saved()).all_day === true, "it lasts all day again");
      await dragTo(page, event, await spot(page, day, 10));
      await until(async () => (await saved()).all_day === false, "it has a time again");
      assert.equal(Date.parse((await saved()).end) - Date.parse((await saved()).start), 3_600_000);
      const before = await saved();
      await dragTo(page, event, await spot(page, day, 15), { drop: false });
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await event.getByText("10:00 – 11:00").waitFor();
      assert.equal((await saved()).revision, before.revision);
    });
  });

  test("a pen and a finger drag too", async () => {
    await clear();
    const created = await addEvent("By hand", at(0, 9), at(0, 10));
    await calendar({ viewport: DESKTOP, touch: true }, async (page, context) => {
      const cdp = await context.newCDPSession(page), event = block(page, "By hand");
      const hour = async () => new Date((await app.kitty.request(`/calendar/events/${created.id}`)).start).getHours();
      const pen = (type, [x, y], buttons) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, pointerType: "pen" });
      let box = await rect(event);
      await pen("mouseMoved", [box.left + 34, box.top + 2], 0);
      await pen("mousePressed", [box.left + 34, box.top + 2], 1);
      const noon = await spot(page, localDay(), 12);
      for (const share of [0.3, 0.6, 1]) await pen("mouseMoved", [noon[0], box.top + (noon[1] - box.top) * share], 1);
      await pen("mouseReleased", noon, 0);
      await until(async () => (await hour()) === 12, "the pen moved it");
      await event.getByText("12:00 – 1:00").waitFor();
      box = await rect(event);
      const touch = (type, [x, y] = []) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] });
      const three = await spot(page, localDay(), 15);
      await touch("touchStart", [box.left + 34, box.top + 2]);
      for (const share of [0.3, 0.6, 1]) await touch("touchMove", [three[0], box.top + (three[1] - box.top) * share]);
      await touch("touchEnd");
      await until(async () => (await hour()) === 15, "the finger moved it");
    });
  });

  test("a month is its weeks made small: a day says its names when pointed at, a press opens its week, and a thing carried on keeps its time", async () => {
    await clear();
    const month = localDay().slice(0, 8), on = (day, hour) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, day, hour).toISOString();
    await addEvent("Seminar", on(20, 9), on(20, 10));
    await addEvent("Away", `${month}20`, `${month}22`, { all_day: true });
    const moved = await addEvent("Moves", on(6, 9), on(6, 10));
    await calendar({}, async (page) => {
      await show(page, "Month");
      const days = view(page, "Month"), day = (n) => days.locator(`[data-date="${month}${n}"]`);
      assert.equal(await day("20").innerText(), "20\nAway", "words only for what lasts all day");
      assert.equal(await day("21").innerText(), "21", "and only where it begins");
      await day("20").hover();
      const told = page.locator(".tip");
      await until(async () => (await told.innerText()).replace(/\s+/g, " ").endsWith("20 Away Seminar 9:00 – 10:00"), "it says what stands on the day");
      await day("21").focus();
      await page.keyboard.press("Shift+Tab");
      await until(async () => /Seminar/.test(await told.innerText()), "and so does the keyboard's focus");
      assert.match(await day("20").getAttribute("aria-label"), /^Open the week of .*: Away, Seminar 9:00 – 10:00$/);

      const [band, to] = [await rect(day("06").locator("[data-event]")), await rect(day("08"))];
      await page.mouse.move(band.left + 30, band.top + 3);
      await page.mouse.down();
      await page.mouse.move(to.left + 40, to.top + 40, { steps: 5 });
      await page.mouse.up();
      await until(async () => new Date((await app.kitty.request(`/calendar/events/${moved.id}`)).start).toISOString() === on(8, 9), "it moved two days on");
      await view(page, "Month").waitFor();

      await day("20").click();
      await view(page, "Week").waitFor();
      await block(page, "Seminar").waitFor();
    });
  });

  test("in full screen too, only one of the two pages is seen while it moves", () => calendar({ viewport: DESKTOP }, async (page) => {
    await page.keyboard.press("Control+f");
    await page.locator("html[data-panel-fullscreen]").waitFor();
    // Two fingers that do not let go: the page stays between the two views.
    await page.evaluate(() => { const main = document.querySelector(".main"); main.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, ctrlKey: true, bubbles: true, cancelable: true, clientX: 600, clientY: 400 })); });
    await until(() => page.locator(".main canvas").isVisible(), "the canvas draws");
    assert.equal(await page.locator(".rest").evaluate((node) => getComputedStyle(node).opacity), "0");
    await atRest(page);
    assert.equal(await page.locator(".rest").evaluate((node) => getComputedStyle(node).opacity), "1");
  }));

  test("a year's day opens that day, a month's name the month; Plan puts a task into the first free half hour and takes it back", async () => {
    await clear();
    await addEvent("Plan busy 1", at(3, 8), at(3, 9));
    await addEvent("Plan busy 2", at(3, 9), at(3, 10, 30));
    await addTask("Plan me");
    await calendar({ viewport: DESKTOP }, async (page) => {
      await show(page, "Plan");
      for (let step = 0; step < 3; step += 1) await pill(page).getByRole("button", { name: "On", exact: true }).click();
      const plan = page.getByRole("region", { name: "Day plan" });
      await plan.getByRole("button", { name: /^Plan busy 2/ }).waitFor();
      await plan.getByRole("button", { name: "Plan Plan me", exact: true }).click();
      await plan.getByRole("button", { name: "Unplan Plan me (10:30 AM)" }).waitFor();
      assert.equal(await plan.locator(".timeline").getByText("Plan me").count(), 1, "the planned task is not drawn on the hours");
      await plan.getByRole("button", { name: "Unplan Plan me (10:30 AM)" }).click();
      await plan.getByRole("button", { name: "Plan Plan me", exact: true }).waitFor();
      await show(page, "Year");
      const day = localDay(3);
      await page.locator(`.sheet .tiny[data-date="${day}"]`).click();
      await view(page, "Day").waitFor();
      await block(page, "Plan busy 1").waitFor();
      await atRest(page);
      await show(page, "Year");
      await view(page, "Year").getByRole("button", { name: "May", exact: true }).click();
      await view(page, "Month").waitFor();
      assert.equal(await title(page).textContent(), "May");
    });
  });
});

describe("search and calendars", () => {
  test("search leaves only what matches, until it closes", async () => {
    await clear();
    await addEvent("Findable seminar", at(0, 9), at(0, 10));
    await addEvent("Other thing", at(0, 11), at(0, 12));
    await calendar({}, async (page) => {
      await block(page, "Other thing").waitFor();
      await menu(page, "Search");
      await page.keyboard.type("findable");
      await block(page, "Other thing").waitFor({ state: "detached" });
      await block(page, "Findable seminar").waitFor();
      assert.equal(await line(page).inputValue(), "", "the search was written into the line");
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

describe("beside the page", () => {
  test("] opens the side panel, whose month jumps to a day; the choice is remembered and ⋯ offers it", () => calendar({ viewport: DESKTOP }, async (page) => {
    assert.equal(await side(page).count(), 0, "the side panel is open on a first visit");
    const wide = (await rect(week(page))).width;
    await page.keyboard.press("]");
    await side(page).waitFor();
    assert.ok((await rect(week(page))).width < wide - 200, "the side panel lies over the page");
    const other = localDay(new Date().getDay() === 1 ? 8 : 7);
    if (other.slice(0, 7) !== localDay().slice(0, 7)) await side(page).getByRole("button", { name: "Next month" }).click();
    await side(page).getByRole("button", { name: `Go to ${other}` }).click();
    await page.locator(`.sheet [data-date="${other}"]`).waitFor();
    await page.reload();
    await side(page).waitFor();
    await menu(page, /^Hide side panel/);
    await side(page).waitFor({ state: "detached" });
  }));

  test("a task dragged onto a time leaves Tasks to schedule, and its box on the page completes and reopens it", async () => {
    await clear();
    await addTask("Write summary");
    await addEvent("Side by side", at(0, 15), at(0, 16));
    await calendar({ viewport: DESKTOP, storage: { "kitty.calendar.side": "1" } }, async (page) => {
      const waiting = side(page).getByRole("button", { name: /^Write summary/ });
      await waiting.waitFor();
      await dragTo(page, waiting, await spot(page, localDay(), 15));
      await waiting.waitFor({ state: "detached" });
      const task = block(page, "Write summary");
      await task.waitFor();
      const [a, b] = [await rect(task), await rect(block(page, "Side by side"))];
      assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1, "the task is drawn over the event");
      await task.getByRole("checkbox", { name: "Complete Write summary" }).click();
      await task.getByRole("checkbox", { name: "Reopen Write summary" }).click();
      await task.getByRole("checkbox", { name: "Complete Write summary" }).waitFor();
    });
  });

  test("a press opens a thing where it stands: it grows, what it would cover steps back, and small again it is as it was", async () => {
    await clear();
    const day = closeBy();
    await addEvent("Lunch with Mira", at(day, 12, 30), at(day, 13, 20), { location: "Café Rose" });
    await addEvent("Under it", at(day, 14), at(day, 15));
    await addEvent("Far from it", at(day, 9), at(day, 10));
    await calendar({ viewport: DESKTOP }, async (page) => {
      const small = await rect(block(page, "Lunch with Mira"));
      await block(page, "Lunch with Mira").getByRole("button", { name: /^Edit/ }).click();
      await until(async () => (await rect(card(page))).width === 300, "it is grown");
      const grown = await rect(card(page));
      assert.deepEqual([grown.top, grown.height], [small.top, 190], "it did not open where it stands");
      assert.ok(Math.abs(grown.left - small.left) <= 1 || Math.abs(grown.right - small.right) <= 1);
      // It stays the band of dots it was: square, without a frame, its words in the band's own ink.
      const look = (node) => { const style = getComputedStyle(node); return [style.borderRadius, style.borderTopWidth, style.color]; };
      const ink = await block(page, "Far from it").evaluate((node) => getComputedStyle(node).color);
      assert.deepEqual(await card(page).evaluate(look), ["0px", "0px", ink]);
      assert.equal(await card(page).getByLabel("Name", { exact: true }).evaluate((node) => getComputedStyle(node).color), ink);
      const lines = await card(page).getByRole("textbox").evaluateAll((nodes) => nodes.map((node) => node.value));
      assert.match(lines[1], /^\w{3} \w{3} \d+, 12:30 to 1:20$/);
      assert.deepEqual([lines[0], ...lines.slice(2)], ["Lunch with Mira", "Café Rose", ""]);
      const seen = (name) => block(page, name).evaluate((node) => getComputedStyle(node).opacity);
      await until(async () => (await seen("Under it")) === "0", "what it covers steps back");
      assert.equal(await seen("Far from it"), "1");
      await away(page);
      assert.deepEqual(await rect(block(page, "Lunch with Mira")), small);
      assert.equal(await seen("Under it"), "1");
      assert.equal(await faint(page).count(), 0, "the press beside it picked a time");
    });
  });

  test("at the right and at the foot it grows to the side with room, over nothing that writes", async () => {
    await clear();
    const sunday = (7 - new Date().getDay()) % 7;
    await addEvent("Last of the week", at(sunday, 16), at(sunday, 17));
    await calendar({ viewport: DESKTOP }, async (page) => {
      const small = await rect(block(page, "Last of the week"));
      await block(page, "Last of the week").getByRole("button", { name: /^Edit/ }).click();
      await until(async () => (await rect(card(page))).width === 300, "it is grown");
      const grown = await rect(card(page)), foot = await rect(line(page));
      assert.ok(Math.abs(grown.right - small.right) <= 1, "it does not end where the thing does");
      assert.ok(grown.bottom <= foot.top, "it lies over the line at the foot");
      // More has what is rarely needed, and still ends over the foot.
      await card(page).getByRole("button", { name: "More" }).click();
      await card(page).getByRole("combobox", { name: "Repeats" }).waitFor();
      await until(async () => (await rect(card(page))).height > 400, "it grew for its lines");
      const more = await rect(card(page));
      assert.ok(more.top >= 0 && more.bottom <= foot.top);
    });
  });

  test("every line is kept as it is left, every choice at once; Undo takes the last one back", async () => {
    await clear();
    const event = await addEvent("Lunch", at(0, 12, 30), at(0, 13, 30));
    const kept = () => app.kitty.request(`/calendar/events/${event.id}`);
    await calendar({ viewport: DESKTOP }, async (page) => {
      await page.getByRole("button", { name: /^Edit Lunch,/ }).click();
      await rewrite(page, "Name", "Late lunch");
      await until(async () => (await kept()).title === "Late lunch", "the name is kept");
      const when = card(page).getByLabel("Days and time", { exact: true });
      await when.fill("1:15 to 2");
      await page.keyboard.press("Enter");
      await card(page).waitFor({ state: "detached" });
      await until(async () => new Date((await kept()).start).toISOString() === at(0, 13, 15), "Enter keeps the time and closes");
      await page.getByRole("button", { name: /^Edit Late lunch, .*1:15/ }).click();
      await when.fill("some day");
      assert.equal(await when.getAttribute("aria-invalid"), "true");
      await page.keyboard.press("Escape");
      await card(page).waitFor({ state: "detached" });
      assert.equal(new Date((await kept()).start).toISOString(), at(0, 13, 15), "what is not understood changes nothing");

      await page.getByRole("button", { name: /^Edit Late lunch,/ }).click();
      await rewrite(page, "Note", "Bring the book");
      await card(page).getByRole("button", { name: "Undo" }).click();
      await until(async () => (await kept()).description === "", "Undo takes the note back");
      await until(async () => (await card(page).getByLabel("Note", { exact: true }).inputValue()) === "", "and the line says so");
      await card(page).getByRole("button", { name: "More" }).click();
      await card(page).getByRole("combobox", { name: "All day" }).click();
      await page.getByRole("option", { name: "Yes" }).click();
      await until(async () => (await kept()).start === localDay(), "it lasts all day");
      await until(async () => /^\w{3} \w{3} \d+$/.test(await when.inputValue()), "and says only its day");
    });
  });

  test("from the keyboard and with a pen: Enter opens it on its name, Tab goes through it, a tap opens and closes it", async () => {
    await clear();
    await addEvent("Tutoring", at(0, 9), at(0, 10));
    await calendar({ viewport: DESKTOP }, async (page) => {
      const thing = page.getByRole("button", { name: /^Edit Tutoring,/ });
      await thing.focus();
      await page.keyboard.press("Enter");
      const name = card(page).getByLabel("Name", { exact: true });
      await until(() => name.evaluate((node) => node === document.activeElement), "it opens on its name");
      const passed = [];
      for (let n = 0; n < 5; n += 1) {
        await page.keyboard.press("Tab");
        passed.push(await page.evaluate(() => document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent));
      }
      assert.deepEqual(passed, ["Days and time", "Place", "Note", "More", "Delete"]);
      await page.keyboard.press("Escape");
      await card(page).waitFor({ state: "detached" });
      assert.equal(await thing.evaluate((node) => node === document.activeElement), true, "the focus is lost");
      const pen = await page.context().newCDPSession(page);
      const tap = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await pen.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, pointerType: "pen" }); };
      const box = await rect(thing);
      await tap(box.left + 20, box.top + 8);
      await card(page).waitFor();
      await tap(box.left < 900 ? 1240 : 400, 60);
      await card(page).waitFor({ state: "detached" });
    });
  });

  test("a repeating event asks once which days a change is for; several weekdays make a thing repeat", async () => {
    await clear();
    const series = await addEvent("Seminar", at(0, 6), at(0, 7), { rrule: "FREQ=DAILY;COUNT=3" });
    const titles = async () => (await app.kitty.request(`/calendar?${new URLSearchParams({ start: at(-1, 0), end: at(4, 0), timezone })}`)).events.map((event) => event.title).sort();
    await calendar({}, async (page) => {
      const which = card(page).getByRole("group", { name: "Which days are meant" });
      const rename = async (from, to, scope) => {
        await page.getByRole("button", { name: new RegExp(`^Edit ${from},`) }).first().click();
        await card(page).getByLabel("Name", { exact: true }).fill(to);
        await page.keyboard.press("Enter");
        await which.getByRole("button", { name: scope, exact: true }).click();
        // It was left before the question: the answer closes it.
        await card(page).waitFor({ state: "detached" });
      };
      await rename("Seminar", "Seminar A", "This one");
      await until(async () => (await titles()).join() === "Seminar,Seminar,Seminar A", "only this one changed");
      await page.getByRole("button", { name: /^Edit Seminar A,/ }).click();
      await card(page).getByLabel("Name", { exact: true }).fill("Dropped");
      await page.locator("h1.title").click();
      await which.waitFor();
      await away(page);
      assert.deepEqual(await titles(), ["Seminar", "Seminar", "Seminar A"], "left without an answer nothing changes");

      // Once answered it holds for what follows, and the rule is never one day's.
      await page.getByRole("button", { name: /^Edit Seminar A,/ }).click();
      await rewrite(page, "Place", "Room 9");
      await which.getByRole("button", { name: "All", exact: true }).click();
      await until(async () => (await app.kitty.request(`/calendar/events/${series.id}`)).location === "Room 9", "the place is all of theirs");
      await rewrite(page, "Note", "Slides");
      await until(async () => (await app.kitty.request(`/calendar/events/${series.id}`)).description === "Slides", "it does not ask again");
      await away(page);

      const lab = await addEvent("Lab", at(0, 9), at(0, 10));
      await page.reload();
      await page.getByRole("button", { name: /^Edit Lab,/ }).click();
      await rewrite(page, "Days and time", "Mon Wed Fri, 9 to 10");
      await until(async () => (await app.kitty.request(`/calendar/events/${lab.id}`)).rrule === "FREQ=WEEKLY;BYDAY=MO,WE,FR", "it repeats");
    });
  });

  test("a visit to another tab keeps what was being written", async () => {
    await clear();
    const event = await addEvent("Half typed", at(0, 10), at(0, 11));
    await calendar({}, async (page) => {
      await page.getByRole("button", { name: /^Edit Half typed,/ }).click();
      await card(page).getByLabel("Name", { exact: true }).fill("Whole");
      await page.keyboard.press("Control+t");
      await week(page).waitFor({ state: "hidden" });
      await until(async () => (await app.kitty.request(`/calendar/events/${event.id}`)).title === "Whole", "it is kept");
      await page.keyboard.press("Control+PageDown");
      await page.getByRole("button", { name: /^Edit Whole,/ }).waitFor();
      await card(page).waitFor({ state: "detached" });
    });
  });

  test("what could not be saved stays open as it was written, with the reason; left again, it goes back", async () => {
    await clear();
    await addEvent("Stubborn", at(0, 10), at(0, 11));
    await calendar({}, async (page) => {
      await page.route("**/api/calendar/events/*", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "The disk is full." } }) : route.continue()));
      await page.getByRole("button", { name: /^Edit Stubborn,/ }).click();
      await card(page).getByLabel("Name", { exact: true }).fill("Gentle");
      await page.keyboard.press("Enter");
      await page.getByRole("alert").filter({ hasText: "The disk is full." }).waitFor();
      assert.equal(await card(page).getByLabel("Name", { exact: true }).inputValue(), "Gentle");
      await away(page);
      await page.getByRole("button", { name: /^Edit Stubborn,/ }).waitFor();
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
      const box = () => page.getByRole("checkbox", { name: "Complete Stubborn" }).first();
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
    const event = await addEvent("Two reminders", at(0, 14), at(0, 15), { reminders: [10, 45] });
    const reminders = async () => (await app.kitty.request(`/calendar/events/${event.id}`)).reminders;
    await calendar({}, async (page) => {
      await page.getByRole("button", { name: /^Edit Two reminders,/ }).click();
      await rewrite(page, "Name", "Still two");
      await until(async () => (await app.kitty.request(`/calendar/events/${event.id}`)).title === "Still two", "the name is kept");
      assert.deepEqual(await reminders(), [10, 45]);
      await card(page).getByRole("button", { name: "More" }).click();
      await card(page).getByRole("combobox", { name: "Reminder" }).click();
      await page.getByRole("option", { name: "1 hour before" }).click();
      await until(async () => (await reminders()).join() === "60", "the other one is kept");
    });
  });

  test("All tasks ignores the calendar's search, and what is written there is a task", async () => {
    await addTask("Unrelated chore");
    await calendar({}, async (page) => {
      await menu(page, "Search");
      await page.keyboard.type("zzz");
      await menu(page, "All tasks");
      await page.getByRole("region", { name: "All tasks" }).getByRole("button", { name: "Unrelated chore", exact: true }).waitFor();
      await say(page, "water plants today 6pm");
      await page.getByRole("region", { name: "All tasks" }).getByRole("button", { name: "Water plants", exact: true }).waitFor();
    });
  });

  test("All tasks lists every task, opens one, completes it and adds another", async () => {
    await addTask("Undated errand");
    await calendar({}, async (page) => {
      await menu(page, "All tasks");
      assert.equal(await page.evaluate(() => location.hash), "#calendar/tasks");
      const list = page.getByRole("region", { name: "All tasks" });
      await list.getByRole("button", { name: "Undated errand", exact: true }).click();
      await rewrite(page, "Name", "Errand in town", "Task");
      await rewrite(page, "Due", "sometime", "Task");
      assert.equal(await card(page, "Task").getByLabel("Due", { exact: true }).getAttribute("aria-invalid"), "true");
      await away(page, "Task");
      await list.getByRole("button", { name: "Errand in town", exact: true }).waitFor();
      await list.getByRole("checkbox", { name: "Complete Errand in town" }).click();
      await list.getByText("Finished", { exact: true }).click();
      await list.getByRole("checkbox", { name: "Reopen Errand in town" }).waitFor();
      await say(page, "feed the cat");
      await list.getByRole("button", { name: "Feed the cat", exact: true }).waitFor();
      await title(page).getByRole("button", { name: "Calendar" }).click();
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
