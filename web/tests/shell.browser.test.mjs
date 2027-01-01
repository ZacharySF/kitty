// The window every page stands in: the sidebar, the page header, the next step, Rika over any page, tabs and keys.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, goTo, openSearch, PHONE, reachBar, rect, searchField, searchGone, startApp } from "./app.mjs";
import { patchReply } from "./buildRoutes.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (hash, options = {}) => app.open(hash, { viewport: DESKTOP, ...options });
const places = (page) => page.getByRole("navigation", { name: "Places" });
const place = (page, name) => places(page).getByRole("link", { name, exact: true });
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);
// The page that leaves is drawn for a moment beside the one that is there (pageChange.ts).
const title = (page) => page.locator("#main-content .page-head h1");
/** Puts focus on the page itself, so keys are the app's. */
const onPage = (page) => page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById("main-content").focus(); });
const current = (page) => places(page).locator('[aria-current="page"]').allInnerTexts().then((texts) => texts.map((text) => text.trim()));
/** The next step's words, which open its list. */
const nextStep = (page) => page.getByRole("button", { name: "What's next" });
/** The open tabs' names in order and which is active, read from Ctrl + O. */
async function tabState(page) {
  await page.keyboard.press("Control+o");
  const cards = page.getByRole("dialog", { name: "Open tabs" }).locator("[data-tab-card]");
  await cards.first().waitFor();
  const seen = await cards.evaluateAll((nodes) => ({ names: nodes.map((node) => node.querySelector(".name").textContent), active: nodes.findIndex((node) => node.getAttribute("aria-current") === "page") }));
  await page.keyboard.press("Escape");
  await cards.first().waitFor({ state: "detached" });
  return seen;
}
const tab = (page) => page.locator('[data-page-tabs] [aria-current="page"]');

test("the first press after something was dragged is a press too, where the engine leaves out that the pointer went down", async () => {
  const { page, problems, context } = await open("calendar");
  await place(page, "Calendar").waitFor();
  const presses = () => page.evaluate(() => window.__presses);
  await page.evaluate(() => {
    window.__presses = [];
    window.addEventListener("pointerdown", (event) => window.__presses.push([event.clientX, event.clientY, event.button, event.pointerType]));
    const main = document.getElementById("main-content");
    main.dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
    // WebKitGTK: only the mouse is told of this press.
    main.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: 40, clientY: 50, buttons: 1 }));
  });
  assert.deepEqual(await presses(), [[40, 50, 0, "mouse"]]);
  // Any other press is reported once.
  await page.mouse.click(700, 60);
  assert.equal((await presses()).length, 2);
  await page.evaluate(() => document.getElementById("main-content").dispatchEvent(new DragEvent("dragstart", { bubbles: true })));
  await page.mouse.click(700, 60);
  assert.equal((await presses()).length, 3);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a file let go where nothing takes it does not open in place of the app", async () => {
  const { page, problems, context } = await open("calendar");
  await place(page, "Calendar").waitFor();
  // Chrome names a file as one; the desktop app's engine gives its address.
  const over = (named) => page.evaluate((named) => {
    const data = new DataTransfer();
    if (named) data.items.add(new File(["x"], "cat.png", { type: "image/png" }));
    else data.setData("text/uri-list", "file:///home/me/cat.png");
    // A drag made by a script keeps no effect that is set on it.
    Object.defineProperty(data, "dropEffect", { value: "", writable: true });
    const event = new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true });
    document.getElementById("main-content").dispatchEvent(event);
    return [event.defaultPrevented, data.dropEffect];
  }, named);
  for (const named of [true, false]) assert.deepEqual(await over(named), [true, "none"]);
  assert.deepEqual(problems, []);
  await context.close();
});

const line = (page) => page.getByRole("button", { name: "Sidebar", exact: true });
/** On screen, over the page or beside it. */
const shown = (page) => page.evaluate(() => { const side = document.querySelector(".side"); return side.getBoundingClientRect().left >= 0 && getComputedStyle(side).opacity === "1"; });
const gone = (page) => page.waitForFunction(() => { const side = document.querySelector(".side"); return side.getBoundingClientRect().right <= 0 && getComputedStyle(side).opacity === "0"; });
const out = (page) => page.waitForFunction(() => document.querySelector(".side.out")?.getBoundingClientRect().left === 8);
const beside = (page) => page.waitForFunction(() => document.querySelector(".side.beside")?.getBoundingClientRect().left === 8 && document.querySelector("main").getBoundingClientRect().left === 252);
/** The pointer comes to rest at `x`, by way of the page. It slows down first, as a hand does: one that stops dead has left. */
const pointAt = async (page, x, y = 300) => { await page.mouse.move(600, y); await page.mouse.move(x + 4, y, { steps: 4 }); await page.mouse.move(x, y); };
/** Long enough for a bar that wrongly comes to be there. */
const moment = (page) => page.waitForTimeout(250);
const PINNED = { "rika.bar": "beside" };

describe("the bar, away", () => {
  test("nothing is there but the page and one short line at the left edge, whatever was saved before", async () => {
    const { page, problems, context } = await open("today", { storage: { "rika.sidebar": "open" } });
    await place(page, "Home").waitFor();
    assert.equal(await shown(page), false);
    const main = await rect(page.locator("#main-content"));
    assert.deepEqual([main.left, main.right], [0, DESKTOP.width], "Home goes to the edges of the window");
    const drawn = await line(page).evaluate((node) => {
      const box = node.getBoundingClientRect(), mark = getComputedStyle(node, "::before");
      return { left: box.left + parseFloat(mark.left), width: mark.width, height: mark.height, middle: box.top + parseFloat(mark.top) + parseFloat(mark.height) / 2, wide: box.width, tall: box.height };
    });
    assert.deepEqual({ ...drawn, middle: Math.round(drawn.middle) }, { left: 3, width: "2px", height: "26px", middle: DESKTOP.height / 2, wide: 20, tall: 120 });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the pointer at the left edge brings it over the page, which does not move; it goes a moment after the pointer left it", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    const main = await rect(page.locator("#main-content"));
    await pointAt(page, 30);
    await moment(page);
    assert.equal(await shown(page), false, "30 px in is not the edge");
    await page.mouse.move(20, 300);
    await out(page);
    assert.deepEqual(await rect(page.locator("#main-content")), main, "the page moved");
    assert.equal((await rect(page.locator(".side"))).width, 236);
    assert.equal(await line(page).isVisible(), false, "the line stands over the bar");
    await page.mouse.move(200, 500);
    await page.waitForTimeout(500);
    assert.equal(await shown(page), true, "it went from under the pointer");
    await page.mouse.move(260, 500);
    await page.waitForTimeout(150);
    assert.equal(await shown(page), true, "it went at once");
    await gone(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("where a page's own list stands at the edge, the edge is narrower", async () => {
    const { page, problems, context } = await open("notes");
    await page.locator('.place button.row[aria-current="page"]').waitFor();
    await pointAt(page, 18);
    await moment(page);
    assert.equal(await shown(page), false);
    assert.equal((await rect(line(page))).width, 14, "the line's room covers the rows");
    await page.keyboard.press("]");
    await page.waitForFunction(() => document.querySelector(".line").getBoundingClientRect().right <= document.querySelector("main").getBoundingClientRect().left);
    await page.keyboard.press("]");
    await page.mouse.move(12, 300);
    await out(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("leaving the window on the left brings it, leaving it anywhere else does not, and another window sends it off", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    const leave = (at) => page.evaluate((at) => document.documentElement.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse", ...at })), at);
    await page.mouse.move(600, 300);
    await leave({ clientX: 700, clientY: -1 });
    await moment(page);
    assert.equal(await shown(page), false);
    await leave({ clientX: -3, clientY: 300 });
    await out(page);
    await page.waitForTimeout(500);
    assert.equal(await shown(page), true, "it went while the pointer is beside the window");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await gone(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a flick to the left whose next step is out of the window brings it; the same way at a walk does not", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    await page.mouse.move(600, 300);
    for (const x of [100, 80, 60, 40]) await page.mouse.move(x, 300);
    await moment(page);
    assert.equal(await shown(page), false);
    await page.mouse.move(600, 300);
    for (const x of [215, 135, 65]) await page.mouse.move(x, 300);
    await page.mouse.move(60, 300);
    await moment(page);
    assert.equal(await shown(page), false, "it came for a pointer that stopped on the page");
    await page.mouse.move(600, 300);
    for (const x of [205, 125, 45]) await page.mouse.move(x, 300);
    // The desktop app's engine tells the last place once more as the pointer leaves.
    await page.evaluate(() => document.elementFromPoint(45, 300).dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: 45, clientY: 300 })));
    await out(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a press on the line brings it, and a press beside it sends it off at once", async () => {
    const { page, problems, context } = await open("today", { touch: true });
    await place(page, "Home").waitFor();
    await page.touchscreen.tap(12, DESKTOP.height / 2 + 40);
    await out(page);
    await page.waitForTimeout(500);
    assert.equal(await shown(page), true, "it went although nothing left it");
    await page.touchscreen.tap(700, 60);
    await page.waitForFunction(() => !document.querySelector(".side.out"), null, { timeout: 200 });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Tab key reaches it; it stays for the keyboard, and Escape gives the keyboard back", async () => {
    const { page, problems, context } = await open("goals");
    const opener = page.locator("#main-content .page-head").getByRole("button", { name: "Ask Rika" });
    await opener.focus();
    // Back past the page's start: the bar's last place, with nothing pointing at it.
    await page.evaluate(() => document.getElementById("main-content").focus());
    await page.keyboard.press("Shift+Tab");
    await out(page);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.place), "settings");
    await page.waitForTimeout(500);
    assert.equal(await shown(page), true, "it went from under the keyboard");
    await page.keyboard.press("Escape");
    await gone(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "main-content");
    await opener.focus();
    await openSearch(page);
    assert.equal(await shown(page), false, "the bar came with the search");
    await page.keyboard.press("Escape");
    await searchGone(page);
    assert.ok(await opener.evaluate((node) => node === document.activeElement), "focus did not return");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Escape in the search gives the keyboard to the page when nothing had it before", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    await page.evaluate(() => document.activeElement?.blur());
    await openSearch(page);
    await page.keyboard.press("Escape");
    await searchGone(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "main-content", "what is typed next is lost");
    const heard = page.evaluate(() => new Promise((done) => document.getElementById("main-content").addEventListener("keydown", (event) => done(event.key), { once: true })));
    await page.keyboard.press("n");
    assert.equal(await heard, "n", "the page does not hear what is typed");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("it never comes by accident: with a button held, with the pen near, or in full screen", async () => {
    const { page, problems, context } = await open("goals");
    await page.locator("#main-content .page-head").waitFor();
    await page.mouse.move(600, 300);
    await page.mouse.down();
    await page.mouse.move(5, 300, { steps: 5 });
    await moment(page);
    await page.mouse.up();
    await page.mouse.move(6, 302);
    await moment(page);
    assert.equal(await shown(page), false, "a drag to the edge brought it");
    // A pen as a browser tells of it, and as the desktop app's engine does: a mouse, with the app's own word that it is the pen.
    await page.mouse.move(600, 300);
    await page.evaluate(() => {
      const move = (more) => document.elementFromPoint(10, 300).dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 10, clientY: 300, ...more }));
      move({ pointerType: "pen" });
      window.dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: [[performance.now(), 10, 300, 0, 0, 0, 0]] } }));
      move({ pointerType: "mouse" });
    });
    await moment(page);
    assert.equal(await shown(page), false, "the pen brought it");
    await page.waitForTimeout(500);
    await onPage(page);
    await page.keyboard.press("Control+f");
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen"));
    await pointAt(page, 2);
    await moment(page);
    assert.equal(await page.locator(".side.out").count(), 0, "it came in full screen");
    assert.equal(await line(page).isVisible(), false);
    // The search comes there too, by itself.
    await openSearch(page);
    assert.equal(await shown(page), false);
    await page.keyboard.press("Escape");
    await searchGone(page);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-panel-fullscreen")), true, "Escape left full screen with it");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a press on a page's name brings it, on every page: it waits there for the pointer, and a key leads into it", async () => {
    const { page, problems, context } = await open("calendar");
    const name = page.locator("#main-content .view:not([hidden]) h1 button").last();
    const views = await page.evaluate(async () => { const { BARE, navigation } = await import("/src/lib/workspace.ts"); return navigation.map((item) => item.id).filter((id) => !BARE.includes(id)); });
    // Home and Study have no head: what their name is, their own tests press.
    for (const view of ["calendar", ...views]) {
      await page.evaluate((view) => (location.hash = view), view);
      await at(page, `#${view}`);
      await page.locator(".view:not([hidden]) .page-body > :not(.kitty-loader)").first().waitFor();
      await page.mouse.move(700, 500);
      await name.click();
      await out(page);
      await page.keyboard.press("Escape");
      await gone(page);
    }
    // At the end of a long path the name stands beside the bar: that waits until the pointer was there.
    await page.evaluate(() => (location.hash = "goals"));
    await title(page).filter({ hasText: "Goals" }).waitFor();
    const press = () => name.dispatchEvent("click", { detail: 1 });
    await page.mouse.move(700, 500);
    await press();
    await out(page);
    await page.mouse.move(720, 500);
    await page.waitForTimeout(600);
    assert.equal(await shown(page), true, "it went before the pointer had come to it");
    await page.mouse.move(120, 300);
    await page.mouse.move(700, 500);
    await gone(page);
    // The same press again sends it off.
    await press();
    await out(page);
    await press();
    await gone(page);
    // By key the place he is at has the keyboard, and Escape gives it back to the name.
    await name.focus();
    await page.keyboard.press("Enter");
    await out(page);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.place), "goals");
    await page.keyboard.press("Escape");
    await gone(page);
    assert.ok(await name.evaluate((node) => node === document.activeElement), "the name lost the keyboard");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Settings stands at its foot, in sight however short the window is, and is marked while it is open", async () => {
    const { page, problems, context } = await open("today", { viewport: { width: 1280, height: 420 } });
    await place(page, "Home").waitFor();
    await reachBar(page);
    await out(page);
    const side = page.locator(".side"), row = side.getByRole("link", { name: "Settings", exact: true });
    const [bar, at_, home] = [await rect(side), await rect(row), await rect(place(page, "Home"))];
    assert.deepEqual([at_.left, at_.height, bar.bottom - at_.bottom], [home.left, home.height, 8], "it is not a row like the others, at the foot");
    assert.equal(await row.locator("svg").count(), 1);
    assert.equal(await row.getAttribute("aria-current"), null);
    await row.click();
    await at(page, "#settings");
    await gone(page);
    assert.equal(await row.getAttribute("aria-current"), "page");
    assert.deepEqual(await current(page), []);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("sent off with the pointer at the edge, it waits until the pointer has been away", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    await pointAt(page, 10);
    await out(page);
    await page.keyboard.press("Escape");
    await gone(page);
    await page.mouse.move(12, 320);
    await moment(page);
    assert.equal(await shown(page), false);
    await pointAt(page, 12);
    await out(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("it stays while something is dragged from it", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    await reachBar(page);
    await out(page);
    const drag = (type) => page.evaluate((type) => document.querySelector('[data-place="goals"]').dispatchEvent(new DragEvent(type, { bubbles: true })), type);
    await drag("dragstart");
    await page.mouse.move(700, 400);
    await page.waitForTimeout(500);
    assert.equal(await shown(page), true, "it went with what is being dragged");
    await drag("dragend");
    await gone(page);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the bar, beside the page", () => {
  test("[ stands it beside the page and takes it away again, and the choice stays after a reload", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    await onPage(page);
    await page.keyboard.press("[");
    await beside(page);
    assert.equal(await line(page).count(), 0);
    await page.mouse.move(700, 400);
    await page.waitForTimeout(500);
    await beside(page);
    await page.reload();
    await beside(page);
    await onPage(page);
    await page.keyboard.press("[");
    await gone(page);
    // The page glides to its place: the calendar goes to the window's edges, the others keep their gap.
    await page.waitForFunction(() => document.querySelector("main").getBoundingClientRect().left === 0);
    await page.reload();
    await place(page, "Calendar").waitFor();
    assert.equal(await shown(page), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("it steps back for every page with a list of its own and returns on the others; the edge works there too", async () => {
    const { page, problems, context } = await open("today", { storage: PINNED });
    await beside(page);
    const steps = [["notes", false], ["calendar", true], ["goals", false], ["aspire", true], ["jobs", false], ["queue", true], ["workshop", false], ["rika", true], ["settings", false], ["today", true]];
    for (const [view, stands] of steps) {
      await page.evaluate((view) => (location.hash = view), view);
      await (stands ? beside : gone)(page).catch(() => assert.fail(`${view}: ${stands ? "the bar did not return" : "two bars stand there"}`));
      if (!stands) assert.equal((await rect(page.locator("#main-content"))).left, 8, `${view} left the bar's room empty`);
    }
    await page.evaluate(() => (location.hash = "notes"));
    await gone(page);
    await pointAt(page, 10);
    await out(page);
    assert.equal((await rect(page.locator("#main-content"))).left, 8);
    await page.keyboard.press("Escape");
    await gone(page);
    // [ there stands it beside the list, until the page is left.
    await onPage(page);
    await page.keyboard.press("[");
    await beside(page);
    await page.evaluate(() => (location.hash = "goals"));
    await gone(page);
    await page.evaluate(() => (location.hash = "today"));
    await beside(page);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("what is in it", () => {
  test("the search, the next step, the places in four groups apart by space, and Settings; each once", async () => {
    const { page, problems, context } = await open("calendar", { storage: PINNED });
    await place(page, "Calendar").waitFor();
    assert.deepEqual((await places(page).getByRole("link").allInnerTexts()).map((text) => text.trim()),
      ["Home", "Calendar", "Goals", "Study", "Notes", "Flashcards", "Math", "Jobs", "Resumes", "Chat", "Brain", "Terminal"]);
    assert.deepEqual(await places(page).getByRole("group").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))), ["Study", "Career", "Rika"]);
    await page.locator(".next").waitFor();
    const seen = await page.evaluate(() => {
      const box = (node) => node.getBoundingClientRect();
      const groups = [...document.querySelectorAll(".places .group")].map(box);
      return { parts: [...document.querySelector(".side").children].map((node) => [...node.classList].find((name) => !name.startsWith("svelte-"))),
        tops: [".find", ".next", '[data-place="home"]', '[data-place="calendar"]'].map((part) => box(document.querySelector(part)).top),
        apart: groups.slice(1).map((group, index) => group.top - groups[index].bottom), links: document.querySelectorAll('.side a[href="#today"]').length };
    });
    assert.deepEqual(seen, { parts: ["find", "next", "places", "place"], tops: [18, 52, 100, 135], apart: [18, 18, 18], links: 1 });
    assert.deepEqual(await current(page), ["Calendar"]);
    await place(page, "Flashcards").click();
    await at(page, "#flashcards");
    assert.deepEqual(await current(page), ["Flashcards"]);
    // A page a place opens itself keeps that place marked.
    await page.evaluate(() => (location.hash = "schema"));
    await at(page, "#schema");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Places"] [aria-current="page"]')?.textContent.trim() === "Notes");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("choosing a place sends it off at once", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    await goTo(page, "Goals");
    await page.waitForFunction(() => !document.querySelector(".side.out"), null, { timeout: 200 });
    await at(page, "#goals");
    await gone(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + ← / → step through its places in order and wrap; Ctrl with a press opens a place in a new tab", async () => {
    const { page, problems, context } = await open("today");
    await place(page, "Home").waitFor();
    await onPage(page);
    await page.keyboard.press("Control+ArrowRight");
    await at(page, "#calendar");
    await page.keyboard.press("Control+ArrowLeft");
    await at(page, "#today");
    await onPage(page);
    await page.keyboard.press("Control+ArrowLeft");
    await at(page, "#herdr");
    await goTo(page, "Goals", { modifiers: ["Control"] });
    await at(page, "#goals");
    assert.deepEqual((await tabState(page)).names, ["herdr", "Goals"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a place whose module is off is not listed, and its old link opens Home without a word", async () => {
    const { page, problems, context } = await open("brain", { modules: ["workspace"] });
    await place(page, "Home").waitFor();
    const listed = (await places(page).getByRole("link").allInnerTexts()).map((text) => text.trim());
    assert.ok(!listed.includes("Brain") && !listed.includes("Jobs"), `${listed}`);
    await at(page, "#today");
    assert.equal(await page.locator(".demo-notice").count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("with Flashcards and Math off nothing on the page offers either: sidebar, old links, search, next step, keys and Home", async () => {
    const modules = ["applyai", "resume", "workspace", "learnharness", "terminal", "voice", "brain"];
    const asked = [];
    const setup = (context) => context.on("request", (request) => { if (/\/api\/(flashcards|math)/.test(request.url())) asked.push(request.url()); });
    const { page, problems, context } = await open("flashcards", { modules, setup });
    await at(page, "#today");
    await place(page, "Home").waitFor();
    const words = /flash|\bcards?\b|\bdecks?\b|\bmath|\blesson|\bsprint/i;
    assert.deepEqual((await places(page).getByRole("group", { name: "Study" }).getByRole("link").allInnerTexts()).map((text) => text.trim()), ["Study", "Notes"]);
    await page.evaluate(() => (location.hash = "math"));
    await at(page, "#today");
    assert.equal(await page.locator(".demo-notice").count(), 0);
    // What comes next: the demo has cards due and a lesson waiting.
    await reachBar(page);
    await nextStep(page).click();
    await page.locator(".next-list").waitFor();
    // One of the demo's events is about a slide deck.
    assert.doesNotMatch((await page.locator(".next-list").innerText()).replace("Frontend interview deck review", ""), words);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    // Search: the server leaves their records out (tests/test_flashcards_module.py), the page its own rows.
    await page.route("**/api/search?*", (route) => patchReply(route, (body) => ({ ...body, hits: [] })));
    const field = await openSearch(page);
    for (const word of ["flash", "card", "math", "lesson", "sprint", "review", "drill"]) {
      await field.fill(word);
      await page.waitForTimeout(250);
      assert.deepEqual((await page.getByRole("option").allInnerTexts()).filter((text) => words.test(text) && !text.startsWith("Ask Rika")), [], word);
    }
    await page.keyboard.press("Escape");
    await onPage(page);
    await page.keyboard.press("?");
    const help = page.getByRole("dialog", { name: "Shortcuts" });
    await help.waitFor();
    assert.doesNotMatch((await help.innerText()).replaceAll("card in focus", ""), words);
    await page.keyboard.press("Escape");
    // Ctrl + Space on Home is search, as anywhere.
    await onPage(page);
    await page.keyboard.press("Control+Space");
    await searchField(page);
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("page header", () => {
  test("every page has its name once, in the same place, and only what is inside the pane scrolls", async () => {
    const { page, problems, context } = await open("calendar", { viewport: { width: 1280, height: 720 } });
    // The calendar has no header: its name is the month it shows.
    const month = page.getByRole("heading", { level: 1 });
    await month.waitFor();
    assert.deepEqual([await month.count(), await title(page).count()], [1, 0]);
    // Nor do Home and Study (Cram's own pages), which fill the window too.
    const views = await page.evaluate(async () => { const { BARE, navigation } = await import("/src/lib/workspace.ts"); return navigation.map((item) => item.id).filter((id) => !BARE.includes(id)); });
    let seat = null;
    for (const view of views) {
      await page.evaluate((view) => (location.hash = view), view);
      await at(page, `#${view}`);
      // The page's own code has arrived when the first loader is gone.
      await page.locator(".page-body > :not(.kitty-loader)").first().waitFor();
      const box = await rect(page.locator("#main-content .page-head .where"));
      const head = await rect(page.locator("#main-content .page-head"));
      seat ??= { left: box.left, top: head.top, height: head.height };
      assert.deepEqual({ left: box.left, top: head.top, height: head.height }, seat, `${view}'s header moved`);
      const facts = await page.evaluate(() => ({
        h1: [...document.querySelectorAll("#main-content h1")].filter((node) => node.getClientRects().length).map((node) => node.textContent),
        down: document.documentElement.scrollHeight - innerHeight, across: document.documentElement.scrollWidth - innerWidth,
        main: document.querySelector("main").getBoundingClientRect().bottom - innerHeight,
      }));
      assert.equal(facts.h1.length, 1, `${view} has ${facts.h1.length} titles: ${facts.h1}`);
      assert.ok(facts.down <= 0 && facts.across <= 0 && facts.main <= 0, `${view} scrolls the window: ${JSON.stringify(facts)}`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a place's pages are tabs there; ← / → step them and wrap, but never while typing", async () => {
    const { page, problems, context } = await open("goals");
    await tab(page).waitFor();
    assert.equal(await tab(page).innerText(), "List");
    await onPage(page);
    await page.keyboard.press("ArrowRight");
    await at(page, "#aspire");
    assert.equal(await title(page).innerText(), "Goals");
    await page.waitForFunction(() => document.querySelector('[data-page-tabs] [aria-current="page"]')?.textContent === "Aspire");
    await onPage(page);
    await page.keyboard.press("ArrowRight");
    await at(page, "#goals");
    await page.evaluate(() => {
      const field = Object.assign(document.createElement("input"), { value: "abc" });
      document.querySelector(".page-head").append(field);
      field.focus();
    });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => location.hash), "#goals", "an arrow in a field left the page");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the quieter pages of a place are in its ⋯ menu, and lead back to it", async () => {
    const { page, problems, context } = await open("jobs");
    await page.locator("[data-job-id]").first().waitFor();
    await page.locator("#main-content .page-head").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Job sources" }).click();
    await at(page, "#sources");
    assert.equal(await title(page).innerText(), "Job sources");
    assert.deepEqual(await current(page), ["Jobs"]);
    await page.locator("#main-content .page-head").getByRole("button", { name: "Jobs", exact: true }).click();
    await at(page, "#jobs");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a link to one part of a page opens that part and stays in the address", async () => {
    const { page, problems, context } = await open("settings/modules");
    const part = page.locator("main nav").locator('[aria-current="page"]');
    await part.filter({ hasText: "Modules" }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#settings/modules");
    await goTo(page, "Goals");
    await at(page, "#goals");
    for (const [hash, name] of [["settings/keys", "Keys"], ["settings/backup", "Backup"]]) {
      await page.evaluate((hash) => (location.hash = hash), hash);
      await part.filter({ hasText: name }).waitFor();
      assert.equal(await page.evaluate(() => location.hash), `#${hash}`);
      await goTo(page, "Goals");
      await at(page, "#goals");
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("links from before the pages were merged still land", async () => {
    const { page, problems, context } = await open("career");
    await place(page, "Jobs").waitFor();
    for (const [old, now] of [["career", "Jobs"], ["inbox", "Jobs"], ["mail", "Jobs"], ["ai", "Settings"], ["opportunities", "Home"]]) {
      await page.evaluate((old) => (location.hash = old), old);
      await page.waitForFunction((now) => document.querySelector("#main-content h1")?.textContent === now, now);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("next step", () => {
  /** Today where the page is, which may be tomorrow in UTC. */
  const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
  const task = (id, title, due) => ({ id, revision: 1, title, due, status: "todo", notes: "", subject_id: null });
  const calendar = (tasks) => (context) => context.route(/\/api\/calendar(\?|$)/, (route) => patchReply(route, (body) => ({ ...body, events: [], tasks })));

  test("the bar names the one next thing; its button opens that thing's page, its words the list that ticks things off", async () => {
    const tasks = [task("t1", "Return the library books", today()), task("t2", "Email the lab report", today())];
    const { page, problems, context } = await open("goals", { setup: calendar(tasks) });
    const next = page.locator(".next");
    await next.getByText("Return the library books").waitFor();
    await page.route("**/api/calendar/tasks", (route) => {
      const { id, status } = route.request().postDataJSON();
      assert.equal(status, "done");
      tasks.splice(tasks.findIndex((item) => item.id === id), 1);
      return route.fulfill({ json: { ok: true } });
    });
    await reachBar(page);
    await nextStep(page).click();
    const list = page.locator(".next-list");
    await list.getByText("Email the lab report").waitFor();
    // While its list is open the bar stays, wherever the pointer goes.
    await page.mouse.move(900, 500);
    await page.waitForTimeout(500);
    assert.equal(await list.isVisible(), true, "the list went with the bar");
    await list.getByRole("checkbox", { name: "Done: Email the lab report" }).click();
    await page.waitForFunction(() => !document.querySelector(".next-list")?.textContent.includes("Email the lab report"));
    assert.deepEqual(tasks.map((item) => item.id), ["t1"]);
    // The first Escape closes the list, the next one sends the bar off.
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    assert.equal(await shown(page), true);
    await page.keyboard.press("Escape");
    await gone(page);
    // A right click on the line opens the list too, and it is there for the keys.
    await reachBar(page);
    await next.click({ button: "right" });
    await list.waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Next: Return the library books");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await list.waitFor();
    await page.keyboard.press("Escape");
    await next.getByRole("button", { name: /^Next: Return the library books/ }).click();
    await at(page, "#calendar");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a focus started there becomes the timer on every page, where the button pauses it and its words hold Stop", async () => {
    const { page, problems, context } = await open("goals");
    page.on("dialog", (dialog) => void dialog.accept());
    const next = page.locator(".next"), list = page.locator(".next-list");
    await reachBar(page);
    await nextStep(page).click();
    await list.getByRole("button", { name: "Start focus" }).click();
    await next.getByText(/^\d\d:\d\d$/).waitFor();
    await goTo(page, "Calendar");
    await at(page, "#calendar");
    await reachBar(page);
    await next.getByRole("button", { name: "Pause", exact: true }).click();
    await next.getByRole("button", { name: "Resume", exact: true }).waitFor();
    await next.getByRole("button", { name: /^Focus \d\d:\d\d/ }).click();
    await list.getByRole("button", { name: "Stop", exact: true }).click();
    await next.getByText(/^\d\d:\d\d$/).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => location.hash), "#calendar");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("its settings stand in that list: how long a focus and a break are, and how each ends", async () => {
    const { page, problems, context } = await open("goals");
    await reachBar(page);
    await nextStep(page).click();
    const list = page.locator(".next-list");
    await list.getByRole("button", { name: "Timer settings" }).click();
    const saved = () => page.waitForResponse((response) => response.url().endsWith("/api/study/settings") && response.ok()).then((response) => response.json());
    for (const [label, option, field, seconds] of [["Focus length", "45 min", "focus_seconds", 2700], ["Break length", "10 min", "short_break_seconds", 600]]) {
      await list.getByRole("combobox", { name: label }).click();
      const answer = saved();
      await page.getByRole("option", { name: option, exact: true }).click();
      const { settings } = await answer;
      assert.equal(settings[field], seconds, label);
      await list.getByRole("combobox", { name: label }).getByText(option).waitFor();
    }
    const answer = saved();
    const sound = list.getByRole("checkbox", { name: "Sound at phase end" });
    const was = await sound.isChecked();
    await sound.click();
    assert.equal((await answer).settings.sound, !was);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the timer's trouble", () => {
  test("a focus that cannot start says why in the corner, whether the bar is there or not", async () => {
    const { page, problems, context } = await open("goals", { setup: (context) => context.route("**/api/study/timer", (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "The timer changed in another window" } }) : route.continue()) });
    const said = page.getByRole("list", { name: "Study timer" });
    await reachBar(page);
    await nextStep(page).click();
    await page.locator(".next-list").getByRole("button", { name: "Start focus" }).click();
    await page.mouse.move(700, 400);
    await said.getByText("The timer changed in another window").waitFor();
    await gone(page);
    const box = await rect(said);
    assert.ok(DESKTOP.width - box.right <= 24 && DESKTOP.height - box.bottom <= 24, JSON.stringify(box));
    await said.getByRole("button", { name: "Dismiss" }).click();
    await said.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Rika over a page", () => {
  const floating = (page) => page.getByRole("complementary", { name: "Rika floating panel" });
  const docked = (page) => page.getByRole("complementary", { name: "Rika side panel" });
  const field = (page) => page.getByRole("textbox", { name: "Ask Rika" });
  const asking = (page) => page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
  /** Records whether the page claimed the last Ctrl + R; a browser would reload otherwise. */
  const watchReload = (page) => page.evaluate(() => window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() === "r") window.__claimed = event.defaultPrevented;
  }, { capture: true }));

  test("Ctrl + R floats her in the bottom right without reloading; docked she stands beside the page; Ctrl + R or Escape closes her and gives focus back", async () => {
    const { page, problems, context } = await open("goals");
    const opener = page.locator("#main-content .page-head").getByRole("button", { name: "Ask Rika" });
    await opener.waitFor();
    await opener.focus();
    await watchReload(page);
    const wide = await rect(page.locator("#main-content"));
    await page.keyboard.press("Control+r");
    await floating(page).waitFor();
    assert.equal(await page.evaluate(() => window.__claimed), true, "Ctrl + R was left to the browser, which reloads");
    await asking(page);
    const box = await rect(floating(page));
    assert.ok(DESKTOP.width - box.right <= 32 && DESKTOP.height - box.bottom <= 32 && box.width < DESKTOP.width / 2, JSON.stringify(box));
    assert.equal((await rect(page.locator("#main-content"))).right, wide.right, "floating, she narrowed the page");
    await field(page).fill("hello");

    await floating(page).getByRole("button", { name: "Dock to the side" }).click();
    await docked(page).waitFor();
    assert.equal(await field(page).inputValue(), "hello", "docking lost the draft");
    assert.ok((await rect(page.locator("#main-content"))).right <= (await rect(docked(page))).left, "the page runs under her");
    await docked(page).getByRole("button", { name: "Float", exact: true }).click();
    await floating(page).waitFor();
    assert.equal((await rect(page.locator("#main-content"))).right, wide.right, "the page stayed narrow");

    await page.keyboard.press("Control+r");
    await floating(page).waitFor({ state: "detached" });
    assert.ok(await opener.evaluate((node) => node === document.activeElement), "focus did not return");
    await page.keyboard.press("Control+r");
    await asking(page);
    await page.keyboard.press("Escape");
    await floating(page).waitFor({ state: "detached" });
    assert.ok(await opener.evaluate((node) => node === document.activeElement), "focus did not return after Escape");
    assert.equal(await page.evaluate(() => location.hash), "#goals");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the header's Rika button and / bring her up; her page opens from there", async () => {
    const { page, problems, context } = await open("goals");
    await page.locator("#main-content .page-head").getByRole("button", { name: "Ask Rika" }).click();
    await asking(page);
    await page.keyboard.press("Escape");
    await floating(page).waitFor({ state: "detached" });
    await onPage(page);
    await page.keyboard.press("/");
    await asking(page);
    assert.equal(await field(page).inputValue(), "", "the / was typed");
    await floating(page).getByRole("button", { name: "Open Rika's page" }).click();
    await at(page, "#rika");
    assert.equal(await floating(page).count(), 0, "she is on screen twice");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on her page, Ctrl + R goes to the field already there", async () => {
    const { page, problems, context } = await open("rika");
    await field(page).waitFor();
    await onPage(page);
    await page.keyboard.press("Control+r");
    await asking(page);
    assert.equal(await page.getByRole("complementary", { name: /^Rika (side|floating) panel$/ }).count(), 0, "a second Rika over rika");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("in a theme whose focus glows, her field is one box and the glow wraps all of it", async () => {
    const { page, problems, context } = await open("goals", { theme: "dracula" });
    await page.locator("#main-content .page-head").getByRole("button", { name: "Ask Rika" }).click();
    await asking(page);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.themeFocus), "glow");
    assert.equal(await field(page).evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)", "the words sit in a box of their own");
    const glow = page.locator(".theme-focus");
    await glow.waitFor();
    const [ring, box] = [await rect(glow), await rect(floating(page).locator(".rika-field"))];
    for (const side of ["left", "top", "right", "bottom"])
      assert.ok(Math.abs(ring[side] - box[side]) <= 1, `the glow's ${side} ${ring[side]} is not the field's ${box[side]}`);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("tabs and themes", () => {
  /** Home, Calendar and Goals, each in a tab. */
  async function threeTabs(page) {
    // The chords wait for the workspace, whose modules bring Calendar in.
    await place(page, "Calendar").waitFor();
    for (const name of ["Calendar", "Goals"]) {
      await page.keyboard.press("Control+t");
      await goTo(page, name);
      await at(page, `#${name.toLowerCase()}`);
    }
  }

  test("the search lists the other open tabs: a press switches, the x or Delete closes one", async () => {
    const { page, problems, context } = await open("today");
    await threeTabs(page);
    await openSearch(page);
    const others = page.getByRole("group", { name: "Open tabs" });
    const names = () => others.getByRole("option").evaluateAll((nodes) => nodes.map((node) => node.querySelector(".name").textContent));
    assert.deepEqual(await names(), ["Home", "Calendar"]);
    await others.getByRole("option", { name: "Calendar" }).click();
    await at(page, "#calendar");
    await searchGone(page);
    await openSearch(page);
    assert.deepEqual(await names(), ["Home", "Goals"]);
    await others.getByRole("option", { name: "Home" }).hover();
    await others.locator(".row", { hasText: "Home" }).locator("button").click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Open tabs"] [role="option"]').length === 1);
    assert.deepEqual(await names(), ["Goals"]);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("role")), "combobox", "closing one took the keyboard away");
    // The pointer chose the row it stands on; the keys go on from there.
    await page.mouse.move(700, 600);
    await page.keyboard.press("Delete");
    await others.waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    assert.deepEqual((await tabState(page)).names, ["Calendar"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + Tab steps to the next tab and Ctrl + Shift + Tab back, wrapping, even from inside an editor; Ctrl + W closes", async () => {
    const { page, problems, context } = await open("today");
    await threeTabs(page);
    const start = await tabState(page);
    assert.deepEqual(start.names, ["Home", "Calendar", "Goals"]);
    await page.keyboard.press("Control+Tab");
    assert.equal((await tabState(page)).active, (start.active + 1) % 3);
    await page.keyboard.press("Control+Shift+Tab");
    await page.keyboard.press("Control+Shift+Tab");
    assert.equal((await tabState(page)).active, (start.active + 2) % 3);
    // An editor that takes Tab for itself still lets Ctrl + Tab through.
    await page.evaluate(() => {
      const field = document.createElement("textarea");
      field.addEventListener("keydown", (event) => { if (event.key === "Tab") { event.preventDefault(); event.stopPropagation(); } });
      document.getElementById("main-content").append(field);
      field.focus();
    });
    await page.keyboard.press("Control+Tab");
    assert.equal((await tabState(page)).active, start.active);
    await page.keyboard.press("Control+w");
    assert.deepEqual((await tabState(page)).names, ["Home", "Calendar"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + O lays every tab out as a card: Escape changes nothing, arrows and Enter or a click switch", async () => {
    const { page, problems, context } = await open("today");
    await threeTabs(page);
    const start = await tabState(page);
    await page.keyboard.press("Control+o");
    const overview = page.getByRole("dialog", { name: "Open tabs" });
    const cards = overview.getByRole("button", { name: /^Go to / });
    await overview.waitFor();
    assert.deepEqual((await cards.allTextContents()).map((text) => start.names.find((name) => text.includes(name))), start.names);
    assert.ok(await cards.nth(start.active).evaluate((node) => node === document.activeElement), "the active tab's card is not focused");
    await page.keyboard.press("Escape");
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, start.active);
    await page.keyboard.press("Control+o");
    await overview.waitFor();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, (start.active + 1) % 3);
    await page.keyboard.press("Control+o");
    await cards.nth(start.active).click();
    await overview.waitFor({ state: "detached" });
    assert.equal((await tabState(page)).active, start.active);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl + Y brings the looks' crate with the one he wears in front; leafing puts on the one he rests at, Escape brings back his, Enter keeps", async () => {
    const { page, problems, context } = await open("goals", { build: { theme: { base: "nord" }, ui: { themes: { installed: ["aero", "blossom", "nord", "gruvbox", "tokyo-night", "scythe", "liquid-glass"] } } } });
    await title(page).waitFor();
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const wears = (id) => page.waitForFunction((id) => document.documentElement.dataset.theme === id, id, { timeout: 15_000 });
    await onPage(page);
    await page.keyboard.press("Control+y");
    const crate = page.getByRole("dialog", { name: "Themes" }), name = crate.locator(".name"), front = () => name.innerText();
    await crate.waitFor();
    const first = await front();
    await page.waitForTimeout(600);
    assert.equal(await theme(), "nord", "opening it changed the look");
    // One on and one back; the arrows do the same; a look only passed is not put on.
    await page.keyboard.press("Control+y");
    const second = await front();
    assert.notEqual(second, first);
    await page.keyboard.press("Control+Shift+y");
    assert.equal(await front(), first);
    await page.keyboard.press("ArrowRight");
    assert.equal(await front(), second);
    await page.waitForFunction(() => document.documentElement.dataset.theme !== "nord");
    await page.keyboard.press("Escape");
    await crate.waitFor({ state: "detached" });
    await wears("nord");
    // The wheel leafs; a press on the one behind brings it to the front, a press beside keeps it.
    await page.keyboard.press("Control+y");
    await crate.waitFor();
    await page.waitForTimeout(700);
    await page.mouse.move(DESKTOP.width / 2, DESKTOP.height - 200);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction((name) => document.querySelector(".crate .name").textContent === name, second);
    await page.mouse.wheel(0, -120);
    await page.waitForFunction((name) => document.querySelector(".crate .name").textContent === name, first);
    await page.waitForTimeout(900);
    const behind = await crate.locator(".sleeve").evaluateAll((all) => { const second = all.filter((one) => one.style.zIndex === "38")[0].getBoundingClientRect(); return { x: second.x + second.width / 2, y: second.y + 6 }; });
    await page.mouse.click(behind.x, behind.y);
    await page.waitForFunction((name) => document.querySelector(".crate .name").textContent === name, second);
    await page.waitForFunction(() => document.documentElement.dataset.theme !== "nord" && !document.documentElement.dataset.change);
    const kept = await theme(), saved = page.waitForResponse((response) => response.url().endsWith("/api/build/preferences"));
    await page.mouse.click(60, DESKTOP.height - 200);
    await crate.waitFor({ state: "detached" });
    assert.equal((await saved).status(), 200);
    await page.reload();
    await title(page).waitFor();
    assert.equal(await theme(), kept, "the kept look did not survive a reload");
    // In a text field Ctrl + Y stays the field's own (redo).
    await page.keyboard.press("Control+r");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
    await page.keyboard.type("hello");
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(200);
    assert.equal(await crate.count(), 0, "Ctrl + Y in a text field opened the crate");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("small windows", () => {
  test("a phone has a bar of the main places and a sheet with all of them; no page scrolls sideways", async () => {
    const { page, problems, context } = await open("today", { viewport: PHONE, touch: true });
    const bar = page.getByRole("navigation", { name: "Main" });
    await bar.waitFor();
    assert.deepEqual((await bar.locator("a, button").allInnerTexts()).map((text) => text.trim()), ["Home", "Calendar", "Study", "Chat", "More"]);
    assert.ok((await rect(bar)).bottom <= PHONE.height + 1);
    await bar.getByRole("button", { name: "More" }).click();
    await place(page, "Resumes").waitFor();
    await place(page, "Goals").click();
    await at(page, "#goals");
    await place(page, "Goals").waitFor({ state: "hidden" });
    // The place already on screen closes the sheet too, and so do its search and Settings.
    const press = async (run) => {
      await bar.getByRole("button", { name: "More" }).click();
      await place(page, "Goals").waitFor();
      await run();
      await place(page, "Goals").waitFor({ state: "hidden" });
    };
    await press(() => place(page, "Goals").tap());
    await press(async () => {
      await page.locator(".side").getByRole("button", { name: "Search" }).tap();
      await (await searchField(page)).fill("resu");
      const result = page.getByRole("option", { name: "Resumes" });
      await result.waitFor();
      const box = await rect(page.locator("dialog.search"));
      assert.ok(box.left >= 0 && box.right <= PHONE.width && box.bottom <= PHONE.height, JSON.stringify(box));
      await result.tap();
      await searchGone(page);
    });
    await at(page, "#workshop");
    await press(() => page.locator(".side").getByRole("link", { name: "Settings", exact: true }).tap());
    await page.waitForFunction(() => location.hash.startsWith("#settings"));
    await page.evaluate(() => (location.hash = "goals"));
    await at(page, "#goals");
    await page.locator("#main-content .page-head").getByRole("button", { name: "Ask Rika" }).click();
    await page.getByRole("button", { name: "Close Rika" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Dock to the side" }).count(), 0, "a phone has no side to dock to");
    await page.getByRole("button", { name: "Close Rika" }).click();
    const views = await page.evaluate(async () => (await import("/src/lib/workspace.ts")).navigation.map((item) => item.id));
    for (const view of views) {
      await page.evaluate((view) => (location.hash = view), view);
      await at(page, `#${view}`);
      await page.locator(".page-body > :not(.kitty-loader)").first().waitFor();
      const over = await page.evaluate(() => ({ window: document.documentElement.scrollWidth - innerWidth, head: Math.round((document.querySelector(".page-head")?.getBoundingClientRect().right ?? 0) - innerWidth) }));
      assert.ok(over.window <= 0 && over.head <= 0, `${view} is wider than the phone: ${JSON.stringify(over)}`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});
