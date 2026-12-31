// The page of a class in the real app, with a set clock: it is there when the class begins, last time's page beside it and the
// slides under it, and it takes him away from nothing. And his pages along the left edge.
import assert from "node:assert/strict";
import { after, before, test as run } from "node:test";
import { startApp } from "./app.mjs";
import { at, deck, meets, notes, wrote, ZONE } from "./classHands.mjs";
import { along, lifted } from "./notesPen.js";

const VIEW = { width: 1536, height: 830 };
/** One that hangs says so by itself. */
const test = (name, body) => run(name, { timeout: 90_000 }, body);
let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const ink = (page) => page.locator(".view:not([hidden]) canvas[data-ink]");
const who = (page) => page.locator(".view:not([hidden]) .who");
const last = (page) => page.getByRole("button", { name: /^Last time/ });
const lines = (page) => page.getByRole("slider", { name: "Pages", exact: true });
const full = (page) => page.evaluate(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
const pages = async () => (await app.kitty.request("/notes")).pages;
/** The app at `time` of `day`, on `hash`. */
const openAt = (time, day, hash = "today", more = {}) => app.open(hash, { viewport: VIEW, timezoneId: ZONE, ...more, setup: async (context) => { await context.clock.install({ time: at(time, day) }); await more.setup?.(context); } });
async function stroke(page, [x, y] = [700, 600]) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const [dx, dy] of [[30, 20], [60, 40], [90, 20], [120, 0]]) await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}
/** The page `id` once it is saved with so many strokes. */
async function written(id, strokes) {
  let document;
  for (let i = 0; i < 100; i++) {
    ({ document } = await app.kitty.request(`/notes/pages/${id}`));
    if (document.elements.length === strokes) return document;
    await new Promise((next) => setTimeout(next, 50));
  }
  assert.fail(`${document.elements.length} strokes are kept, not ${strokes}`);
}
const settled = (page) => page.waitForFunction(() => !document.querySelector(".gives-way"));
/** The page of the class is there, and what was there is gone. */
async function begins(page) {
  await who(page).waitFor({ timeout: 20_000 });
  await settled(page);
}
// Every test has a course and a week of its own: all of them are on one calendar.

test("the page of a class is there when it begins, and nothing of it is stored before the first stroke", async () => {
  await meets(app.kitty, "MATH 152", "2027-01-28", "14:20", "15:35");
  const there = await pages(), { page, problems } = await openAt("14:19", "2027-01-28");
  await page.locator(".gives-way").waitFor({ timeout: 20_000 });
  await begins(page);
  assert.equal(await who(page).innerText().then((text) => text.replace(/\s+/g, " ")), "MATH 152 Thu Jan 28");
  assert.equal(await full(page), true);
  assert.equal(await page.title(), "MATH 152, Jan 28 · rika!");
  assert.deepEqual(await who(page).evaluate((node) => { const { left, top } = node.getBoundingClientRect(); return [left, top]; }), [60, 36]);
  assert.equal((await pages()).length, there.length);
  assert.equal((await app.kitty.request("/study/subjects")).subjects.some(({ name }) => name === "MATH 152"), false);
  await stroke(page);
  await page.waitForFunction(() => /^#notes\/\d+$/.test(location.hash));
  assert.match(await who(page).getAttribute("class"), /begun/);
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".who")).opacity === "0");
  const subject = (await app.kitty.request("/study/subjects")).subjects.find(({ name }) => name === "MATH 152"), made = (await pages()).find(({ title }) => title === "MATH 152, Jan 28");
  assert.equal(made.subject_id, subject.id);
  // The second stroke goes on the same page.
  await stroke(page, [300, 300]);
  await page.waitForTimeout(1200);
  assert.equal((await app.kitty.request(`/notes/pages/${made.id}`)).document.elements.length, 2);
  await page.goBack();
  await page.getByRole("heading", { name: "What do you want to do?" }).or(page.locator("[data-view=today]:not([hidden])")).first().waitFor();
  assert.equal(await full(page), false);
  assert.deepEqual(problems, []);
  await page.context().close();
  // He opens the app again in the same class: it came once. By hand it is the same page.
  const again = await openAt("14:40", "2027-01-28", "calendar");
  await again.page.locator('[data-event]', { hasText: "MATH 152" }).last().waitFor();
  await again.page.waitForTimeout(1500);
  assert.equal(await who(again.page).count(), 0);
  await again.page.locator('[data-event]', { hasText: "MATH 152" }).last().getByRole("button").first().click();
  await again.page.getByRole("dialog", { name: "Event" }).getByRole("button", { name: "Page", exact: true }).click();
  await again.page.waitForFunction((id) => location.hash === `#notes/${id}`, made.id);
  await settled(again.page);
  assert.equal(await full(again.page), true);
  assert.equal((await pages()).length, there.length + 1);
  assert.deepEqual(again.problems, []);
  await again.page.context().close();
});

test("left without a stroke, it was never there, and does not come back by itself", async () => {
  await meets(app.kitty, "PHYS 206", "2027-02-03", "12:40", "13:30", { repeats: "WE" });
  const there = await pages(), { page, problems } = await openAt("12:36", "2027-02-03");
  await begins(page);
  assert.match(await who(page).innerText(), /PHYS 206/);
  await page.goBack();
  await page.locator("[data-view=today]:not([hidden])").waitFor();
  await page.clock.fastForward(120_000);
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => location.hash), "#today");
  assert.equal(await page.locator(".view").count(), 1, "its tab is gone");
  assert.deepEqual([(await pages()).length, (await app.kitty.request("/study/subjects")).subjects.some(({ name }) => name === "PHYS 206")], [there.length, false]);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("it waits while he types or writes, and comes after he did nothing for a minute", async () => {
  await meets(app.kitty, "CSCE 222", "2027-02-09", "09:35", "10:50", { repeats: "TU" });
  const { page, problems } = await openAt("09:29", "2027-02-09", "notes");
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  await stroke(page);
  // The class begins while he writes.
  await page.clock.fastForward(75_000);
  await stroke(page, [500, 300]);
  await page.clock.fastForward(65_000);
  await page.waitForTimeout(600);
  assert.equal(await who(page).count(), 0, "a stroke is a minute old");
  // A menu that is open is not taken from him either.
  await page.getByRole("button", { name: "More canvas tools" }).click();
  await page.clock.fastForward(180_000);
  await page.waitForTimeout(600);
  assert.equal(await who(page).count(), 0, "a menu is open");
  await page.keyboard.press("Escape");
  await page.clock.fastForward(66_000);
  await begins(page);
  assert.match(await who(page).innerText(), /CSCE 222/);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("not on a day off, nor on an exam", async () => {
  await meets(app.kitty, "ANTH 403", "2027-03-16", "11:10", "12:25", { repeats: "TU" });
  await app.kitty.request("/calendar/events", { ...(await base("Spring break")), start: "2027-03-15", end: "2027-03-20", all_day: true });
  await meets(app.kitty, "ANTH 403 Exam 1", "2027-03-23", "11:10", "12:25", { repeats: "" });
  for (const day of ["2027-03-16", "2027-03-23"]) {
    const { page } = await openAt("11:12", day);
    await page.locator("[data-view=today]:not([hidden])").waitFor();
    await page.waitForTimeout(2000);
    assert.equal(await page.evaluate(() => location.hash), "#today", day);
    await page.context().close();
  }
});
const base = async (title) => ({ title, calendar_id: "personal", timezone: ZONE, description: "", location: "", url: "", rrule: "", exdates: [], privacy: "default", busy: true, reminders: [], attendees: [], attachments: [], event_type: "default", google_options: {}, subject_id: null, color: null });

test("last time's page stands beside it, grows when it is pointed at, and leaves with the first stroke", async () => {
  await meets(app.kitty, "ENGR 216", "2027-04-07", "16:10", "17:00", { repeats: "WE" });
  await wrote(app.kitty, { course: "ENGR 216", meeting: at("16:10", "2027-03-31"), title: "ENGR 216, Mar 31", elements: notes(["older"]) });
  const lab = await wrote(app.kitty, { course: "ENGR 216", meeting: at("08:00", "2027-04-05"), title: "ENGR 216, Apr 5", elements: notes(["washers or shells", "sin x + 1"]) });
  const { page, problems } = await openAt("16:10", "2027-04-07");
  await begins(page);
  await last(page).waitFor();
  const wide = () => last(page).evaluate((node) => { const { left, top, width } = node.getBoundingClientRect(); return [Math.round(left), Math.round(top), Math.round(width)]; }), rests = (want) => page.waitForFunction(([want]) => { const box = document.querySelector(".last").getBoundingClientRect(); return Math.abs(box.width - want) < 1; }, [want]);
  assert.deepEqual(await wide(), [60, 74, 300]);
  assert.equal(await last(page).evaluate((node) => getComputedStyle(node).opacity), "0.5");
  assert.ok(await last(page).locator("canvas").first().evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let lit = 0; for (let i = 0; i < data.length; i += 4) lit += data[i] > 128; return lit > 300; }), "his ink is on it");
  await page.mouse.move(150, 120);
  await rests(900);
  assert.ok(await last(page).evaluate((node) => Number(getComputedStyle(node).opacity) > 0.99), "it is as bright as it was written");
  // Pressed it opens, in the full screen it was in; Back returns to the empty page.
  await page.mouse.click(150, 120);
  await page.waitForFunction((id) => location.hash === `#notes/${id}`, lab);
  await page.locator(".who").waitFor({ state: "detached" });
  assert.equal(await full(page), true);
  await page.goBack();
  await page.waitForFunction(() => location.hash === "#notes/class");
  await last(page).waitFor();
  assert.equal(await full(page), true);
  // Large it covers half the page: what he writes there is a stroke on the page, from where it began.
  await page.mouse.move(150, 120);
  await rests(900);
  await stroke(page, [500, 300]);
  await page.waitForFunction(() => document.querySelector(".last").getBoundingClientRect().right < 0);
  await page.waitForFunction(() => /^#notes\/\d+$/.test(location.hash));
  const mine = Number(await page.evaluate(() => location.hash.split("/")[1]));
  assert.notEqual(mine, lab);
  const { elements } = await written(mine, 1);
  assert.ok(Math.abs(elements[0].x - 500) < 4 && Math.abs(elements[0].y - 300) < 4, `${elements[0].x}, ${elements[0].y}`);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("in the app the pen writes over last time's page from the first point on, and a tap opens it", async () => {
  await meets(app.kitty, "MATH 251", "2027-04-21", "10:20", "11:10", { repeats: "WE" });
  const older = await wrote(app.kitty, { course: "MATH 251", meeting: at("10:20", "2027-04-14"), title: "MATH 251, Apr 14", elements: notes(["older"]) });
  const { page, problems } = await openAt("10:20", "2027-04-21");
  /** What desktop/src/pen.rs hands the page. */
  const give = (samples) => page.evaluate((samples) => { const now = performance.now(); dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, ...more]) => [now + t, ...more]) } })); }, samples);
  await begins(page);
  await last(page).waitFor();
  const there = await pages();
  await give([[0, 150, 120, 0, 0, 0, 0]]);
  await page.waitForFunction(() => Math.round(document.querySelector(".last").getBoundingClientRect().width) === 900);
  await give([[0, 150, 120, 0.4, 0, 0, 1], [60, 151, 121, 0.4, 0, 0, 1], [70, 151, 121, 0, 0, 0, 0]]);
  await page.waitForFunction((id) => location.hash === `#notes/${id}`, older);
  assert.equal((await pages()).length, there.length, "a tap writes nothing");
  await page.goBack();
  await page.waitForFunction(() => location.hash === "#notes/class");
  await last(page).waitFor();
  // An F, as quickly as it is written: right where one begins, and where last time's page lies.
  await give([[0, 100, 135, 0, 0, 0, 0]]);
  for (const [from, to] of [[[100, 135], [160, 132]], [[106, 136], [98, 200]], [[101, 168], [140, 166]]]) { await give(lifted(along(from, to, 16))); await page.waitForTimeout(90); }
  await page.waitForFunction(() => /^#notes\/\d+$/.test(location.hash));
  await page.waitForFunction(() => document.querySelector(".last").getBoundingClientRect().right < 0);
  const [first] = (await written(await page.evaluate(() => location.hash.split("/")[1]), 3)).elements;
  assert.ok(Math.abs(first.x - 100) < 4 && Math.abs(first.w - 60) < 6, `the first from where it began: ${first.x}, ${first.w}`);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("the slides of the lecture come up under the empty page, and are kept with the first stroke", async () => {
  await meets(app.kitty, "PHIL 330", "2027-04-09", "15:00", "15:50", { repeats: "FR" });
  await wrote(app.kitty, { course: "PHIL 330", meeting: at("15:00", "2027-04-09"), title: "PHIL 330, Apr 9", elements: notes(["the mole"]) });
  // What the computer finds is tested in tests/test_class_slides.py; here it is found after a while.
  const slides = await app.kitty.request("/notes/slides", { data: deck(["ONE", "TWO", "THREE"]).toString("base64"), name: "Lecture.pdf" });
  let ready = false;
  const asked = [], kept = [];
  const { page, problems } = await openAt("15:00", "2027-04-16", "today", { setup: async (context) => {
    await context.route("**/api/notes/slides/class?*", (route) => { asked.push(new URL(route.request().url()).searchParams); return route.fulfill({ json: ready ? slides : {} }); });
    await context.route("**/api/notes/slides/keep", (route) => { kept.push(route.request().postDataJSON().file); return route.fulfill({ json: slides }); });
  } });
  await begins(page);
  await last(page).waitFor();
  ready = true;
  await page.clock.fastForward(4100);
  await page.waitForFunction(() => document.querySelector(".who").getBoundingClientRect().left === 1034);
  await page.waitForTimeout(900);
  assert.deepEqual([asked[0].get("course"), Date.parse(asked[0].get("since"))], ["PHIL 330", at("15:50", "2027-04-09").getTime()], "what is new since the last meeting ended");
  const box = await last(page).evaluate((node) => node.getBoundingClientRect().toJSON());
  assert.deepEqual([Math.round(box.left), Math.round(box.width)], [1034, 300]);
  // Turned dark, the first of them stands where the drawing has it: 900 px wide, 84 px from the left.
  const lit = (x0, y0, w, h) => ink(page).evaluate((node, part) => { const { data } = node.getContext("2d").getImageData(...part); let lit = 0; for (let i = 0; i < data.length; i += 4) lit += data[i] > 128; return lit; }, [x0, y0, w, h]);
  assert.ok(await lit(150, 150, 300, 110) > 500, "ONE");
  assert.equal(kept.length, 0);
  await stroke(page, [1100, 500]);
  await page.waitForFunction(() => /^#notes\/\d+$/.test(location.hash));
  await page.waitForFunction(() => document.querySelector(".last").getBoundingClientRect().left > innerWidth);
  await page.waitForTimeout(1200);
  const { document: doc } = await app.kitty.request(`/notes/pages/${await page.evaluate(() => location.hash.split("/")[1])}`);
  assert.deepEqual([doc.slides.map(({ x, y, w }) => [x, y, w]), doc.elements.length, kept], [[[84, 58, 900], [84, 773, 900], [84, 1488, 900]], 1, [slides.file]]);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("his pages stand along the edge: the pen brings them, runs along them, and a press opens one", async () => {
  const ids = [];
  await meets(app.kitty, "CHEM 107", "2027-08-25", "10:00", "10:50", { repeats: "WE" });
  for (const [i, day] of ["2027-08-25", "2027-09-01", "2027-09-08"].entries()) ids.push(await wrote(app.kitty, { course: "CHEM 107", meeting: at("10:00", day), title: `CHEM 107 ${i}`, elements: notes(Array.from({ length: i + 1 }, () => "the mole ratio")) }));
  const { page, problems } = await openAt("20:00", "2027-09-09", `notes/${ids[2]}`);
  await ink(page).waitFor();
  await page.waitForFunction(() => document.querySelector("[data-page-edge]"));
  await page.keyboard.press("f");
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
  // The middle of the edge is not theirs.
  await page.mouse.move(400, 415);
  await page.mouse.move(3, 415);
  await page.waitForTimeout(300);
  assert.equal(await lines(page).count(), 0);
  await page.mouse.move(400, 300);
  await page.mouse.move(3, 300);
  await lines(page).waitFor();
  assert.equal(await lines(page).getAttribute("aria-valuetext"), "CHEM 107, Wed Aug 25");
  assert.equal(await lines(page).getAttribute("aria-valuemax"), "3", "only the running semester");
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".edge")).opacity === "1");
  // Away to the right without a press, the page is back.
  await page.mouse.move(500, 300);
  await lines(page).waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => location.hash), `#notes/${ids[2]}`);
  // By key, from the page he is on; arrows and the wheel step, Escape leaves, Enter opens. The key after it is theirs already,
  // also when it comes before the next frame.
  assert.equal(await page.evaluate(async () => {
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "g", bubbles: true, cancelable: true }));
    await new Promise((soon) => setTimeout(soon));
    return document.activeElement.getAttribute("aria-label");
  }), "Pages");
  await lines(page).waitFor();
  const shows = (text) => page.waitForFunction((text) => document.querySelector(".edge")?.getAttribute("aria-valuetext") === text, text);
  await shows("CHEM 107, Wed Sep 8");
  await page.keyboard.press("ArrowUp");
  await shows("CHEM 107, Wed Sep 1");
  await page.mouse.move(100, 700);
  await shows("CHEM 107, Wed Sep 8");
  await page.mouse.wheel(0, -100);
  await shows("CHEM 107, Wed Sep 1");
  await page.keyboard.press("Escape");
  await lines(page).waitFor({ state: "detached" });
  assert.equal(await full(page), true, "Escape left only the lines");
  await page.mouse.move(400, 200);
  await page.mouse.move(3, 200);
  await lines(page).waitFor();
  await page.mouse.move(80, 200);
  const large = () => page.locator(".edge .large").evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let lit = 0; for (let i = 0; i < data.length; i += 4) lit += data[i] > 128; return lit; });
  await page.waitForTimeout(700);
  assert.ok(await large() > 300, "its ink stands there, large");
  await page.mouse.click(80, 200);
  await page.waitForFunction((id) => location.hash === `#notes/${id}`, ids[0]);
  await lines(page).waitFor({ state: "detached" });
  assert.equal(await full(page), true);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("beside the bar the edge of the window keeps both: his pages above and below its line, the bar in the middle", async () => {
  const id = await wrote(app.kitty, { course: "CHEM 107", meeting: at("10:00", "2027-09-15"), title: "CHEM 107 3", elements: notes(["sum of n"]) });
  const { page } = await openAt("20:00", "2027-09-16", `notes/${id}`);
  await ink(page).waitFor();
  await page.locator(".view:not([hidden])").press("]");
  await page.waitForFunction(() => document.querySelector("[data-page-edge]")?.getBoundingClientRect().left < 30);
  await page.mouse.move(400, 415);
  await page.mouse.move(2, 415);
  await page.locator(".side.out").waitFor();
  await page.mouse.move(700, 415);
  await page.locator(".side:not(.out)").waitFor({ state: "attached" });
  await page.waitForFunction(() => !document.querySelector(".side.out"));
  await page.mouse.move(400, 200);
  await page.mouse.move(2, 200);
  await lines(page).waitFor();
  assert.equal(await page.locator(".side.out").count(), 0);
  await page.context().close();
});
