// The window every page stands in: the sidebar, the page header, the next step, Rika over any page, tabs and keys.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";
import { patchReply } from "./buildRoutes.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (hash, options = {}) => app.open(hash, { viewport: DESKTOP, ...options });
const places = (page) => page.getByRole("navigation", { name: "Places" });
const place = (page, name) => places(page).getByRole("link", { name, exact: true });
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);
const title = (page) => page.locator(".page-head h1");
/** Puts focus on the page itself, so keys are the app's. */
const onPage = (page) => page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById("main-content").focus(); });
const current = (page) => places(page).locator('[aria-current="page"]').allInnerTexts().then((texts) => texts.map((text) => text.trim()));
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

test("a file let go where nothing takes it does not open in place of the app; Home takes pictures", async () => {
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
  await place(page, "Home").click();
  await page.locator('[data-card="ask"]').waitFor();
  for (const named of [true, false]) assert.deepEqual(await over(named), [true, "copy"]);
  assert.deepEqual(problems, []);
  await context.close();
});

describe("sidebar", () => {
  test("it lists every place in four short sections, marks the one on screen and opens the one pressed; Settings, search and the bell stand at its top", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    assert.deepEqual((await places(page).getByRole("link").allInnerTexts()).map((text) => text.trim()),
      ["Home", "Calendar", "Goals", "Study", "Notes", "Flashcards", "Math", "Jobs", "Resumes", "Chat", "Brain", "Terminal"]);
    assert.deepEqual(await places(page).getByRole("group").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))), ["Study", "Career", "Rika"]);
    assert.deepEqual(await current(page), ["Calendar"]);
    await place(page, "Flashcards").click();
    await at(page, "#flashcards");
    assert.deepEqual(await current(page), ["Flashcards"]);
    // A page a place opens itself keeps that place marked.
    await page.evaluate(() => (location.hash = "schema"));
    await at(page, "#schema");
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Places"] [aria-current="page"]')?.textContent.trim() === "Notes");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.waitForFunction(() => location.hash.startsWith("#settings"));
    assert.deepEqual(await current(page), []);
    assert.equal(await page.getByRole("button", { name: "Settings", exact: true }).getAttribute("aria-current"), "page");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("dialog", { name: "Search rika!" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("[ folds it to icons that keep their names, and the choice stays after a reload", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    const side = page.locator(".side");
    const wide = (await rect(side)).width;
    const before = (await rect(page.locator("main"))).left;
    await onPage(page);
    await page.keyboard.press("[");
    await page.waitForFunction((wide) => document.querySelector(".side").getBoundingClientRect().width < wide / 3, wide);
    assert.ok((await rect(page.locator("main"))).left < before - 100, "the page did not take the room");
    assert.equal(await place(page, "Calendar").count(), 1, "a folded place lost its name");
    await place(page, "Goals").click();
    await at(page, "#goals");
    await page.reload();
    await place(page, "Goals").waitFor();
    assert.ok((await rect(side)).width < wide / 3, "the fold was forgotten");
    await page.getByRole("button", { name: "Expand the sidebar" }).click();
    await page.waitForFunction((wide) => document.querySelector(".side").getBoundingClientRect().width >= wide - 1, wide);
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
    await place(page, "Goals").click({ modifiers: ["Control"] });
    await at(page, "#goals");
    await page.getByRole("button", { name: "Tabs, 2 open" }).waitFor();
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
    const home = { mode: "a", modes: [{ id: "a", name: "A", cards: ["today", "flashcards", "goals", "go-math"], places: { flashcards: [16, 13, 16, 14], "go-math": [0, 27, 10, 4] } }] };
    const asked = [];
    const setup = (context) => context.on("request", (request) => { if (/\/api\/(flashcards|math)/.test(request.url())) asked.push(request.url()); });
    const { page, problems, context } = await open("flashcards", { modules, build: { ui: { home } }, setup });
    await at(page, "#today");
    await place(page, "Home").waitFor();
    const words = /flash|\bcards?\b|\bdecks?\b|\bmath|\blesson|\bsprint/i;
    assert.deepEqual((await places(page).getByRole("group", { name: "Study" }).getByRole("link").allInnerTexts()).map((text) => text.trim()), ["Study", "Notes"]);
    // Home: their places are empty and Goals stands where it stood beside the card.
    await page.locator('[data-card="goals"]').waitFor();
    assert.deepEqual(await page.locator("[data-card]").evaluateAll((nodes) => nodes.map((node) => node.dataset.card)), ["ask", "today", "goals"]);
    const column = (await rect(page.locator(".board"))).width / 48;
    assert.equal(Math.round(((await rect(page.locator('[data-card="goals"]'))).x - (await rect(page.locator(".board"))).x) / column), 32);
    await page.evaluate(() => (location.hash = "math"));
    await at(page, "#today");
    assert.equal(await page.locator(".demo-notice").count(), 0);
    // What comes next: the demo has cards due and a lesson waiting.
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").waitFor();
    // One of the demo's events is about a slide deck.
    assert.doesNotMatch((await page.locator(".next-list").innerText()).replace("Frontend interview deck review", ""), words);
    await page.keyboard.press("Escape");
    // Search: the server leaves their records out (tests/test_flashcards_module.py), the page its own rows.
    await page.route("**/api/search?*", (route) => patchReply(route, (body) => ({ ...body, hits: [] })));
    await page.keyboard.press("Control+K");
    for (const word of ["flash", "card", "math", "lesson", "sprint", "review", "drill"]) {
      await page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox").fill(word);
      await page.waitForTimeout(250);
      assert.deepEqual((await page.getByRole("option").allInnerTexts()).filter((text) => words.test(text)), [], word);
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
    await page.getByRole("dialog", { name: "Search rika!" }).waitFor();
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("page header", () => {
  test("every page has its name once, in the same place, and only what is inside the pane scrolls", async () => {
    const { page, problems, context } = await open("calendar", { viewport: { width: 1280, height: 720 } });
    await title(page).waitFor();
    // Home and Study (Cram's own pages) fill the pane and have no header.
    const views = await page.evaluate(async () => { const { BARE, navigation } = await import("/src/lib/workspace.ts"); return navigation.map((item) => item.id).filter((id) => !BARE.includes(id)); });
    let seat = null;
    for (const view of views) {
      await page.evaluate((view) => (location.hash = view), view);
      await at(page, `#${view}`);
      // The page's own code has arrived when the first loader is gone.
      await page.locator(".page-body > :not(.kitty-loader)").first().waitFor();
      const box = await rect(page.locator(".page-head .where"));
      const head = await rect(page.locator(".page-head"));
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
    await page.locator(".page-head").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Job sources" }).click();
    await at(page, "#sources");
    assert.equal(await title(page).innerText(), "Job sources");
    assert.deepEqual(await current(page), ["Jobs"]);
    await page.locator(".page-head").getByRole("button", { name: "Jobs", exact: true }).click();
    await at(page, "#jobs");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a link to one part of a page opens that part and stays in the address", async () => {
    const { page, problems, context } = await open("settings/modules");
    const part = page.locator("main nav").locator('[aria-current="page"]');
    await part.filter({ hasText: "Modules" }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#settings/modules");
    await place(page, "Goals").click();
    await at(page, "#goals");
    for (const [hash, name] of [["settings/keys", "Keys"], ["settings/backup", "Backup"]]) {
      await page.evaluate((hash) => (location.hash = hash), hash);
      await part.filter({ hasText: name }).waitFor();
      assert.equal(await page.evaluate(() => location.hash), `#${hash}`);
      await place(page, "Goals").click();
      await at(page, "#goals");
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("links from before the pages were merged still land", async () => {
    const { page, problems, context } = await open("career");
    await place(page, "Jobs").waitFor();
    for (const [old, now] of [["career", "Jobs"], ["inbox", "Jobs"], ["mail", "Jobs"], ["ai", "Settings"], ["opportunities", "What do you want to do?"]]) {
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

  test("the sidebar names the one next thing; pressing it opens its page, and its list ticks things off", async () => {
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
    await page.getByRole("button", { name: "What's next" }).click();
    const list = page.locator(".next-list");
    await list.getByText("Email the lab report").waitFor();
    await list.getByRole("checkbox", { name: "Done: Email the lab report" }).click();
    await page.waitForFunction(() => !document.querySelector(".next-list")?.textContent.includes("Email the lab report"));
    assert.deepEqual(tasks.map((item) => item.id), ["t1"]);
    await page.keyboard.press("Escape");
    await next.getByRole("button", { name: /^Next: Return the library books/ }).click();
    await at(page, "#calendar");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a focus started there becomes the timer on every page, where it pauses and stops", async () => {
    const { page, problems, context } = await open("goals");
    const next = page.locator(".next");
    await next.waitFor();
    page.on("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Start focus" }).click();
    await next.getByText(/^\d\d:\d\d$/).waitFor();
    await place(page, "Notes").click();
    await at(page, "#notes");
    await next.getByText(/^\d\d:\d\d$/).waitFor();
    await next.getByRole("button", { name: "Pause", exact: true }).click();
    await next.getByRole("button", { name: "Resume", exact: true }).waitFor();
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Stop", exact: true }).click();
    await next.getByText(/^\d\d:\d\d$/).waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the timer, which has no page of its own", () => {
  test("pressing it opens its controls where you are; folded, it pauses and goes on", async () => {
    const { page, problems, context } = await open("goals");
    page.on("dialog", (dialog) => void dialog.accept());
    const next = page.locator(".next"), list = page.locator(".next-list");
    await page.getByRole("button", { name: "What's next" }).click();
    await list.getByRole("button", { name: "Start focus" }).click();
    await next.getByRole("button", { name: /^Focus \d\d:\d\d/ }).click();
    await list.getByRole("button", { name: "Stop", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#goals");
    await page.keyboard.press("Escape");
    await onPage(page);
    await page.keyboard.press("[");
    await page.waitForFunction(() => document.querySelector(".side").getBoundingClientRect().width < 80);
    await next.getByRole("button", { name: /^Pause · Focus \d\d:\d\d/ }).click();
    await next.getByRole("button", { name: /^Resume · Focus \d\d:\d\d/ }).waitFor();
    await onPage(page);
    await page.keyboard.press("[");
    await page.getByRole("button", { name: "What's next" }).click();
    await list.getByRole("button", { name: "Stop", exact: true }).click();
    await next.getByText(/^\d\d:\d\d$/).waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("its settings stand beside it: how long a focus and a break are, and how each ends", async () => {
    const { page, problems, context } = await open("goals");
    await page.getByRole("button", { name: "What's next" }).click();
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
  test("a focus that cannot start says why, also beside a folded sidebar", async () => {
    const { page, problems, context } = await open("goals", { setup: (context) => context.route("**/api/study/timer", (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "The timer changed in another window" } }) : route.continue()) });
    const said = page.locator(".said").getByText("The timer changed in another window");
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Start focus" }).click();
    await said.waitFor();
    await onPage(page);
    await page.keyboard.press("[");
    await page.waitForFunction(() => document.querySelector(".side").getBoundingClientRect().width < 80);
    const [line, side] = [await rect(page.locator(".said")), await rect(page.locator(".side"))];
    assert.ok(line.left >= side.right && line.width > 120, `the message is hidden by the folded sidebar: ${JSON.stringify(line)}`);
    await page.locator(".said").getByRole("button", { name: "Dismiss" }).click();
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
    const opener = page.getByRole("button", { name: "Search", exact: true });
    await opener.waitFor();
    await opener.focus();
    await watchReload(page);
    const wide = await rect(page.locator("main"));
    await page.keyboard.press("Control+r");
    await floating(page).waitFor();
    assert.equal(await page.evaluate(() => window.__claimed), true, "Ctrl + R was left to the browser, which reloads");
    await asking(page);
    const box = await rect(floating(page));
    assert.ok(DESKTOP.width - box.right <= 32 && DESKTOP.height - box.bottom <= 32 && box.width < DESKTOP.width / 2, JSON.stringify(box));
    assert.equal((await rect(page.locator("main"))).right, wide.right, "floating, she narrowed the page");
    await field(page).fill("hello");

    await floating(page).getByRole("button", { name: "Dock to the side" }).click();
    await docked(page).waitFor();
    assert.equal(await field(page).inputValue(), "hello", "docking lost the draft");
    assert.ok((await rect(page.locator("main"))).right <= (await rect(docked(page))).left, "the page runs under her");
    await docked(page).getByRole("button", { name: "Float", exact: true }).click();
    await floating(page).waitFor();
    assert.equal((await rect(page.locator("main"))).right, wide.right, "the page stayed narrow");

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
    await page.locator(".page-head").getByRole("button", { name: "Ask Rika" }).click();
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

  test("on home and on her page, Ctrl + R goes to the field already there", async () => {
    const { page, problems, context } = await open("today");
    for (const hash of ["today", "rika"]) {
      await page.evaluate((hash) => (location.hash = hash), hash);
      await at(page, `#${hash}`);
      await field(page).waitFor();
      await onPage(page);
      await page.keyboard.press("Control+r");
      await asking(page);
      assert.equal(await page.getByRole("complementary", { name: /^Rika (side|floating) panel$/ }).count(), 0, `a second Rika over ${hash}`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("in a theme whose focus glows, her field is one box and the glow wraps all of it", async () => {
    const { page, problems, context } = await open("goals", { theme: "dracula" });
    await page.locator(".page-head").getByRole("button", { name: "Ask Rika" }).click();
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
  const logo = (page) => page.getByRole("link", { name: "rika! home" });
  const count = (page) => page.getByRole("button", { name: /^Tabs, \d+ open$/ });
  /** The open tabs' names in order and which is active, read from the list their count opens. */
  async function tabState(page) {
    await count(page).click();
    const list = page.getByRole("dialog", { name: "Open tabs" });
    await list.waitFor();
    const names = await list.locator(".tab-name").allTextContents();
    const active = names.indexOf(await list.locator('.tab-row[aria-current="page"] .tab-name').textContent());
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    return { names, active };
  }
  /** Home, Calendar and Goals, each in a tab. */
  async function threeTabs(page) {
    // The chords wait for the workspace, whose modules bring Calendar in.
    await place(page, "Calendar").waitFor();
    for (const name of ["Calendar", "Goals"]) {
      await page.keyboard.press("Control+t");
      await place(page, name).click();
    }
    await page.getByRole("button", { name: "Tabs, 3 open" }).waitFor();
  }

  test("the logo goes home from any page, with the sidebar open or folded; with Ctrl in a new tab", async () => {
    const { page, problems, context } = await open("calendar");
    await logo(page).click();
    await at(page, "#today");
    assert.equal(await count(page).count(), 0, "a count stands beside the logo with one tab open");
    await place(page, "Goals").click();
    await at(page, "#goals");
    await page.getByRole("button", { name: "Collapse the sidebar" }).click();
    await logo(page).click();
    await at(page, "#today");
    await place(page, "Goals").click();
    await logo(page).click({ modifiers: ["Control"] });
    await at(page, "#today");
    assert.deepEqual((await tabState(page)).names, ["Goals", "Home"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("more than one tab has its count beside the logo: it lists them to switch or close, and Escape gives focus back", async () => {
    const { page, problems, context } = await open("calendar");
    await place(page, "Calendar").waitFor();
    await page.keyboard.press("Control+t");
    await at(page, "#today");
    await page.getByRole("button", { name: "Tabs, 2 open" }).click();
    const list = page.getByRole("dialog", { name: "Open tabs" });
    assert.deepEqual(await list.locator(".tab-name").allTextContents(), ["Calendar", "Home"]);
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    assert.ok(await count(page).evaluate((node) => node === document.activeElement), "focus did not return to the count");
    await count(page).click();
    await list.getByRole("button", { name: "Calendar", exact: true }).click();
    await at(page, "#calendar");
    await list.waitFor({ state: "detached" });
    // The last one closed leaves nothing to switch to: the list and the count go, and the page has the keyboard.
    await count(page).click();
    await list.getByRole("button", { name: "Close Home tab" }).click();
    await list.waitFor({ state: "detached" });
    assert.equal(await count(page).count(), 0);
    assert.ok(await page.evaluate(() => document.activeElement?.id === "main-content"), "the keyboard was left nowhere");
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

  test("Ctrl + Y slides to the next theme and shows it live; Escape puts the old one back, Enter keeps it after a reload", async () => {
    const { page, problems, context } = await open("goals", { build: { ui: { themes: { installed: ["aero", "blossom", "nord"] } } } });
    await title(page).waitFor();
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const changes = (from) => page.waitForFunction((from) => document.documentElement.dataset.theme !== from, from);
    const first = await theme();
    await onPage(page);
    await page.keyboard.press("Control+y");
    const carousel = page.getByRole("dialog", { name: "Themes" });
    await carousel.waitFor();
    await changes(first);
    const second = await theme();
    assert.equal(await carousel.locator('[aria-current="true"]').count(), 1);
    await page.keyboard.press("Control+y");
    await changes(second);
    await page.keyboard.press("Escape");
    await carousel.waitFor({ state: "detached" });
    assert.equal(await theme(), first, "Escape kept the previewed theme");
    await page.keyboard.press("Control+y");
    await carousel.waitFor();
    await changes(first);
    const kept = await theme();
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/build/preferences"));
    await page.keyboard.press("Enter");
    await carousel.waitFor({ state: "detached" });
    assert.equal((await saved).status(), 200);
    await page.reload();
    await title(page).waitFor();
    assert.equal(await theme(), kept, "the kept theme did not survive a reload");
    // In a text field Ctrl + Y stays the field's own (redo).
    await page.keyboard.press("Control+r");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(200);
    assert.equal(await carousel.count(), 0, "Ctrl + Y in a text field opened the carousel");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("small windows", () => {
  test("a narrow window folds the sidebar by itself, and unfolds again when it widens", async () => {
    const { page, problems, context } = await open("calendar", { viewport: { width: 1000, height: 700 } });
    await place(page, "Calendar").waitFor();
    assert.ok((await rect(page.locator(".side"))).width < 80);
    await page.setViewportSize(DESKTOP);
    await page.waitForFunction(() => document.querySelector(".side").getBoundingClientRect().width > 200);
    assert.deepEqual(problems, []);
    await context.close();
  });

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
    // The place already on screen closes the sheet too, and search takes its place.
    for (const press of [() => place(page, "Goals").click(), () => page.getByRole("button", { name: "Search", exact: true }).click()]) {
      await bar.getByRole("button", { name: "More" }).click();
      await place(page, "Goals").waitFor();
      await press();
      await place(page, "Goals").waitFor({ state: "hidden" });
    }
    await page.keyboard.press("Escape");
    await page.locator(".page-head").getByRole("button", { name: "Ask Rika" }).click();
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
