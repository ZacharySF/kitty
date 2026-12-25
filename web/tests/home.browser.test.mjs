// Home: one question with Rika's field, and the cards of the mode you are in.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, prefIs, rect, startApp } from "./app.mjs";
import { patchReply } from "./buildRoutes.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (options = {}) => app.open("today", { viewport: DESKTOP, ...options });
const card = (page, id) => page.locator(`[data-card="${id}"]`);
const cards = (page) => page.locator("[data-card]").evaluateAll((nodes) => nodes.map((node) => node.dataset.card));
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || !animation.effect?.target?.closest?.(".cards")));
/** Two modes whose cards are known, whatever the defaults become. */
const MODES = { ui: { home: { mode: "class", modes: [
  { id: "class", name: "Class", cards: ["today", "todo", "note", "study"] },
  { id: "work", name: "Work", cards: ["goals", "jobs"] },
] } } };

describe("asking", () => {
  test("what is typed goes to Rika's page, where the answer arrives", async () => {
    const { page, problems, context } = await open();
    await page.getByRole("heading", { level: 1, name: "What do you want to do?" }).waitFor();
    const field = page.getByRole("textbox", { name: "Ask Rika" });
    await field.fill("add a task Water the plants");
    await page.getByRole("button", { name: "Send" }).click();
    await at(page, "#rika");
    await page.getByText(/^Added the task Water the plants\.?$/).first().waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a request that could not be sent waits in the field on her page, with why", async () => {
    const { page, problems, context } = await open({ setup: (context) => context.route("**/api/rika/messages", (route) => route.fulfill({ status: 503, json: { error: "Rika is starting" } })) });
    const field = page.getByRole("textbox", { name: "Ask Rika" });
    await field.fill("email Mira about Thursday");
    await page.keyboard.press("Enter");
    await at(page, "#rika");
    await page.getByText("Rika is starting").waitFor();
    assert.equal(await field.inputValue(), "email Mira about Thursday");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("what goes wrong with her there is said there", async () => {
    const { page, problems, context } = await open({ setup: (context) => context.route("**/api/rika/brain", (route) => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "That model is gone" } }) : route.continue()) });
    await page.getByRole("combobox", { name: "Thinking" }).click();
    await page.getByRole("option", { selected: false }).first().click();
    await page.getByRole("alert").getByText("That model is gone").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("cards", () => {
  test("they are one size, and a card's name opens its page", async () => {
    const { page, problems, context } = await open({ build: MODES });
    await card(page, "study").waitFor();
    assert.deepEqual(await cards(page), ["today", "todo", "note", "study"]);
    const sizes = await page.locator("[data-card]").evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return `${Math.round(box.width)}×${Math.round(box.height)}`; }));
    assert.equal(new Set(sizes).size, 1, sizes.join(", "));
    await card(page, "study").getByRole("button", { name: "Study", exact: true }).click();
    await at(page, "#study");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Study card draws the time of each of the last seven days", async () => {
    const day = (ago) => { const date = new Date(Date.now() - ago * 86_400_000); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
    const days = [[9, 9000], [2, 1800], [0, 3600]].map(([ago, seconds]) => ({ date: day(ago), seconds, subjects: [] }));
    const setup = (context) => context.route(/\/api\/study\?/, (route) => patchReply(route, (body) => ({ ...body, stats: { ...body.stats, today: day(0), today_seconds: 3600, days } })));
    const { page, problems, context } = await open({ build: MODES, setup });
    const bars = card(page, "study").locator(".week i");
    await bars.first().waitFor();
    assert.deepEqual(await bars.evaluateAll((nodes) => nodes.map((node) => node.style.height)), ["4%", "4%", "4%", "4%", "50%", "4%", "100%"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a note and a task are written in place, and a task is ticked off there", async () => {
    const { page, problems, context } = await open({ build: MODES });
    const note = card(page, "note");
    await note.getByRole("textbox", { name: "Quick note" }).fill("Bring the lab goggles");
    await page.keyboard.press("Enter");
    await note.getByRole("button", { name: "Bring the lab goggles" }).waitFor();
    assert.equal(await note.getByRole("textbox", { name: "Quick note" }).inputValue(), "");
    // The demo has reminders of its own: today's task must come before them to be seen.
    const todo = card(page, "todo");
    await todo.getByRole("textbox", { name: "Add a task for today" }).fill("Aardvark worksheet");
    await page.keyboard.press("Enter");
    const done = todo.getByRole("checkbox", { name: "Done: Aardvark worksheet" });
    await done.waitFor();
    await done.click();
    await done.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a note that could not be saved stays in its field, with why, even after a visit to another page", async () => {
    let refuse = true;
    const { page, problems, context } = await open({ build: MODES, setup: (context) => context.route("**/api/quick-notes/create", (route) => refuse ? route.fulfill({ status: 503, json: { error: "The server is restarting" } }) : route.continue()) });
    const note = card(page, "note"), field = note.getByRole("textbox", { name: "Quick note" });
    await field.fill("Order more index cards");
    await page.keyboard.press("Enter");
    await note.getByText("The server is restarting").waitFor();
    assert.equal(await field.inputValue(), "Order more index cards");
    await page.evaluate(() => (location.hash = "goals"));
    await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
    await page.evaluate(() => (location.hash = "today"));
    await field.waitFor();
    assert.equal(await field.inputValue(), "Order more index cards", "leaving Home dropped it");
    refuse = false;
    await field.press("Enter");
    await note.getByRole("button", { name: "Order more index cards" }).waitFor();
    assert.equal(await field.inputValue(), "");
    assert.equal(await note.getByRole("alert").count(), 0, "the old error stayed");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a tick the server refuses is taken back and says why; no card loses its list", async () => {
    const { page, problems, context } = await open({ build: MODES, setup: async (context) => {
      const refuse = (route) => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "Changed in another window" } }) : route.continue();
      await context.route("**/api/calendar/tasks", refuse);
      await context.route(/\/api\/reminders\/\d+\/complete$/, refuse);
    } });
    const todo = card(page, "todo"), box = todo.getByRole("checkbox").first();
    await box.waitFor();
    const rows = await todo.getByRole("listitem").count();
    await box.click();
    await todo.getByText("Changed in another window").waitFor();
    assert.equal(await todo.getByRole("listitem").count(), rows);
    assert.equal(await box.isChecked(), false);
    assert.equal(await card(page, "today").getByRole("alert").count(), 0, "Today shows To do's error");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Study card reads its numbers when they change, not every time the timer is asked for", async () => {
    let reads = 0;
    const { page, problems, context } = await open({ build: MODES, setup: (context) => context.route(/\/api\/study\?/, (route) => { reads += 1; return route.continue(); }) });
    page.on("dialog", (dialog) => void dialog.accept());
    await card(page, "study").getByRole("button", { name: "Start focus" }).click();
    await card(page, "study").getByRole("button", { name: /^Focus · / }).waitFor();
    await page.waitForTimeout(500);
    const before = reads;
    await page.waitForTimeout(4600);
    assert.equal(reads, before, "it asked again with every poll of the timer");
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Stop", exact: true }).click();
    await card(page, "study").getByRole("button", { name: "Start focus" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("only cards whose module is on are there", async () => {
    const { page, problems, context } = await open({ modules: [], build: MODES });
    await page.getByRole("textbox", { name: "Ask Rika" }).waitFor();
    assert.deepEqual(await cards(page), []);
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await card(page, "goals").waitFor();
    assert.deepEqual(await cards(page), ["goals"]);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("editing", () => {
  test("a card is dragged or moved with the arrow keys, taken off and added back; every change is saved as it is made", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const saved = () => prefs.ui.home.modes.find((mode) => mode.id === "class").cards;
    await page.keyboard.press("Control+Shift+Space");
    await page.getByRole("button", { name: "Done editing" }).waitFor();

    await card(page, "today").focus();
    await page.keyboard.press("ArrowRight");
    await prefIs(saved, ["todo", "today", "note", "study"], "→ did not move the card");
    await settled(page);

    const from = await rect(card(page, "note")), to = await rect(card(page, "todo"));
    await page.mouse.move(from.x + 60, from.y + 60);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await prefIs(saved, ["note", "todo", "today", "study"], "dragging did not move the card");
    await settled(page);

    await page.getByRole("button", { name: "Take Study off home" }).click();
    await prefIs(saved, ["note", "todo", "today"], "the card was not taken off");
    await page.getByRole("group", { name: "Edit home" }).getByRole("button", { name: "Goals", exact: true }).click();
    await prefIs(saved, ["note", "todo", "today", "goals"], "the card was not added");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Edit home" }).waitFor();
    await page.reload();
    await card(page, "goals").waitFor();
    assert.deepEqual(await cards(page), ["note", "todo", "today", "goals"]);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("modes", () => {
  test("pressing one, or Ctrl + Shift + M from any page, changes the cards", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await card(page, "goals").waitFor();
    assert.deepEqual(await cards(page), ["goals", "jobs"]);
    await prefIs(() => prefs.ui.home.mode, "work", "the mode was not saved");
    await page.evaluate(() => (location.hash = "goals"));
    await at(page, "#goals");
    await page.keyboard.press("Control+Shift+M");
    await at(page, "#today");
    await card(page, "study").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + Shift + M on a page with unsaved edits changes nothing when you stay", async () => {
    const { page, problems, context, prefs } = await app.open("profile", { viewport: DESKTOP, build: MODES });
    await page.getByRole("textbox", { name: "Full name" }).fill("Someone Else");
    page.once("dialog", (dialog) => void dialog.dismiss());
    await page.keyboard.press("Control+Shift+M");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => location.hash), "#profile");
    assert.equal(prefs.ui.home.mode, "class");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a mode is added from the cards on screen, named, and removed", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const names = () => prefs.ui.home.modes.map((mode) => mode.name);
    await page.getByRole("button", { name: "Edit home" }).click();
    const shelf = page.getByRole("group", { name: "Edit home" });
    await shelf.getByRole("textbox", { name: "New mode" }).fill("Exam week");
    await page.keyboard.press("Enter");
    await prefIs(names, ["Class", "Work", "Exam week"], "the mode was not added");
    await page.getByRole("navigation", { name: "Modes" }).locator('[aria-current="true"]', { hasText: "Exam week" }).waitFor();
    assert.deepEqual(await cards(page), ["today", "todo", "note", "study"]);
    await shelf.getByRole("textbox", { name: "This mode's name" }).fill("Finals");
    await page.keyboard.press("Tab");
    await prefIs(names, ["Class", "Work", "Finals"], "the mode was not renamed");
    await shelf.getByRole("button", { name: "Remove mode" }).click();
    await prefIs(names, ["Class", "Work"], "the mode was not removed");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("petals", () => {
  test("they fall behind Home, where there is room between the cards; a page's pane would hide them, so none are drawn there", async () => {
    const { page, problems, context } = await open({ build: { ui: { ...MODES.ui, appearance: { background: "petals" } } } });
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

describe("on a phone", () => {
  test("the cards stack, the field is whole, and nothing scrolls sideways", async () => {
    const { page, problems, context } = await open({ viewport: PHONE, touch: true, build: MODES });
    await card(page, "study").waitFor();
    const lefts = await page.locator("[data-card]").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1);
    // A card is as tall as what it holds: today has a line or two, the to-do list a full card.
    const [today, todo] = [await rect(card(page, "today")), await rect(card(page, "todo"))];
    assert.ok(today.height < todo.height - 40, `today is ${today.height}px tall, the to-do list ${todo.height}px`);
    const field = await rect(page.locator(".rika-field"));
    assert.ok(field.left >= 0 && field.right <= PHONE.width, JSON.stringify(field));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".page-body").scrollWidth <= document.querySelector(".page-body").clientWidth));
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("while editing, a finger scrolls from the cards and drags one by its handle, past the edge of the screen", async () => {
    const { page, problems, context, prefs } = await open({ viewport: PHONE, touch: true, build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "Edit home" }).click();
    const cdp = await context.newCDPSession(page);
    const first = await rect(card(page, "today"));
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    // A headless browser does not pan by touch: what decides it is who may take the touch.
    const takes = (locator) => locator.evaluate((node) => getComputedStyle(node).touchAction);
    assert.equal(await takes(card(page, "today")), "auto", "the cards hold the page still");
    assert.equal(await takes(card(page, "today").locator(".grip")), "none");
    await touch("touchStart", 100, first.y + 120);
    for (const y of [160, 220, 300]) await touch("touchMove", 100, first.y + y);
    await touch("touchEnd");
    assert.deepEqual(await cards(page), ["today", "todo", "note", "study"], "a finger on the card moved it");
    const grip = await rect(card(page, "today").locator(".grip"));
    const x = grip.x + grip.width / 2;
    await touch("touchStart", x, grip.y + grip.height / 2);
    for (let y = grip.y + 20; y < PHONE.height - 90; y += 40) await touch("touchMove", x, y);
    await touch("touchMove", x, PHONE.height - 90);
    await page.waitForFunction(() => { const node = document.querySelector(".page-body"); return node.scrollTop + node.clientHeight >= node.scrollHeight - 2; }, null, { timeout: 15_000 });
    await touch("touchEnd");
    await prefIs(() => prefs.ui.home.modes[0].cards.at(-1), "today", "the card did not reach the end");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
