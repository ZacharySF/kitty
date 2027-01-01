// Home: the line he types into, what it finds and does, and what stands quietly around it while he does nothing.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, prefIs, startApp } from "./app.mjs";
import { patchReply } from "./buildRoutes.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (options = {}) => app.open("today", { viewport: DESKTOP, ...options });
const line = (page) => page.getByRole("textbox", { name: "Find, write down, plan or ask" });
const rikaLine = (page) => page.getByRole("textbox", { name: "Ask Rika" });
const cat = (page) => page.getByRole("button", { name: "Rika", exact: true });
const list = (page, name) => page.getByRole("list", { name });
/** The page with this and nothing else waiting. Ticks and letters are answered as the server does. */
function waiting({ tasks = [], letters = [], proposals = [], jobs = [] } = {}) {
  const open = new Map(tasks.map((task) => [task.id, { revision: 1, status: "todo", subject_id: null, ...task }]));
  const history = letters.map((letter) => ({ kind: "mail", reply_kind: "thanks", status: "draft", auto: false, send_after: null, sent_at: null, error: null, body: "Hi,\n\nThank you!", created_at: new Date().toISOString(), ...letter }));
  const sent = [];
  const setup = (context) => Promise.all([
    context.route("**/api/rika/history*", (route) => route.fulfill({ json: { items: history, has_more: false, next_before: null } })),
    context.route(/\/api\/calendar(\?|$)/, (route) => patchReply(route, (body) => ({ ...body, events: [], tasks: [...open.values()] }))),
    context.route("**/api/calendar/tasks", (route) => {
      const { id, status } = route.request().postDataJSON();
      open.set(id, { ...open.get(id), status });
      return route.fulfill({ json: { ...open.get(id), undo_id: 7 } });
    }),
    context.route("**/api/calendar/undo", (route) => { for (const [id, task] of open) open.set(id, { ...task, status: "todo" }); return route.fulfill({ json: { ok: true } }); }),
    context.route("**/api/reminders", (route) => route.fulfill({ json: { due: [], upcoming: [] } })),
    context.route("**/api/mail", (route) => route.fulfill({ json: { client_present: true, token_present: true, ready: true, last_check: null, proposals } })),
    context.route("**/api/jobs?*", (route) => (new URL(route.request().url()).searchParams.get("view") === "inbox" ? route.fulfill({ json: { jobs, total: jobs.length } }) : route.continue())),
    context.route("**/api/rika/mail/drafts/*/*", (route) => {
      const [id, verb] = new URL(route.request().url()).pathname.split("/").slice(-2), letter = history.find((one) => one.id === id);
      sent.push(`${verb} ${id}`);
      return route.fulfill({ json: { draft: { ...letter, status: verb === "send" ? "scheduled" : "cancelled", send_after: new Date(Date.now() + 10_000).toISOString() } } });
    }),
  ]);
  return { setup, sent };
}
const day = (by) => { const now = new Date(); now.setDate(now.getDate() + by); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const LATE = { id: "t1", title: "Return the library books", due: day(-1) }, DUE = { id: "t2", title: "Email the lab report", due: day(2) };
const LETTERS = [{ id: "m1", to: "jordan.lee@studygroup.example", subject: "Re: Problem set" }, { id: "m2", to: "maya@northwind.example", subject: "Re: Pick a time" }];
const ANSWER = { event_id: 1, job_id: 2, company: "Globex", title: "Backend Intern", to_status: "oa" };
const JOB = { id: 5, title: "Trading Intern", company: "Copper Fox", location: "New York", is_remote: false };
const found = (page) => page.getByRole("list", { name: "Found" });
const word = (page) => page.locator(".drawn button");
/** A Thursday, so "tue" and "tuesday" both fall after it and resolve the same way every run. */
const pinned = (context) => context.clock.install({ time: new Date("2026-12-31T12:22:00") });
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);

test("typing anywhere on Home lands in the line and shows what is found", async () => {
  const { notebooks } = await app.kitty.request("/notes");
  await app.kitty.request("/documents", { title: "Synthetic meeting notes", content: "# Aim\nPlan the week.", format: "markdown", notebook_id: notebooks[0].id });
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await page.mouse.click(700, 500);
  await page.keyboard.type("meeting notes");
  assert.equal(await line(page).inputValue(), "meeting notes");
  await found(page).getByText("Synthetic meeting notes").waitFor();
  await page.keyboard.press("ArrowDown");
  assert.equal(await found(page).getByRole("button").first().evaluate((button) => button === document.activeElement), true, "down does not reach what was found");
  await page.keyboard.press("Escape");
  assert.equal(await line(page).evaluate((field) => field === document.activeElement), true, "Escape does not bring the line back");
  assert.equal(await line(page).inputValue(), "meeting notes");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Enter puts an entry in the calendar, keeps a note, or opens what was found; Ctrl Z brings back an entry and a note", async () => {
  const { notebooks } = await app.kitty.request("/notes");
  const paper = await app.kitty.request("/documents", { title: "Synthetic agenda page", content: "# Agenda", format: "markdown", notebook_id: notebooks[0].id });
  const { page, problems, context } = await open({ setup: pinned });
  await line(page).waitFor();
  // An entry: it goes into the calendar, stands there a moment, and Ctrl Z brings the words back.
  await line(page).fill("gym tue 9am");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /gym/i }).waitFor();
  await page.keyboard.press("Control+z");
  assert.equal(await line(page).inputValue(), "gym tue 9am");
  await page.getByRole("button", { name: /gym/i }).waitFor({ state: "detached" });
  // A note: kept as one, and Ctrl Z takes it back too.
  await line(page).fill("ask about late credit");
  while ((await word(page).innerText()) !== "Note") await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByRole("status").getByText("ask about late credit").waitFor();
  await page.keyboard.press("Control+z");
  assert.equal(await line(page).inputValue(), "ask about late credit");
  // Open: the line empties and the found page's own address is opened.
  await line(page).fill("agenda page");
  await found(page).getByText("Synthetic agenda page").waitFor();
  await page.keyboard.press("Enter");
  await at(page, `#documents/${paper.id}`);
  await page.goBack();
  assert.equal(await line(page).inputValue(), "", "what was opened is done with");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Tab changes the meaning shown; asking Rika gets her answer under the line", async () => {
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await line(page).fill("add a task buy milk");
  const first = await word(page).innerText();
  await word(page).click();
  const second = await word(page).innerText();
  assert.notEqual(first, second, "the grey word did not change");
  await page.keyboard.press("Tab");
  const third = await word(page).innerText();
  assert.notEqual(second, third);
  // However it got there, "ask" sends it to Rika and her reply stands under the line.
  while ((await word(page).innerText()) !== "Ask") await page.keyboard.press("Tab");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/rika/messages"));
  await page.keyboard.press("Enter");
  assert.equal((await sent).postDataJSON().text, "add a task buy milk");
  await page.getByText("Added the task buy milk").waitFor({ timeout: 15_000 });
  assert.deepEqual(problems, []);
  await context.close();
});

test("holding Space with nothing typed listens, and letting go sends what was heard; Space inside words just types one", async () => {
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await page.keyboard.type("ab cd");
  assert.equal(await line(page).inputValue(), "ab cd", "a space between words did not type");
  await line(page).fill("");
  await page.keyboard.down(" ");
  await page.waitForFunction(() => document.querySelector(".stand .line")?.classList.contains("away"), null, { timeout: 15_000 });
  assert.equal(await line(page).inputValue(), "", "holding Space typed into the line");
  // As long as a few words take; the browser's made-up voice beeps once a second.
  await page.waitForTimeout(3000);
  await page.keyboard.up(" ");
  // In the first hours after midnight she asks which day "tomorrow" is.
  await page.getByText(/Added the task Read chapter 3|Is “Read chapter 3” on/).first().waitFor({ timeout: 15_000 });
  assert.equal(await line(page).inputValue(), "Add a task Read chapter 3 tomorrow", "what was heard did not stand in the line");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Rika's cat wakes for her own line and sleeps again; what is typed there goes to her, not the calendar or a note", async () => {
  const { page, problems, context } = await open();
  await cat(page).waitFor();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "false");
  await cat(page).click();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "true");
  await rikaLine(page).waitFor();
  await rikaLine(page).fill("add a task buy stamps");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/rika/messages"));
  await page.keyboard.press("Enter");
  assert.equal((await sent).postDataJSON().text, "add a task buy stamps");
  await page.getByText("Added the task buy stamps").waitFor({ timeout: 15_000 });
  await cat(page).click();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "false");
  await rikaLine(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

const today = (page) => list(page, "Today");
const names = (page) => page.locator('[aria-label="Today"] .name').allInnerTexts();
/** The list, once it holds exactly these. */
const holds = (page, titles) => page.waitForFunction((titles) => JSON.stringify([...document.querySelectorAll('[aria-label="Today"] .name')].map((one) => one.textContent)) === JSON.stringify(titles), titles);
const PAPER = { id: "t3", title: "Buy graph paper", due: day(0) };

test("what is to be done today stands over the line, late first; what comes later is one line that unfolds", async () => {
  const { setup } = waiting({ tasks: [DUE, PAPER, LATE], letters: LETTERS, jobs: [JOB] });
  const { page, problems, context } = await open({ setup });
  await today(page).waitFor();
  assert.deepEqual(await names(page), [LATE.title, PAPER.title]);
  assert.equal(await today(page).getByText("late", { exact: true }).count(), 1);
  const last = await today(page).locator("li").last().boundingBox(), caret = await line(page).boundingBox();
  assert.ok(Math.abs(last.y + last.height - caret.y) < 1 && Math.abs(last.x - caret.x) < 1, "the line is not the list's next row");
  await page.getByRole("button", { name: /^1 by / }).click();
  await list(page, "Later").getByRole("button", { name: DUE.title, exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await list(page, "Later").waitFor({ state: "detached" });
  await page.keyboard.type("x");
  await page.locator(".today.dim").waitFor();
  assert.equal(await page.getByRole("button", { name: /^1 by / }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("plain words stay where they are typed as something to do today, one after the other; Ctrl Z takes the last one back", async () => {
  const { page, problems, context } = await open();
  await today(page).waitFor();
  const before = await names(page), stands = await line(page).boundingBox();
  await page.keyboard.type("water the plants");
  await word(page).getByText("Today").waitFor();
  await page.keyboard.press("Enter");
  await page.keyboard.type("oil the bike");
  await holds(page, [...before, "water the plants"]);
  const row = await today(page).locator("li").last().boundingBox();
  assert.ok(Math.abs(row.y - stands.y) < 1, `the words moved from ${stands.y} to ${row.y}`);
  await page.keyboard.press("Enter");
  await holds(page, [...before, "water the plants", "oil the bike"]);
  await page.waitForTimeout(500);
  await page.keyboard.press("Control+z");
  await holds(page, [...before, "water the plants"]);
  const { tasks } = await app.kitty.request(`/calendar?${new URLSearchParams({ start: new Date(Date.now() - 864e5).toISOString(), end: new Date(Date.now() + 864e5).toISOString(), timezone: "UTC" })}`);
  assert.deepEqual(tasks.filter((task) => /plants|bike/.test(task.title)).map((task) => [task.title, task.due]), [["water the plants", day(0)]]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("with the pointer: tomorrow, a new name with a day, delete; each comes back with Ctrl Z", async () => {
  for (const title of ["Sharpen the pencils", "Sort the slides"]) await app.kitty.request("/calendar/tasks", { title, due: day(0), timezone: "UTC", priority: "normal", status: "todo", tags: [], project: "", description: "", calendar_id: "personal" });
  const { page, problems, context } = await open();
  const row = (text) => today(page).locator("li", { hasText: text }), there = (text) => row(text).waitFor(), gone = (text) => row(text).waitFor({ state: "detached" });
  await there("Sharpen");
  const words = row("Sharpen").locator(".acts");
  await page.mouse.move(5, 400);
  assert.equal(await words.isVisible(), false);
  await row("Sharpen").hover();
  await words.waitFor();
  assert.deepEqual([...new Set(await today(page).locator("li").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height)))], [44], "a row is higher than the others");
  await words.getByText("tomorrow").click();
  await gone("Sharpen");
  await page.keyboard.press("Control+z");
  await there("Sharpen");
  await row("Sort").getByRole("button", { name: "Sort the slides", exact: true }).click();
  await page.keyboard.type(" and label them");
  await page.keyboard.press("Enter");
  await there("Sort the slides and label them");
  await row("Sort").getByRole("button", { name: /^Sort/ }).first().click();
  await page.keyboard.type(" tomorrow 5pm");
  await page.locator(".today small", { hasText: /5 pm/ }).waitFor();
  await page.keyboard.press("Escape");
  await there("Sort the slides and label them");
  await row("Sort").hover();
  await row("Sort").locator(".acts").getByText("delete").click();
  await gone("Sort");
  await page.keyboard.press("Control+z");
  await there("Sort the slides and label them");
  assert.deepEqual(problems, []);
  await context.close();
});

test("with the keyboard: up to the last row, over its words, done and back; a letter is typed in the line again", async () => {
  const { setup } = waiting({ tasks: [LATE, PAPER] });
  const { page, problems, context } = await open({ setup });
  await today(page).waitFor();
  const lit = () => page.evaluate(() => [document.activeElement.textContent, document.activeElement.closest("li")?.querySelector(".name").textContent]);
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await lit(), ["done", PAPER.title]);
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await lit(), ["focus", PAPER.title]);
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await lit(), ["done", LATE.title]);
  await page.keyboard.press("Enter");
  await holds(page, [PAPER.title]);
  await page.keyboard.press("Control+z");
  await holds(page, [LATE.title, PAPER.title]);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.type("x");
  assert.equal(await line(page).inputValue(), "x");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the letters open at a press; one is read before it goes, Send all sends the rest, Ctrl Z holds them back", async () => {
  const { setup, sent } = waiting({ letters: LETTERS });
  const { page, problems, context } = await open({ setup });
  await page.getByRole("button", { name: "2 letters to send" }).click();
  const letters = list(page, "Letters to send");
  await letters.getByRole("button", { name: "jordan.lee Problem set" }).click();
  assert.deepEqual(sent, []);
  const letter = page.getByRole("region", { name: "Letter to jordan.lee@studygroup.example" });
  await letter.getByText("Thank you!").waitFor();
  await page.keyboard.press("Enter");
  assert.deepEqual(sent, [], "Enter sent a letter");
  await page.keyboard.press("Escape");
  await letter.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Send all" }).click();
  await letters.waitFor({ state: "detached" });
  assert.deepEqual(sent, ["send m1", "send m2"]);
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "2 letters to send" }).waitFor();
  assert.deepEqual(sent.slice(2), ["undo m1", "undo m2"]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("new jobs show in a mode that tells them, an answer in every mode, and news is gone once it was opened", async () => {
  const { setup } = waiting({ proposals: [ANSWER], jobs: [JOB] });
  const { page, problems, context } = await open({ setup });
  await list(page, "News about jobs").getByText(ANSWER.title).waitFor();
  assert.equal(await page.getByText(JOB.title).count(), 0, "Student does not tell new jobs");
  await page.getByRole("navigation", { name: "Modes" }).getByRole("button", { name: "Work", exact: true }).click();
  await list(page, "News about jobs").getByText(JOB.title).waitFor();
  await list(page, "News about jobs").getByText(ANSWER.title).click();
  await at(page, "#pipeline");
  await page.goBack();
  await list(page, "News about jobs").getByText(JOB.title).waitFor();
  await page.waitForFunction((title) => !document.querySelector(".home").textContent.includes(title), ANSWER.title);
  assert.deepEqual(problems, []);
  await context.close();
});

test("pressing a mode changes what Home may tell; pressing the one you are in brings the sidebar", async () => {
  const { page, problems, context, prefs } = await open();
  const modes = page.getByRole("navigation", { name: "Modes" });
  await modes.getByRole("button", { name: "Student", exact: true }).waitFor();
  assert.equal(await modes.getByRole("button", { name: "Student", exact: true }).getAttribute("aria-current"), "true");
  await modes.getByRole("button", { name: "Work", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('nav[aria-label="Modes"] [aria-current="true"]')?.textContent === "Work");
  await prefIs(() => prefs.ui.home.mode, "work");
  assert.equal(await page.locator(".side.out").count(), 0);
  await modes.getByRole("button", { name: "Work", exact: true }).click();
  await page.locator(".side.out").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".side.out"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("an empty day has the line and the cat and no word", async () => {
  const bare = await open({ build: { ui: { home: { mode: "work" } } }, setup: waiting().setup });
  await cat(bare.page).waitFor();
  await bare.page.waitForFunction(() => !document.querySelector(".edges.away"));
  assert.equal(await bare.page.locator(".home .room").innerText().then((text) => text.replace(/[\sz\u200b]/g, "")), "", "an empty day has words");
  assert.deepEqual(bare.problems, []);
  await bare.context.close();
});

test("her stars stand still on a plain dark page and not under another look; she breathes, and lies still with less motion", async () => {
  const { page, problems, context } = await open({ setup: waiting().setup });
  const sky = page.locator(".room > canvas"), her = cat(page).locator("canvas");
  /** What a canvas shows, as one number. */
  const picture = (canvas) => canvas.evaluate((canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.reduce((sum, value, i) => (sum * 31 + value * (i % 251)) % 2147483647, 7));
  const changes = async (canvas) => { const before = await picture(canvas); await page.waitForTimeout(1200); return (await picture(canvas)) !== before; };
  await page.waitForFunction(() => { const canvas = document.querySelector(".home .cat canvas"); return canvas?.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean); });
  assert.ok(await picture(sky) !== 7, "no stars");
  assert.equal(await changes(sky), false, "the sky moves");
  assert.equal(await changes(her), true, "she does not breathe");
  assert.deepEqual(problems, []);
  await context.close();
  const quiet = await open({ theme: "speed", setup: waiting().setup, reducedMotion: "reduce" });
  const still = cat(quiet.page).locator("canvas");
  await quiet.page.waitForFunction(() => { const canvas = document.querySelector(".home .cat canvas"); return canvas?.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean); });
  assert.equal(await quiet.page.locator(".room > canvas").isVisible(), false, "stars on paper");
  const before = await picture(still);
  await quiet.page.waitForTimeout(1200);
  assert.equal(await picture(still), before, "she moves with less motion");
  await cat(quiet.page).click();
  await rikaLine(quiet.page).waitFor();
  assert.notEqual(await picture(still), before, "pressed, she does not look up");
  assert.deepEqual(quiet.problems, []);
  await quiet.context.close();
});

describe("petals", () => {
  test("they fall behind Home; a page's pane would hide them, so none are drawn there", async () => {
    const { page, problems, context } = await open({ build: { ui: { appearance: { background: "petals" } } } });
    const falling = () => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect.target.closest("[data-petals]")).length);
    await page.locator("[data-petals]").waitFor({ state: "attached" });
    assert.ok(await falling() > 0, "nothing falls on Home");
    await page.evaluate(() => { location.hash = "#goals"; });
    await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
    assert.equal(await falling(), 0, "petals still move behind a page that hides them");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

/** Which look is on. */
const look = (page) => page.evaluate(() => document.documentElement.dataset.theme);
const wears = (page, id) => page.waitForFunction((id) => document.documentElement.dataset.theme === id, id, { timeout: 15_000 });
const LOOKS = { theme: { base: "nord" }, ui: { themes: { installed: ["nord", "gruvbox", "aero"] } } };

test("a look's name typed alone puts it on and the line is empty again; with more around it, it is no name", async () => {
  const { page, problems, context } = await open({ build: LOOKS });
  await line(page).waitFor();
  let asked = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/rika/messages")) asked += 1; });
  await line(page).fill("put on gruvbox");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.change === "rise");
  await wears(page, "gruvbox");
  assert.equal(await line(page).inputValue(), "");
  await page.waitForFunction(() => !document.documentElement.dataset.change);
  await line(page).fill("gruvbox at nine");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  assert.equal(await look(page), "gruvbox");
  assert.equal(asked, 0, "the name went to Rika");
  assert.deepEqual(problems, []);
  await context.close();
});

test("each mode has its look: it comes out of the pressed word, and the one left remembers what it wore", async () => {
  const { page, problems, context, prefs } = await open({ build: LOOKS });
  const mode = (name) => page.getByRole("navigation", { name: "Modes" }).getByRole("button", { name, exact: true });
  await mode("Work").click();
  await prefIs(() => prefs.ui.home.mode, "work");
  assert.equal(await look(page), "nord", "a mode that never had a look changed it");
  await line(page).fill("kitty");
  await page.keyboard.press("Enter");
  await wears(page, "aero");
  await page.waitForFunction(() => !document.documentElement.dataset.change);
  await mode("Student").click();
  await page.waitForFunction(() => document.documentElement.dataset.change === "spread");
  await wears(page, "nord");
  await page.waitForFunction(() => !document.documentElement.dataset.change);
  await mode("Work").click();
  await wears(page, "aero");
  await prefIs(() => prefs.theme.base, "aero");
  assert.deepEqual(problems, []);
  await context.close();
});
