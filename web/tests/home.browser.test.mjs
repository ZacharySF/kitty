// Home: one question with Rika's field, and the cards of the mode you are in.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, prefIs, reachBar, rect, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (options = {}) => app.open("today", { viewport: DESKTOP, ...options });
const card = (page, id) => page.locator(`[data-card="${id}"]`);
/** What stands on the board besides the question. */
const cards = (page) => page.locator('[data-card]:not([data-card="ask"])').evaluateAll((nodes) => nodes.map((node) => node.dataset.card));
const places = (page) => page.locator("[data-card]").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => { const box = node.getBoundingClientRect(); return [node.dataset.card, [box.x, box.y, box.width, box.height].map(Math.round).join(" ")]; })));
const bar = (page) => page.getByRole("combobox", { name: "Write something, or find a page" });
const edit = async (page) => { await page.keyboard.press("Control+Shift+Space"); await page.getByRole("button", { name: "Done", exact: true }).waitFor(); };
/** Takes a card near its top left and lets it go with that corner this far (in columns and rows) from where it was. */
async function drag(page, id, columns, rows, { drop = true } = {}) {
  const box = await rect(card(page, id)), column = (await rect(page.locator(".board"))).width / 48;
  await page.mouse.move(box.x + 40, box.y + 24);
  await page.mouse.down();
  await page.mouse.move(box.x + 40 + (columns * column) / 2, box.y + 24 + (rows * 20) / 2, { steps: 6 });
  await page.mouse.move(box.x + 40 + columns * column, box.y + 24 + rows * 20, { steps: 6 });
  if (drop) await page.mouse.up();
}
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || !animation.effect?.target?.closest?.(".board")));
/** What a drag or the clipboard carries: a drawn picture, whose pixels are all different when `noise` is set. */
const carried = (page, width, height, { name = "cat.png", type = "image/png", noise = false } = {}) => page.evaluateHandle(async ([width, height, name, type, noise]) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height }), draw = canvas.getContext("2d");
  draw.fillStyle = "#e08";
  draw.fillRect(0, 0, width, height);
  if (noise) {
    const pixels = draw.createImageData(width, height);
    for (let at = 0; at < pixels.data.length; at += 65536) crypto.getRandomValues(pixels.data.subarray(at, at + 65536));
    for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 255;
    draw.putImageData(pixels, 0, 0);
  }
  const data = new DataTransfer();
  data.items.add(new File([await new Promise((done) => canvas.toBlob(done, type))], name, { type }));
  return data;
}, [width, height, name, type, noise]);
const pictures = (page) => page.locator('[data-card^="image-"]');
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

  test("a long text and pictures given to her field move nothing on home, and are there again after a reload", async () => {
    const { page, problems, context } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const field = page.getByRole("textbox", { name: "Ask Rika" }), stood = await places(page), one = await rect(page.locator(".rika-field"));
    const lines = Array.from({ length: 30 }, (_, index) => `Line ${index + 1}`).join("\n");
    await field.fill(lines);
    const photo = await carried(page, 2000, 1500, { type: "image/jpeg", name: "photo.jpg", noise: true });
    await photo.evaluate((data) => document.querySelector('textarea[aria-label="Ask Rika"]').dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    await field.dispatchEvent("drop", { dataTransfer: await carried(page, 300, 200) });
    await page.locator(".rika-field .picture").nth(1).waitFor();
    const grown = await rect(page.locator(".rika-field"));
    assert.ok(grown.y === one.y && grown.height > one.height + 200, "the field does not grow down from where it stood");
    assert.deepEqual(await places(page), stood);
    assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest(".rika-field"), [grown.x + 30, grown.bottom - 12]), "a card covers the field");
    const sent = page.waitForRequest((request) => request.url().endsWith("/api/rika/messages"));
    await field.press("Enter");
    const { text, images } = (await sent).postDataJSON();
    assert.equal(text, lines);
    assert.deepEqual(images.map(({ data, width, height }) => [data.startsWith("/9j/") ? "jpeg" : "png", width, height]), [["jpeg", 1568, 1176], ["png", 300, 200]]);
    await at(page, "#rika");
    const shown = () => page.waitForFunction(() => { const all = [...document.querySelectorAll(".conversation .picture img")]; return all.length === 2 && all.every((image) => image.naturalWidth); });
    await shown();
    await page.reload();
    await shown();
    await page.locator(".you").filter({ hasText: "Line 30" }).waitFor();
    assert.equal(await pictures(page).count(), 0);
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
    const sizes = await page.locator('[data-card]:not([data-card="ask"])').evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return `${Math.round(box.width)}×${Math.round(box.height)}`; }));
    assert.equal(new Set(sizes).size, 1, sizes.join(", "));
    await card(page, "study").getByRole("button", { name: "Study", exact: true }).click();
    await at(page, "#study");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Study card says what each course in Cram still has today and when its exam is, and opens the one pressed", async () => {
    /** Noon that many days from now, so the count of days does not turn while the test runs. */
    const noon = (days) => { const day = new Date(); day.setHours(12, 0, 0, 0); return day.setDate(day.getDate() + days); };
    const courses = [
      { id: "math", title: "MATH 151", subject: "Engineering Mathematics I", left: 29, next: "Limits", exam: { label: "Final exam", at: noon(1) } },
      { id: "phys", title: "PHYS 206", subject: "", left: 0, next: null, exam: { label: "Final exam", at: noon(11) } },
      { id: "ecen", title: "ECEN 214", subject: "", left: null, next: null, exam: null },
    ];
    const setup = (context) => context.route(/\/api\/cram(\/courses)?$/, (route) => route.fulfill({ json: { state: "running", url: "http://127.0.0.1:65123", courses } }));
    const { page, problems, context } = await open({ build: MODES, setup });
    const rows = card(page, "study").getByRole("listitem");
    await rows.first().waitFor();
    assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.innerText.replace(/\s+/g, " ").trim())),
      ["MATH 151 29 left · exam tomorrow", "PHYS 206 Done today · exam in 11 days", "ECEN 214"]);
    await rows.nth(1).getByRole("link").click();
    await at(page, "#study");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("while Cram is away the Study card says so and leads to where it starts", async () => {
    let state = "stopped";
    const setup = (context) => context.route("**/api/cram/courses", (route) => route.fulfill({ json: { state, courses: [] } }));
    const { page, problems, context } = await open({ build: MODES, setup });
    await card(page, "study").getByText("Cram is not running.").waitFor();
    state = "missing";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await card(page, "study").getByText("Cram is not on this computer yet.").waitFor();
    await card(page, "study").getByRole("button", { name: "Open Study" }).click();
    await at(page, "#study");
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

  test("a focus is started, paused and gone on with on the Study card, which asks Cram once", async () => {
    let reads = 0;
    const { page, problems, context } = await open({ build: MODES, setup: (context) => context.route("**/api/cram/courses", (route) => { reads += 1; return route.fulfill({ json: { state: "running", courses: [] } }); }) });
    page.on("dialog", (dialog) => void dialog.accept());
    await card(page, "study").getByRole("button", { name: "Start focus" }).click();
    await card(page, "study").getByRole("button", { name: /^Pause · \d\d:\d\d$/ }).click();
    await card(page, "study").getByRole("button", { name: /^Resume · \d\d:\d\d$/ }).click();
    await card(page, "study").getByRole("button", { name: /^Pause · / }).waitFor();
    await page.waitForTimeout(2600);
    assert.equal(reads, 1, "it asked again with every poll of the timer");
    await reachBar(page);
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Stop", exact: true }).click();
    await card(page, "study").getByRole("button", { name: "Start focus" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a page, a sheet, a map and a document show how they start, and one that was deleted says so", async () => {
    const make = (path, body) => app.kitty.request(path, body);
    const sheet = await make("/sheets/create", { title: "Grades", columns: [{ name: "Class", type: "text" }, { name: "Mark", type: "number" }] });
    const [subject, mark] = sheet.columns.map((column) => column.id);
    await make("/sheets/rows/add", { id: sheet.id, revision: sheet.revision, cells: { [subject]: "Thermodynamics", [mark]: 91 } });
    const map = await make("/schema/create", { title: "Sailing", mode: "study" });
    const notebook = (await make("/notes")).notebooks[0].id;
    const paper = await make("/documents", { title: "Lab three", content: "# Aim\nMeasure the *drag* on a hull.", format: "markdown", notebook_id: notebook });
    const cards = [`sheet-${sheet.id}`, `map-${map.id}`, `document-${paper.id}`, "page-99999"];
    const { page, problems, context } = await open({ build: { ui: { home: { mode: "a", modes: [{ id: "a", name: "A", cards }] } } } });
    await card(page, cards[0]).getByRole("cell", { name: "Thermodynamics" }).waitFor();
    assert.deepEqual(await card(page, cards[0]).getByRole("cell").allTextContents(), ["Class", "Mark", "Thermodynamics", "91"]);
    await card(page, cards[1]).getByRole("button", { name: "Sailing" }).waitFor();
    await card(page, cards[2]).getByText("Measure the drag on a hull.").waitFor();
    await card(page, "page-99999").getByText("It was deleted.").waitFor();
    await card(page, cards[2]).getByRole("button", { name: "Lab three" }).click();
    await at(page, `#documents/${paper.id}`);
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
  const saved = (prefs) => prefs.ui.home.modes.find((mode) => mode.id === "class");

  test("starting and ending it moves nothing, and the field to write in is ready", async () => {
    const { page, problems, context } = await open({ build: MODES });
    await card(page, "study").getByRole("button", { name: "Start focus" }).waitFor();
    const before = await places(page);
    const names = await page.getByRole("navigation", { name: "Modes" }).getByRole("button", { name: "Work" }).boundingBox();
    await edit(page);
    assert.deepEqual(await places(page), before);
    assert.deepEqual(await page.getByRole("navigation", { name: "Modes" }).getByRole("button", { name: "Work" }).boundingBox(), names, "the names beside the edited one moved");
    assert.ok(await bar(page).evaluate((node) => node === document.activeElement));
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Edit home" }).waitFor();
    assert.deepEqual(await places(page), before);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a card is dragged to any spot and is exactly there after a reload; nothing else moved", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const before = await places(page);
    await edit(page);
    await drag(page, "study", 21, 5);
    await prefIs(() => saved(prefs).places?.study, [21, 32, 16, 14], "the card is not where it was dropped");
    await settled(page);
    const { study: old, ...others } = before, { study: now, ...rest } = await places(page);
    assert.deepEqual(rest, others);
    assert.notEqual(now, old);
    await page.keyboard.press("Escape");
    await page.reload();
    await card(page, "study").waitFor();
    assert.deepEqual(await places(page), { ...others, study: now });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the card in the hand stays under the pointer; the one it comes over makes way, and Escape puts all back", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const before = await places(page);
    await edit(page);
    await drag(page, "today", 15, 1, { drop: false });
    const [x, y] = before.today.split(" ").map(Number), column = (await rect(page.locator(".board"))).width / 48;
    const held = await rect(card(page, "today"));
    assert.ok(Math.abs(held.x - (x + 15 * column)) < 3 && Math.abs(held.y - (y + 20)) < 3, `the card is at ${held.x}, ${held.y}, not under the pointer`);
    await page.waitForTimeout(400);
    assert.equal((await places(page)).todo, before.today, "To do did not take the place that became free");
    // The wheel scrolls the page under the card, which stays in the hand.
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.querySelector(".page-body").scrollTop > 60);
    await page.waitForTimeout(100);
    const after = await rect(card(page, "today"));
    assert.ok(Math.abs(after.x - held.x) < 3 && Math.abs(after.y - held.y) < 3, `scrolling took the card to ${after.x}, ${after.y}`);
    await page.mouse.wheel(0, -400);
    await page.waitForFunction(() => document.querySelector(".page-body").scrollTop === 0);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(400);
    assert.deepEqual(await places(page), before);
    assert.equal(prefs.ui.home.modes[0].places, undefined, "a drag that was given up was saved");
    await page.getByRole("button", { name: "Done", exact: true }).waitFor();
    await drag(page, "today", 15, 1);
    await prefIs(() => [saved(prefs).places?.today, saved(prefs).places?.todo], [[16, 13, 16, 14], [0, 13, 16, 14]]);
    assert.deepEqual(saved(prefs).cards, ["todo", "today", "note", "study"], "the reading order did not follow");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a card pulled by its corner grows and shows more; the ones under it make way", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    const todo = card(page, "todo");
    await todo.getByRole("checkbox").first().waitFor();
    const rows = await todo.getByRole("listitem").count();
    await edit(page);
    const box = await rect(todo);
    await page.mouse.move(box.right - 12, box.bottom - 12);
    await page.mouse.down();
    await page.mouse.move(box.right - 12, box.bottom + 128, { steps: 8 });
    await page.mouse.up();
    await prefIs(() => saved(prefs).places?.todo, [16, 13, 16, 21]);
    await settled(page);
    assert.ok(await todo.getByRole("listitem").count() > rows, "the taller card shows no more");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the arrow keys move a card, with Shift they size it, Delete takes it off, and Ctrl + Z takes each back", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await edit(page);
    await card(page, "study").focus();
    await page.keyboard.press("ArrowDown");
    await prefIs(() => saved(prefs).places?.study, [0, 28, 16, 14]);
    await page.keyboard.press("ArrowRight");
    await prefIs(() => saved(prefs).places.study, [1, 28, 16, 14], "the card lost the focus as it moved");
    await page.keyboard.press("Shift+ArrowRight");
    await prefIs(() => saved(prefs).places.study, [1, 28, 17, 14]);
    await card(page, "today").focus();
    await page.keyboard.press("ArrowRight");
    await prefIs(() => saved(prefs).places.today, [16, 13, 16, 14], "a card is not carried past the one beside it");
    await page.keyboard.press("Delete");
    await prefIs(() => saved(prefs).cards, ["todo", "note", "study"]);
    await page.keyboard.press("Control+z");
    await prefIs(() => saved(prefs).cards, ["todo", "today", "note", "study"]);
    assert.deepEqual(saved(prefs).places.today, [16, 13, 16, 14]);
    for (let undo = 0; undo < 4; undo += 1) await page.keyboard.press("Control+z");
    await prefIs(() => saved(prefs).places, undefined, "the first change was not taken back");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("with a mouse the question goes to either side like any piece; a laptop with a touch screen shows handles only when a finger needs them", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES, touch: true });
    await card(page, "study").waitFor();
    await edit(page);
    const handles = (count) => page.waitForFunction((count) => [...document.querySelectorAll(".grip")].filter((grip) => grip.offsetParent).length === count, count);
    await page.mouse.move(700, 120);
    await page.mouse.move(720, 140);
    await handles(0);
    await drag(page, "ask", 8, 0);
    await prefIs(() => saved(prefs).places?.ask, [16, 0, 32, 13], "the question did not go to the right");
    await drag(page, "ask", -16, 0);
    await prefIs(() => saved(prefs).places.ask, [0, 0, 32, 13], "the question did not go to the left");
    // The study card beside it, where there is room now.
    await settled(page);
    await drag(page, "study", 32, -27);
    await prefIs(() => [saved(prefs).places.ask, saved(prefs).places.study], [[0, 0, 32, 13], [32, 0, 16, 14]]);
    const cdp = await context.newCDPSession(page);
    const at = await rect(card(page, "todo"));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x + 80, y: at.y + 200 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await handles(5);
    await page.waitForTimeout(1100);
    await page.mouse.move(740, 160);
    await handles(0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a picture goes on the board: pasted, dropped where it is to stand, or picked", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    const stored = () => saved(prefs).cards.filter((id) => /^image-[0-9a-f]{32}$/.test(id));
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await card(page, "study").waitFor();
    await edit(page);
    await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 2000, height: 1000 });
      canvas.getContext("2d").fillRect(0, 0, 2000, 1000);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": await new Promise((done) => canvas.toBlob(done)) })]);
    });
    await page.keyboard.press("Control+v");
    // It is there at once, before it is stored.
    await pictures(page).locator("img").waitFor({ timeout: 1500 });
    await prefIs(() => stored().length, 1);
    const box = await rect(pictures(page));
    assert.ok(Math.abs(box.width / box.height - 2) < 0.2, `a picture twice as wide as tall takes ${Math.round(box.width)} × ${Math.round(box.height)}`);

    const board = await rect(page.locator(".board"));
    await page.locator(".board").dispatchEvent("drop", { dataTransfer: await carried(page, 300, 300), clientX: board.x + (board.width * 39) / 48, clientY: board.y + 40 * 20 });
    await prefIs(() => stored().length, 2);
    const [x, y, w, h] = saved(prefs).places[stored().at(-1)];
    assert.ok(Math.abs(x + w / 2 - 39) <= 1 && Math.abs(y + h / 2 - 40) <= 1, `let go at 39, 40 its middle is at ${x + w / 2}, ${y + h / 2}`);

    const buffer = Buffer.from(await page.evaluate(() => Object.assign(document.createElement("canvas"), { width: 90, height: 60 }).toDataURL("image/png").split(",")[1]), "base64");
    await page.getByRole("group", { name: "Add to home" }).locator('input[type="file"]').setInputFiles([{ name: "one.png", mimeType: "image/png", buffer }, { name: "two.png", mimeType: "image/png", buffer }]);
    await prefIs(() => stored().length, 4);
    assert.equal(new Set(stored()).size, 4);

    // The desktop app reads a file let go on its window itself, and hands it over.
    await page.evaluate(([data, x, y]) => window.dispatchEvent(new CustomEvent("kitty:files", { detail: { x, y, files: [{ name: "three.png", data }] } })), [buffer.toString("base64"), board.x + (board.width * 8) / 48, board.y + 50 * 20]);
    await prefIs(() => stored().length, 5);
    const [hx, hy, hw, hh] = saved(prefs).places[stored().at(-1)];
    assert.ok(Math.abs(hx + hw / 2 - 8) <= 1 && Math.abs(hy + hh / 2 - 50) <= 1, `let go at 8, 50 its middle is at ${hx + hw / 2}, ${hy + hh / 2}`);
    await page.getByRole("button", { name: "Undo" }).click();
    await prefIs(() => stored().length, 4);

    // Undo takes the last one off again; what is left is read from where it is stored.
    await page.getByRole("button", { name: "Undo" }).click();
    await prefIs(() => stored().length, 3);
    await page.reload();
    await pictures(page).nth(2).locator("img").waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-card^="image-"] img')].every((image) => image.complete && image.naturalWidth > 0));
    assert.deepEqual((await pictures(page).locator("img").evaluateAll((nodes) => nodes.map((node) => node.naturalWidth))).sort((a, b) => b - a), [1600, 300, 90], "one larger than the board can use is stored smaller");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("what is dragged in stands where it is let go: a place from the sidebar, a link with its name, words", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const calendar = page.getByRole("navigation", { name: "Places" }).getByRole("link", { name: "Calendar", exact: true });
    const board = await rect(page.locator(".board"));
    const to = { x: board.x + (board.width * 24) / 48, y: board.y + 38 * 20 };
    const near = async (id, column, row) => {
      const [x, y, w, h] = saved(prefs).places[id];
      assert.ok(Math.abs(x + w / 2 - column) <= 1 && Math.abs(y + h / 2 - row) <= 1, `${id}: let go at ${column}, ${row} its middle is at ${x + w / 2}, ${y + h / 2}`);
    };
    // Outside editing a link dragged by accident changes nothing.
    await reachBar(page);
    await calendar.dragTo(page.locator(".board"), { targetPosition: { x: 500, y: 200 } });
    assert.deepEqual(await cards(page), ["today", "todo", "note", "study"]);
    await edit(page);
    await reachBar(page);
    await calendar.hover();
    await page.mouse.down();
    await page.mouse.move(to.x - 60, to.y - 60, { steps: 6 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await prefIs(() => saved(prefs).cards.includes("go-calendar"), true);
    await near("go-calendar", 24, 38);
    const drop = (types, column, row) => page.locator(".board").evaluate((board, [types, column, row]) => {
      const data = new DataTransfer(), box = board.getBoundingClientRect();
      for (const [type, value] of Object.entries(types)) data.setData(type, value);
      board.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.x + (box.width * column) / 48, clientY: box.y + row * 20 }));
    }, [types, column, row]);
    const notes = () => saved(prefs).cards.filter((id) => id.startsWith("quick-"));
    await drop({ "text/uri-list": "https://canvas.example.edu/courses/7", "text/html": '<a href="https://canvas.example.edu/courses/7">Course page</a>' }, 38, 38);
    await page.getByRole("link", { name: "Course page" }).waitFor();
    await prefIs(() => notes().length, 1);
    await near(notes()[0], 38, 38);
    await drop({ "text/plain": "Ask Mira for the photos" }, 10, 48);
    await page.getByRole("article", { name: "Quick note: Ask Mira for the photos" }).waitFor();
    await prefIs(() => notes().length, 2);
    await near(notes()[1], 10, 48);
    assert.equal(await page.evaluate(() => location.hash), "#today");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a photo as a phone takes it fits; what is not a picture says so; copied text stays text", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await edit(page);
    const drop = async (dataTransfer) => page.locator(".board").dispatchEvent("drop", { dataTransfer, clientX: 700, clientY: 700 });
    await drop(await carried(page, 4000, 3000, { name: "photo.jpg", type: "image/jpeg", noise: true }));
    await prefIs(() => saved(prefs).cards.filter((id) => /^image-[0-9a-f]{32}$/.test(id)).length, 1);
    await drop(await page.evaluateHandle(() => { const data = new DataTransfer(); data.items.add(new File(["Buy milk"], "list.txt", { type: "text/plain" })); return data; }));
    await page.getByRole("alert").getByText("list.txt is not a picture.").waitFor();
    // A copied table brings a picture of itself along.
    const table = await carried(page, 40, 40, { name: "image.png" });
    const taken = await table.evaluate((data) => {
      data.setData("text/plain", "Mon\t9:00");
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(taken, false, "a copied table was pasted as a picture of it");
    // A file copied in a file manager and pasted is handed over by the desktop app's window; it is meant for the board only while that is edited.
    const paste = async (name) => page.evaluate((file) => window.dispatchEvent(new CustomEvent("kitty:files", { detail: { pasted: true, files: [file], large: [] } })),
      { name, data: await small.evaluate((data) => new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result.split(",")[1]); reader.readAsDataURL(data.files[0]); })) });
    const small = await carried(page, 40, 40);
    await paste("copied.png");
    await pictures(page).nth(1).waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await paste("again.png");
    await page.waitForTimeout(200);
    assert.equal(await pictures(page).count(), 2);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("what is typed becomes a note on the board, which is a quick note; two presses on an empty spot start one there", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await edit(page);
    await page.keyboard.type("Ask Priya about the lab");
    await page.keyboard.press("Enter");
    const typed = page.getByRole("article", { name: "Quick note: Ask Priya about the lab" });
    await typed.waitFor();
    assert.equal(await bar(page).inputValue(), "");
    await prefIs(() => saved(prefs).cards.some((id) => /^quick-\d+$/.test(id)), true);

    const board = await rect(page.locator(".board"));
    await page.mouse.dblclick(board.x + board.width * 0.6, board.y + 33 * 20);
    await page.keyboard.type("Bring ");
    // It gets its number with its first words, and the words after them are not lost.
    await prefIs(() => saved(prefs).cards.filter((id) => id.startsWith("quick-")).length, 2);
    await page.keyboard.type("a coat");
    const placed = page.getByRole("article", { name: "Quick note: Bring a coat" });
    await placed.waitFor();
    const at = Object.entries(saved(prefs).places).filter(([id]) => id.startsWith("quick-")).map(([, place]) => place).find(([x]) => x > 24);
    assert.ok(at && Math.abs(at[0] - 28) <= 1 && Math.abs(at[1] - 32) <= 1, `it stands at ${at}`);
    await page.mouse.click(board.x + 5, board.y + 5);
    const notes = page.locator('[data-card^="quick-"]');
    await page.mouse.dblclick(board.x + board.width * 0.95, board.y + 33 * 20);
    await notes.nth(2).waitFor();
    await page.keyboard.press("Escape");
    await notes.nth(2).waitFor({ state: "detached" });
    assert.equal(await notes.count(), 2, "a note without words stayed");
    // Another one begins while the last is still being saved: each keeps its own words and place.
    await page.mouse.click(board.x + board.width * 0.6, board.y + 35 * 20);
    await page.keyboard.type("!");
    await page.mouse.dblclick(board.x + board.width * 0.95, board.y + 33 * 20);
    await page.waitForTimeout(700);
    await page.keyboard.type("Third");
    await page.getByRole("article", { name: "Quick note: Third" }).waitFor();
    await prefIs(() => saved(prefs).cards.filter((id) => id.startsWith("quick-")).length, 3);
    assert.deepEqual((await notes.locator("textarea").evaluateAll((nodes) => nodes.map((node) => node.value))).sort(), ["Ask Priya about the lab", "Bring a coat!", "Third"]);
    await page.reload();
    await page.getByRole("article", { name: "Quick note: Bring a coat!" }).waitFor();
    await page.evaluate(() => (location.hash = "quick-notes"));
    await page.getByRole("textbox", { name: "Quick note text" }).waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Quick note text" }).inputValue(), "Third");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a note on the board is dragged by any part of it, written in after a press, and is written in as it is outside editing", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await edit(page);
    await page.keyboard.type("Call home");
    await page.keyboard.press("Enter");
    const note = page.locator('[data-card^="quick-"]'), text = note.getByRole("textbox", { name: "Quick note text" });
    await text.waitFor();
    const id = await note.getAttribute("data-card"), from = await rect(note), column = (await rect(page.locator(".board"))).width / 48;
    await page.mouse.move(from.x + 60, from.y + 60);
    await page.mouse.down();
    await page.mouse.move(from.x + 60 + 4 * column, from.y + 60 + 200, { steps: 10 });
    await page.mouse.up();
    await prefIs(() => { const [x, y] = saved(prefs).places?.[id] ?? []; return [x, y]; }, [20, 37]);
    await settled(page);
    const now = await rect(note);
    await page.mouse.click(now.x + 60, now.y + 60);
    await page.keyboard.type(" on Sunday");
    await page.getByRole("article", { name: "Quick note: Call home on Sunday" }).waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await text.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" too");
    assert.equal(await text.inputValue(), "Call home on Sunday too");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a web address becomes a link: one press opens it, and while editing a press writes in it", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await edit(page);
    await page.keyboard.type("Canvas https://canvas.example.edu/");
    await page.getByRole("option", { name: "New link", selected: true }).waitFor();
    await page.keyboard.press("Enter");
    const link = page.getByRole("link", { name: "Canvas" });
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "https://canvas.example.edu/");
    await prefIs(() => Object.entries(saved(prefs).places ?? {}).filter(([id]) => id.startsWith("quick-")).map(([, [, , w, h]]) => [w, h]), [[10, 4]], "a link takes no more room than a shortcut");
    await settled(page);
    const box = await rect(link);
    await page.mouse.click(box.x + 60, box.y + 30);
    const text = page.locator('[data-card^="quick-"]').getByRole("textbox", { name: "Quick note text" });
    await text.waitFor();
    assert.equal(context.pages().length, 1, "it opened while editing");
    await page.keyboard.press("Control+Home");
    await page.keyboard.type("My ");
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "My Canvas" }).waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await context.route("https://canvas.example.edu/", (route) => route.fulfill({ body: "ok" }));
    const [opened] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "My Canvas" }).click()]);
    await opened.waitForURL("https://canvas.example.edu/");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a page of the app and anything written are found by name, put on the board, and open from there", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    const listed = await page.evaluate(async () => (await (await fetch("/api/notes", { headers: { "X-Kitty-Request": "1", "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).pages.find((one) => !/^\d/.test(one.title)));
    await edit(page);
    await page.keyboard.type("calend");
    await page.getByRole("option", { name: /^Calendar/, selected: true }).waitFor();
    await page.keyboard.press("Enter");
    await prefIs(() => saved(prefs).cards.includes("go-calendar"), true);
    await page.keyboard.type(listed.title);
    await page.getByRole("option", { name: new RegExp(listed.title.slice(0, 12)) }).last().click();
    await prefIs(() => saved(prefs).cards.includes(`page-${listed.id}`), true);
    const paper = card(page, `page-${listed.id}`);
    await paper.getByRole("button", { name: listed.title }).waitFor({ state: "attached" });
    await bar(page).fill(listed.title);
    assert.equal(await page.getByRole("option", { name: "Page" }).count(), 0, "what is on the board is offered again");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await paper.getByRole("button", { name: listed.title }).click();
    await at(page, `#notes/${listed.id}`);
    await page.evaluate(() => (location.hash = "today"));
    await card(page, "go-calendar").getByRole("link", { name: "Calendar" }).click();
    await at(page, "#calendar");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a card that is not on the board is pressed onto it, or dragged from the bar to its spot; let go over the bar it goes back", async () => {
    // A busy page runs its timers late: the press after a drag is a press all the same.
    const setup = (context) => context.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (run, wait, ...rest) => later(run, wait || 1500, ...rest); });
    const { page, problems, context, prefs } = await open({ build: MODES, setup });
    await card(page, "study").waitFor();
    await edit(page);
    const spare = page.getByRole("group", { name: "Add to home" });
    await spare.getByRole("button", { name: "Goals", exact: true }).click();
    await prefIs(() => saved(prefs).cards, ["today", "todo", "note", "study", "goals"]);
    await spare.getByRole("button", { name: "Goals", exact: true }).waitFor({ state: "detached" });
    const chip = await rect(spare.getByRole("button", { name: "New jobs" }));
    const lift = async () => { await page.mouse.move(chip.x + 20, chip.y + 12); await page.mouse.down(); await page.mouse.move(chip.x + 20, chip.y - 60, { steps: 4 }); };
    await lift();
    await card(page, "jobs").waitFor();
    await page.mouse.move(chip.x + 60, chip.y + 12, { steps: 4 });
    await page.mouse.up();
    await card(page, "jobs").waitFor({ state: "detached" });
    assert.ok(!saved(prefs).cards.includes("jobs"));
    await lift();
    const board = await rect(page.locator(".board"));
    await page.mouse.move(board.x + (40 / 48) * board.width, board.y + 29 * 20, { steps: 8 });
    await page.mouse.up();
    await prefIs(() => saved(prefs).places?.jobs, [32, 28, 16, 14]);
    await spare.getByRole("button", { name: "New jobs" }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Take Goals off home" }).click({ force: true });
    await prefIs(() => saved(prefs).cards.includes("goals"), false);
    await page.getByRole("button", { name: "Undo" }).click();
    await prefIs(() => saved(prefs).cards.includes("goals"), true);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("modes", () => {
  const strip = (page) => page.getByRole("dialog", { name: "Modes" });
  const names = (prefs) => prefs.ui.home.modes.map((mode) => mode.name);
  const centred = (page) => strip(page).locator('[aria-current="true"]').getAttribute("aria-label");

  test("pressing one changes the board; Ctrl + Shift + M shows them all from any page, steps on, and Enter picks", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await card(page, "goals").waitFor();
    assert.deepEqual(await cards(page), ["goals", "jobs"]);
    await prefIs(() => prefs.ui.home.mode, "work", "the mode was not saved");
    // The one you are in is Home's name: as on every page, a press on it brings the sidebar.
    await page.mouse.move(700, 500);
    assert.equal(await page.locator(".side.out").count(), 0);
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.locator(".side.out").waitFor();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    await page.evaluate(() => (location.hash = "goals"));
    await at(page, "#goals");
    await page.keyboard.press("Control+Shift+M");
    await strip(page).waitFor();
    assert.equal(await centred(page), "Class");
    await page.keyboard.press("Enter");
    await at(page, "#today");
    await card(page, "study").waitFor();
    await page.keyboard.press("Control+Shift+M");
    assert.equal(await centred(page), "Work");
    await page.keyboard.press("Control+Shift+M");
    assert.match(await centred(page), /^Add /, "the ready-made ones do not follow yours");
    await page.keyboard.press("Escape");
    await strip(page).waitFor({ state: "detached" });
    assert.equal(prefs.ui.home.mode, "class");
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
    assert.equal(await strip(page).count(), 0);
    assert.equal(prefs.ui.home.mode, "class");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("+ offers ready-made modes: one press adds it and shows its board", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "More modes" }).click();
    assert.equal(await centred(page), "Add Exams");
    await page.keyboard.press("Enter");
    await prefIs(() => names(prefs), ["Class", "Work", "Exams"]);
    await page.getByRole("navigation", { name: "Modes" }).locator('[aria-current="true"]', { hasText: "Exams" }).waitFor();
    assert.ok((await cards(page)).includes("flashcards"));
    await page.getByRole("button", { name: "More modes" }).click();
    assert.equal(await strip(page).getByRole("button", { name: "Add Exams", exact: true }).count(), 0, "it is offered twice");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("an empty one is named at once, then filled; a name is changed where it stands, and kept when editing ends", async () => {
    const { page, problems, context, prefs } = await open({ build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "More modes" }).click();
    await page.keyboard.press("ArrowLeft");
    for (let step = 0; step < 9 && (await centred(page)) !== "New mode"; step += 1) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "This mode's name" }).waitFor();
    await page.keyboard.type("Thesis");
    await page.keyboard.press("Enter");
    await prefIs(() => names(prefs), ["Class", "Work", "Thesis"]);
    await page.keyboard.type("Chapter two by Friday");
    await page.keyboard.press("Enter");
    await page.getByRole("article", { name: "Quick note: Chapter two by Friday" }).waitFor();
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("textbox", { name: "This mode's name" }).fill("Job");
    await page.keyboard.press("Enter");
    await prefIs(() => names(prefs), ["Class", "Job", "Thesis"]);
    await page.getByRole("textbox", { name: "This mode's name" }).fill("Jobs");
    await page.keyboard.press("Control+Shift+Space");
    await page.getByRole("button", { name: "Edit home" }).waitFor();
    await prefIs(() => names(prefs), ["Class", "Jobs", "Thesis"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("one is removed in the strip and can be put back as it was; the last one stays", async () => {
    const where = { ask: [0, 0, 48, 13], goals: [30, 20, 18, 10], jobs: [0, 13, 16, 14] };
    const build = structuredClone(MODES);
    build.ui.home.modes[1].places = where;
    const { page, problems, context, prefs } = await open({ build });
    await card(page, "study").waitFor();
    await page.keyboard.press("Control+Shift+M");
    await strip(page).getByRole("button", { name: "Remove Work" }).click();
    await prefIs(() => names(prefs), ["Class"]);
    assert.equal(await strip(page).getByRole("button", { name: /^Remove / }).count(), 0, "the last mode can be removed");
    assert.equal(await centred(page), "Add Work");
    await page.keyboard.press("Enter");
    await prefIs(() => names(prefs), ["Class", "Work"]);
    assert.deepEqual(prefs.ui.home.modes[1].places, where);
    await card(page, "goals").waitFor();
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

describe("in a narrow window", () => {
  test("the cards follow each other without a gap, where they stand in a wide one is kept", async () => {
    const build = structuredClone(MODES);
    build.ui.home.modes[0].places = { ask: [0, 0, 48, 13], today: [10, 40, 16, 14], todo: [0, 60, 30, 20], note: [32, 13, 16, 9], study: [0, 13, 16, 14] };
    const { page, problems, context, prefs } = await open({ viewport: { width: 700, height: 900 }, build });
    await card(page, "study").waitFor();
    const boxes = await page.locator("[data-card]").evaluateAll((nodes) => nodes.map((node) => { const { top, bottom } = node.getBoundingClientRect(); return { top, bottom }; }));
    for (const box of boxes.slice(1)) assert.ok(boxes.some((other) => Math.abs(box.top - other.bottom) < 12), JSON.stringify(boxes));
    await edit(page);
    await card(page, "today").focus();
    await page.keyboard.press("ArrowRight");
    await prefIs(() => prefs.ui.home.modes[0].cards, ["todo", "today", "note", "study"]);
    assert.deepEqual(prefs.ui.home.modes[0].places, build.ui.home.modes[0].places);
    // Something new comes last here, and takes a free place there; the order chosen here stays.
    await page.getByRole("group", { name: "Add to home" }).getByRole("button", { name: "Goals", exact: true }).click();
    await prefIs(() => prefs.ui.home.modes[0].cards, ["todo", "today", "note", "study", "goals"]);
    const { goals, ...others } = prefs.ui.home.modes[0].places;
    assert.deepEqual(others, build.ui.home.modes[0].places);
    assert.deepEqual(goals, [16, 13, 16, 14]);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("on a phone", () => {
  test("the cards stack, the field is whole, and nothing scrolls sideways", async () => {
    const { page, problems, context } = await open({ viewport: PHONE, touch: true, build: MODES });
    await card(page, "study").waitFor();
    const lefts = await page.locator('[data-card]:not([data-card="ask"])').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().left)));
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
    // Held at the screen's foot it takes the page along to the end of the cards, and no further.
    await page.waitForFunction(() => document.querySelector('[data-card="study"]').getBoundingClientRect().bottom < innerHeight - 60, null, { timeout: 15_000 });
    const end = () => page.evaluate(() => document.querySelector(".page-body").scrollTop);
    await page.waitForTimeout(600);
    const stopped = await end();
    await page.waitForTimeout(300);
    assert.equal(await end(), stopped, "the page never stops");
    await touch("touchEnd");
    await prefIs(() => prefs.ui.home.modes[0].cards.at(-1), "today", "the card did not reach the end");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the field to write in opens no keyboard by itself, and a note written there joins the others", async () => {
    const { page, problems, context, prefs } = await open({ viewport: PHONE, touch: true, build: MODES });
    await card(page, "study").waitFor();
    await page.getByRole("button", { name: "Edit home" }).tap();
    await bar(page).waitFor();
    await bar(page).tap();
    await page.keyboard.type("Buy stamps");
    await page.keyboard.press("Enter");
    await page.getByRole("article", { name: "Quick note: Buy stamps" }).waitFor();
    await prefIs(() => prefs.ui.home.modes[0].cards.length, 5);
    assert.ok(await page.evaluate(() => document.querySelector(".page-body").scrollWidth <= document.querySelector(".page-body").clientWidth), "the page scrolls sideways");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
