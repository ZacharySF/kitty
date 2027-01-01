// Notes in the real app: one list of everything written, pages from making one to restoring it, the canvas, and quick notes.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, goTo, openSearch, PHONE, rect, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const title = (page) => page.getByRole("textbox", { name: "Page title" });
const list = (page) => page.getByRole("navigation", { name: "Everything written" });
const row = (page, name) => list(page).locator("button.row", { has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
async function make(page, kind) {
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menu", { name: "New" }).getByRole("menuitem", { name: new RegExp(`^${kind}`) }).click();
}
async function show(page, name, role = "menuitemradio") {
  await page.locator(".which").click();
  await page.getByRole("menu", { name: "Show" }).getByRole(role, { name, exact: true }).click();
}
const block = (page, n) => page.getByRole("textbox", { name: `Block ${n}`, exact: true });
async function choose(page, name) {
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name, ...(typeof name === "string" ? { exact: true } : {}) }).click();
}
const shows = (page, name) => page.waitForFunction((name) => [...document.querySelectorAll('[aria-label="Page title"]')].some((node) => node.offsetParent && node.value === name), name);
/** A new page under a title of its own, saved. */
async function makePage(page, name) {
  await title(page).waitFor();
  await make(page, "Page");
  await shows(page, "Untitled page");
  await title(page).fill(name);
  await page.keyboard.press("Control+s");
  await row(page, name).waitFor();
}
/** The day's page, which every fresh workspace can make. */
async function dayPage() {
  const day = new Date(), date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  return (await app.kitty.request("/notes/daily", { date })).id;
}
/** Notes on it. */
async function onPage(options = {}) {
  const opened = await open(`notes/${await dayPage()}`, { viewport: DESKTOP, ...options });
  await title(opened.page).waitFor();
  return opened;
}
async function until(check, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}

describe("notes pages", () => {
  test("one list holds every kind; New makes each, and Back returns to what was open", async () => {
    const { page, problems, context } = await onPage();
    assert.equal(await page.locator(".page-head [data-page-tabs]").count(), 0, "Notes still has tabs");
    assert.match(await title(page).inputValue(), /^\w+day, \w+ \d+$/, "a day's page is not called by its day");
    const at = () => page.evaluate(() => location.hash);
    const first = await at();
    for (const [name, view] of [["Sheet", "sheets"], ["Map", "schema"], ["Document", "documents"], ["Page", "notes"]]) {
      const before = await at();
      await make(page, name);
      // A document is kept once it has words.
      if (name === "Document") { await page.getByRole("textbox", { name: "Document title" }).fill("Synthetic essay"); }
      await until(async () => { const hash = await at(); return hash !== before && hash.startsWith(`#${view}/`); }, `a new ${name} opened`);
      await page.locator('.place button.row[aria-current="page"]').waitFor();
    }
    await page.goBack();
    await until(async () => (await at()).startsWith("#documents/"), "Back returned to the document");
    await page.evaluate((hash) => { location.hash = hash; }, first);
    await until(async () => (await at()) === first && /day, /.test(await title(page).inputValue({ timeout: 200 }).catch(() => "")), "a link opened the page");
    // Notes by itself shows what was open last.
    await page.goto(new URL("#today", app.base).href);
    await goTo(page, "Notes");
    await until(async () => (await at()) === first, "Notes did not come back to the page");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a page is made in a notebook, renamed, moved to another, deleted and restored", async () => {
    const { page, problems, context } = await onPage();
    await show(page, "New notebook…", "menuitem");
    const dialog = page.getByRole("dialog", { name: "New notebook" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Synthetic physics");
    await dialog.getByRole("button", { name: "Create" }).click();
    await dialog.waitFor({ state: "hidden" });
    // The new notebook is what the list shows, and where a new page goes.
    await page.locator(".which", { hasText: "Synthetic physics" }).waitFor();
    await makePage(page, "Angular momentum");
    const book = async () => { const data = await app.kitty.request("/notes"); const found = data.pages.find((item) => item.title === "Angular momentum"); return data.notebooks.find((one) => one.id === found?.notebook_id)?.title; };
    assert.equal(await book(), "Synthetic physics");
    await choose(page, "Move to notebook…");
    await page.getByRole("dialog", { name: /Angular momentum/ }).getByRole("button", { name: /^Daily notes/ }).click();
    await until(async () => (await book()) === "Daily notes", "the page moved");
    await show(page, "All notes");
    await choose(page, "Delete");
    await row(page, "Angular momentum").waitFor({ state: "detached" });
    await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
    await shows(page, "Angular momentum");
    await row(page, "Angular momentum").waitFor();
    await choose(page, "Delete");
    await row(page, "Angular momentum").waitFor({ state: "detached" });
    await until(async () => (await title(page).inputValue({ timeout: 200 }).catch(() => "")) !== "Angular momentum", "the deleted page was left");
    await show(page, "Trash…", "menuitem");
    const trash = page.getByRole("dialog", { name: "Trash" });
    await trash.getByRole("button", { name: "Restore Angular momentum" }).click();
    await trash.getByRole("button", { name: "Open page" }).click();
    await shows(page, "Angular momentum");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("each open thing is an app tab named after it; opening one again brings its tab forward", async () => {
    const { page, problems, context } = await onPage();
    const current = await title(page).inputValue();
    await makePage(page, "Second page");
    await row(page, current).first().click({ button: "middle" });
    await shows(page, current);
    await page.keyboard.press("Control+Tab");
    await shows(page, "Second page");
    await page.locator('[data-view="notes"]:not([hidden]) button.row', { has: page.locator("strong", { hasText: current }) }).first().click();
    await shows(page, current);
    await page.keyboard.press("Control+o");
    const switcher = page.getByRole("dialog", { name: "Open tabs" });
    await switcher.waitFor();
    assert.deepEqual(await switcher.locator("[data-tab-card] .name").allTextContents(), ["Second page", current], "a second copy opened, or a tab has another name");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("blocks are written with / and #, and a long page's headings jump to their blocks", async () => {
    const { page, problems, context } = await onPage();
    await makePage(page, "Slash and tags");
    await title(page).press("Enter");
    await block(page, 1).waitFor();
    await page.keyboard.type("/heading 1");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Alpha");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Some words about it #synthetic");
    for (const name of ["Beta", "Gamma", "Delta"]) { await page.keyboard.press("Enter"); await page.keyboard.type(`## ${name}`); }
    const headings = page.getByRole("navigation", { name: "On this page" });
    await until(async () => (await headings.getByRole("button").allTextContents()).join() === "Alpha,Beta,Gamma,Delta", "the headings are listed");
    await headings.getByRole("button", { name: "Beta" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Block 3");
    await block(page, 2).getByText("#synthetic").click();
    await page.getByRole("complementary", { name: "Reference contexts" }).getByRole("heading", { name: "#synthetic" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a phone shows the list first, then what is open, with a way back", async () => {
    await app.kitty.request("/quick-notes/create", { body: "Phone capture", tint: "sky" });
    const { page, problems, context } = await open("notes", { viewport: PHONE, touch: true });
    await list(page).waitFor();
    await row(page, "Phone capture").click();
    const text = page.getByRole("textbox", { name: "Quick note text" });
    await text.waitFor();
    assert.equal(await list(page).isVisible(), false, "the list stayed over the note");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    await list(page).waitFor();
    assert.equal(await text.isVisible(), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl+F while typing fills the screen with the page and keeps the caret; Escape leaves", async () => {
    const { page, problems, context } = await onPage({ viewport: { width: 1280, height: 850 } });
    const view = page.locator('[data-kitty-panel="page"]');
    const before = await rect(view), size = page.viewportSize();
    await title(page).click();
    await page.keyboard.press("Control+F");
    await until(async () => (await rect(view)).width === size.width, "the page filled the window");
    assert.equal(await title(page).evaluate((node) => node === document.activeElement), true, "the shortcut took the caret");
    await page.keyboard.press("Escape");
    await until(async () => (await rect(view)).width === before.width, "Escape left full screen");
    await page.getByRole("button", { name: "Full screen", exact: true }).click();
    await until(async () => (await rect(view)).width === size.width, "the button filled the screen");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

/** Opens Notes on its daily page and switches the page to Canvas mode. */
async function openCanvas(page) {
  await page.getByRole("textbox", { name: "Page title" }).waitFor();
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  const canvas = page.getByLabel(/^Infinite drawing canvas/);
  await canvas.waitFor();
  return canvas;
}

describe("notes canvas tools", () => {
  test("the canvas tools are one bar at the bottom that collapses from its bottom edge and stays collapsed after reload", async () => {
    const { page, problems, context } = await onPage({ viewport: { width: 1280, height: 850 } });
    const canvas = await openCanvas(page);
    const tools = page.getByRole("toolbar", { name: "Drawing tools" });
    await tools.waitFor();
    assert.equal(await page.getByRole("toolbar", { name: /drawing tools/i }).count(), 1, "more than one drawing toolbar");
    for (const name of ["Select", "Pen", "Highlight", "Eraser", "Text", "Sticky"])
      assert.match(await tools.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), /^(true|false)$/);
    assert.equal(await tools.getByRole("group", { name: "Ink colours" }).count(), 1, "no ink colours in the pill");
    const size = tools.getByRole("button", { name: /^Stroke size/ });
    const before = await size.getAttribute("aria-label");
    await size.click();
    assert.notEqual(await size.getAttribute("aria-label"), before, "the stroke-size toggle does not change size");
    for (const name of ["Undo", "Redo"]) assert.equal(await tools.getByRole("button", { name, exact: true }).count(), 1, `no ${name}`);
    // Pen only is a toggle in the pill itself.
    assert.match(await tools.getByRole("button", { name: "Pen only", exact: true }).getAttribute("aria-pressed"), /^(true|false)$/);
    // Less-used tools and options stay reachable in the pill's overflow.
    await tools.getByLabel("More canvas tools").click();
    await tools.getByRole("button", { name: "Lasso", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    // One floating pill, centred at the bottom of the canvas stage.
    const stage = await rect(canvas), pill = await rect(tools);
    assert.ok(Math.abs(pill.left + pill.width / 2 - (stage.left + stage.width / 2)) <= 2, "pill is not centred");
    assert.ok(pill.top > stage.top + stage.height / 2 && pill.bottom <= stage.bottom, `pill ${pill.top}–${pill.bottom} is not at the stage bottom ${stage.bottom}`);
    // Its bottom edge is the labelled handle; it collapses to a small handle and back.
    const handle = page.getByRole("button", { name: "Hide drawing tools" });
    assert.equal(await handle.getAttribute("aria-expanded"), "true");
    const edge = await rect(handle);
    assert.ok(edge.top >= pill.bottom - 1 && edge.bottom <= stage.bottom + 1, "the handle is not the pill's bottom edge");
    await handle.click();
    await tools.waitFor({ state: "hidden" });
    const show = page.getByRole("button", { name: "Show drawing tools" });
    assert.equal(await show.getAttribute("aria-expanded"), "false");
    const small = await rect(show);
    assert.ok(small.width <= 80 && small.height <= 24 && small.bottom <= stage.bottom + 1 && small.bottom >= stage.bottom - 24, "collapsed handle is not a small tab at the stage bottom");
    await page.reload();
    await openCanvas(page);
    await page.getByRole("button", { name: "Show drawing tools" }).waitFor();
    assert.equal(await tools.count(), 0, "the pill did not stay collapsed after reload");
    await page.getByRole("button", { name: "Show drawing tools" }).click();
    await tools.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a page that is only drawn opens on the canvas, one with only words as text, and any other in the mode there is", async () => {
    const book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic drawings" })).id;
    const kept = async (name, { ink, text }) => {
      const made = await app.kitty.request("/notes/pages", { notebook_id: book, title: name });
      if (ink) {
        const { document, revision } = await app.kitty.request(`/notes/pages/${made.id}`);
        document.elements = [{ id: "line", kind: "pen", layer: "default", x: 100, y: 100, w: 200, h: 0, color: "#ffffff", fill: "none", width: 3, points: [[0, 0, 0.5], [200, 0, 0.5]] }];
        await app.kitty.request(`/notes/pages/${made.id}`, { revision, title: name, document });
      }
      if (text) await app.kitty.request("/blocks/insert", { page: (await app.kitty.request(`/blocks/page?type=page&number=${made.id}`)).page_id, blocks: [{ type: "text", text }] });
      return made.id;
    };
    const drawn = await kept("Only drawn", { ink: true }), words = await kept("Only words", { text: "Synthetic words" });
    const both = await kept("Drawn and written", { ink: true, text: "Synthetic words" }), neither = await kept("Nothing yet", {});
    const { page, problems, context } = await open(`notes/${drawn}`, { viewport: DESKTOP });
    const mode = () => page.locator('[role="group"][aria-label="Page mode"] button[aria-pressed="true"]').first().getAttribute("aria-label");
    const at = async (name, want) => { await until(async () => (await page.getByLabel("Page title").first().inputValue()) === name && (await mode()) === want, `${name} is open in ${want}`); };
    const go = (id) => page.evaluate((id) => { location.hash = `#notes/${id}`; }, id);
    await at("Only drawn", "Canvas");
    await page.getByLabel(/^Infinite drawing canvas/).waitFor();
    await page.reload();
    await at("Only drawn", "Canvas");
    await go(neither); await at("Nothing yet", "Canvas");
    await go(both); await at("Drawn and written", "Canvas");
    await go(words); await at("Only words", "Text");
    await go(both); await at("Drawn and written", "Text");
    await go(neither); await at("Nothing yet", "Text");
    // Back and forward go the same way, and the mode chosen on a page is not taken back while it is open.
    await page.goBack(); await at("Drawn and written", "Text");
    await go(drawn); await at("Only drawn", "Canvas");
    await page.goBack(); await at("Drawn and written", "Canvas");
    await page.goForward(); await at("Only drawn", "Canvas");
    await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Text", exact: true }).click();
    await page.waitForTimeout(300);
    await at("Only drawn", "Text");
    // The whole screen stays when the page chosen at its top edge is a drawing.
    await go(words); await at("Only words", "Text");
    const wide = async () => (await rect(page.locator('[data-kitty-panel="page"]'))).width;
    await page.locator(".page-head").getByRole("button", { name: "Full screen", exact: true }).click();
    await until(async () => (await wide()) >= DESKTOP.width - 2, "the page fills the window");
    await page.locator("nav.beside").getByRole("button", { name: "Only drawn" }).dispatchEvent("click"); await at("Only drawn", "Canvas");
    assert.ok((await wide()) >= DESKTOP.width - 2, "full screen ended");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("canvas fullscreen keeps the same bottom pill instead of a second toolbar", async () => {
    const { page, problems, context } = await onPage({ viewport: { width: 1280, height: 850 } });
    await openCanvas(page);
    await page.getByRole("button", { name: "Full screen", exact: true }).click();
    await page.getByRole("button", { name: "Exit full screen", exact: true }).waitFor({ state: "attached" });
    const tools = page.getByRole("toolbar", { name: "Drawing tools" });
    await tools.waitFor();
    assert.equal(await page.getByRole("toolbar", { name: /drawing tools/i }).count(), 1, "fullscreen adds a second toolbar");
    const pill = await rect(tools);
    const height = await page.evaluate(() => innerHeight);
    assert.ok(pill.bottom <= height && pill.bottom >= height - 48, `fullscreen pill ends at ${pill.bottom} of ${height}`);
    await page.getByRole("button", { name: "Hide drawing tools" }).click();
    await tools.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Show drawing tools" }).click();
    await tools.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("notes canvas colours", () => {
  test("the pill shows the last 5 colours ; + opens all 12 named colours and a hex field; recents persist", async () => {
    const { page, problems, context } = await onPage({ viewport: { width: 1280, height: 850 } });
    await openCanvas(page);
    const inks = page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("group", { name: "Ink colours" });
    await inks.waitFor();
    const recents = inks.getByRole("button", { name: /^Ink: / });
    assert.equal(await recents.count(), 5, "the recents row is not five swatches");
    const plus = inks.getByRole("button", { name: "All ink colours" });
    assert.equal(await plus.getAttribute("aria-expanded"), "false");
    const palette = page.getByRole("dialog", { name: "Ink palette" });
    const names = ["Paper", "Graphite", "Lavender", "Violet", "Blue", "Teal", "Sage", "Yellow", "Peach", "Orange", "Rose", "Red"];
    await plus.click();
    await palette.waitFor();
    assert.equal(await plus.getAttribute("aria-expanded"), "true");
    assert.deepEqual(await palette.getByRole("button").allTextContents().then((texts) => texts.map((text) => text.trim())), names, "the palette does not show the 12 colour names");
    assert.equal(await palette.getByRole("textbox", { name: "Ink hex" }).count(), 1, "the hex field is gone");
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    // Pick six colours: the row keeps the last five, newest first, and the newest is the ink.
    const picks = ["Violet", "Teal", "Sage", "Peach", "Orange", "Red"];
    for (const name of picks) {
      await plus.click();
      await palette.getByRole("button", { name: `Ink: ${name}` }).click();
      await palette.waitFor({ state: "hidden" });
    }
    const expected = picks.slice(1).reverse().map((name) => `Ink: ${name}`);
    const labels = async () => recents.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
    assert.deepEqual(await labels(), expected, "recents are not the last five picks");
    assert.equal(await recents.first().getAttribute("aria-pressed"), "true", "the newest pick is not the current ink");
    await recents.nth(2).click();
    assert.equal(await recents.nth(2).getAttribute("aria-pressed"), "true", "a recent swatch does not set the ink");
    await page.reload();
    await openCanvas(page);
    await inks.waitFor();
    assert.deepEqual(await labels(), expected, "recents did not persist");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("notes canvas background", () => {
  test("an empty page is the theme's flat void colour with no grid, and follows a theme switch", async () => {
    const { page, problems, context } = await onPage({ viewport: { width: 1280, height: 850 } });
    const canvas = await openCanvas(page);
    /** The canvas's top-left 240×120 CSS px: the distinct colours drawn there and the theme's --solid-void. */
    const sample = () => canvas.evaluate((node) => {
      const scale = node.width / node.getBoundingClientRect().width;
      const data = node.getContext("2d").getImageData(0, 0, Math.round(240 * scale), Math.round(120 * scale)).data;
      const seen = new Set();
      for (let i = 0; i < data.length; i += 4) seen.add(`#${[data[i], data[i + 1], data[i + 2]].map((c) => c.toString(16).padStart(2, "0")).join("")}`);
      return { colours: [...seen], void: getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim().toLowerCase() };
    });
    // While the page was in text mode the hidden stage measured nothing and the canvas was one pixel
    // wide; sample once its pixels fill the shown stage.
    await page.waitForFunction(() => {
      const node = document.querySelector("canvas[aria-label^='Infinite drawing canvas']");
      return node?.width > 1 && Math.abs(node.width / devicePixelRatio - node.getBoundingClientRect().width) < 1 && Math.abs(node.getBoundingClientRect().width - node.closest(".canvas-stage").clientWidth) < 1;
    });
    const kitty = await sample();
    assert.deepEqual(kitty.colours, [kitty.void], "the empty canvas is not one flat void colour (grid, dots or nebula showed)");
    await page.evaluate(async () => (await import("/src/lib/build.svelte.ts")).setTheme("harness"));
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim() === "#141414");
    await page.waitForFunction(() => {
      const node = document.querySelector("canvas[aria-label^='Infinite drawing canvas']");
      const [r, g, b] = node.getContext("2d").getImageData(2, 2, 1, 1).data;
      return r === 0x14 && g === 0x14 && b === 0x14;
    }, null, { timeout: 5_000 }).catch(() => {});
    const harness = await sample();
    assert.deepEqual(harness.colours, [harness.void], "the canvas did not repaint in the new theme's void colour");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("quick notes", () => {
  test("a note saves itself, takes a colour, floats in its own window, becomes a page", async () => {
    const { page, problems, context } = await onPage();
    await make(page, "Quick note");
    const text = page.getByRole("textbox", { name: "Quick note text" });
    await text.waitFor();
    await page.keyboard.type("Synthetic reminder");
    const saved = async () => (await app.kitty.request("/quick-notes")).notes.find((note) => note.body.startsWith("Synthetic reminder"));
    await until(async () => await saved(), "the note saved itself");
    await row(page, "Synthetic reminder").waitFor();
    await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Mint" }).click();
    await until(async () => (await saved()).tint === "mint", "the colour was saved");
    const popup = page.waitForEvent("popup");
    await choose(page, "Float in own window");
    const floating = await popup;
    const other = floating.getByRole("textbox", { name: "Quick note text" });
    await other.waitFor();
    assert.equal(await other.inputValue(), "Synthetic reminder");
    // Typing in the window reaches the page live.
    await other.press("End");
    await floating.keyboard.type("\nBuy ink");
    await page.waitForFunction(() => document.querySelector('[aria-label="Quick note text"]')?.value === "Synthetic reminder\nBuy ink");
    await floating.close();
    await choose(page, "Turn into a page");
    await shows(page, "Synthetic reminder");
    await until(async () => (await block(page, 1).textContent().catch(() => "")) === "Buy ink", "its other lines are the page's text");
    assert.equal(await saved(), undefined, "the quick note is still there");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Ctrl+Shift+N captures a note from any page, and it stands in the list", async () => {
    const { page, problems, context } = await onPage();
    await page.keyboard.press("Control+Shift+N");
    const capture = page.getByRole("dialog", { name: "Quick note" });
    await capture.getByRole("textbox", { name: "Quick note text" }).fill("Synthetic capture");
    await page.keyboard.press("Control+Enter");
    await capture.waitFor({ state: "hidden" });
    await row(page, "Synthetic capture").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("nothing is lost or in the way", () => {
  const quickText = (page) => page.getByRole("textbox", { name: "Quick note text" });
  const stuck = (page) => page.getByRole("alert").filter({ hasText: "could not be saved" });
  const quick = (body) => app.kitty.request("/quick-notes/create", { body, tint: "sky" });
  const hash = (page) => page.evaluate(() => location.hash);
  /** Every save fails from now on. */
  const failSaves = (page) => page.route("**/api/**", (route) => route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "Synthetic failure" } }) : route.fallback());

  test("left while its page is on its way, Notes does not bring the window back when it arrives", async () => {
    const id = await dayPage(), asked = Promise.withResolvers(), held = Promise.withResolvers();
    const { page, problems, context } = await open(`notes/${id}`, { viewport: DESKTOP, setup: (context) =>
      context.route(`**/api/notes/pages/${id}`, async (route) => { asked.resolve(); await held.promise; await route.continue(); }) });
    await asked.promise;
    await page.evaluate(() => { location.hash = "#calendar"; });
    await list(page).waitFor({ state: "detached" });
    const arrived = page.waitForResponse(`**/api/notes/pages/${id}/blocks`);
    held.resolve();
    await (await arrived).finished();
    await page.waitForTimeout(300);
    assert.equal(await hash(page), "#calendar", "Notes took the window back");
    assert.equal(await list(page).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a quick note that can never be saved asks once, and Discard lets the move go on", async () => {
    const gone = await quick("Gone elsewhere"), { page, problems, context } = await onPage();
    await row(page, "Gone elsewhere").click();
    await quickText(page).waitFor();
    await app.kitty.request("/quick-notes/delete", { id: gone.id, revision: gone.revision });
    await quickText(page).fill("Gone elsewhere, typed after");
    await row(page, "\\w+day, \\w+ \\d+").first().click();
    await stuck(page).waitFor();
    assert.equal(await quickText(page).inputValue(), "Gone elsewhere, typed after");
    assert.equal(await hash(page), `#quick-notes/${gone.id}`, "the address left what is on screen");
    await stuck(page).getByRole("button", { name: "Try again" }).click();
    await stuck(page).waitFor();
    await stuck(page).getByRole("button", { name: "Discard" }).click();
    await title(page).waitFor();
    await stuck(page).waitFor({ state: "detached" });
    assert.match(await hash(page), /^#notes\//);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("every kind asks the same way when its edits cannot be saved", async () => {
    await quick("Way out");
    const { page, problems, context } = await onPage();
    const edits = {
      Page: async () => { await shows(page, "Untitled page"); await failSaves(page); await title(page).fill("Never stored page"); },
      Sheet: async () => { const cell = page.getByRole("gridcell").first(); await cell.waitFor(); await failSaves(page); await cell.dblclick(); await page.keyboard.type("Never stored"); await page.keyboard.press("Enter"); },
      Map: async () => { await until(async () => /^#schema\/\d/.test(await hash(page)), "the map was made"); const name = page.getByRole("textbox", { name: "Map name" }); await name.waitFor(); await failSaves(page); await name.fill("Never stored map"); await name.blur(); },
      Document: async () => { await failSaves(page); await page.getByRole("textbox", { name: "Document title" }).fill("Never stored document"); },
    };
    for (const [kind, edit] of Object.entries(edits)) {
      await make(page, kind);
      await edit();
      await row(page, "Way out").click();
      await stuck(page).waitFor({ timeout: 15_000 });
      await stuck(page).getByRole("button", { name: "Discard" }).click();
      await quickText(page).waitFor();
      await until(async () => (await hash(page)).startsWith("#quick-notes/"), `${kind} was left`);
      await page.unroute("**/api/**");
    }
    assert.equal((await app.kitty.request("/notes")).pages.some((one) => one.title.startsWith("Never stored")), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Try again saves and goes on; what was opened after a delete is guarded too", async () => {
    await quick("Stays one"); await quick("Stays two"); await quick("Goes away");
    const { page, problems, context } = await onPage();
    await show(page, "Quick notes");
    await row(page, "Goes away").click();
    await until(async () => (await quickText(page).inputValue({ timeout: 200 }).catch(() => "")) === "Goes away", "the note opened");
    await choose(page, "Delete");
    await until(async () => (await quickText(page).inputValue()) === "Stays two", "the next note opened");
    await failSaves(page);
    await quickText(page).fill("Stays two, edited");
    await row(page, "Stays one").click();
    await stuck(page).waitFor();
    const refused = page.waitForResponse("**/api/quick-notes/save");
    assert.equal(await page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; }), true, "closing does not warn");
    await refused;
    await page.unroute("**/api/**");
    await stuck(page).getByRole("button", { name: "Try again" }).click();
    await until(async () => (await quickText(page).inputValue()) === "Stays one", "the move went on");
    assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.body === "Stays two, edited"), true);
    // Leaving the window saves at once.
    await quickText(page).fill("Stays one, on the way out");
    const saved = page.waitForRequest("**/api/quick-notes/save", { timeout: 300 });
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await saved;
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("deleting the only thing in view opens the newest of the rest", async () => {
    const { page, problems, context } = await onPage();
    await makePage(page, "Lonely xylophone");
    await page.getByRole("searchbox", { name: "Search notes" }).fill("xylophone");
    await choose(page, "Delete");
    await row(page, "Lonely xylophone").waitFor({ state: "detached" });
    await until(async () => (await title(page).inputValue({ timeout: 200 }).catch(() => "")) !== "Lonely xylophone", "the deleted page was left");
    await page.getByRole("searchbox", { name: "Search notes" }).fill("");
    await page.locator('.place button.row[aria-current="page"]').waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a new quick note names nothing until it is stored", async () => {
    await quick("Older thought");
    const { page, problems, context } = await onPage();
    await row(page, "Older thought").click();
    await until(async () => (await quickText(page).inputValue({ timeout: 200 }).catch(() => "")) === "Older thought", "the note opened");
    await make(page, "Quick note");
    await until(async () => (await quickText(page).inputValue()) === "", "a new note stands there");
    assert.equal(await page.locator('.place button.row[aria-current="page"]').count(), 0, "the old note is still selected");
    await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Delete", exact: true }).count(), 0, "Delete would take the old note");
    await page.keyboard.press("Escape");
    await row(page, "Older thought").click();
    await until(async () => (await quickText(page).inputValue()) === "Older thought", "its row opens it");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("an empty folder is listed, renamed and deleted", async () => {
    const { page, problems, context } = await onPage();
    await show(page, "New folder…", "menuitem");
    const making = page.getByRole("dialog", { name: "New folder" });
    await making.getByRole("textbox", { name: "Name" }).fill("Synthetic term");
    await making.getByRole("button", { name: "Create" }).click();
    await making.waitFor({ state: "hidden" });
    await show(page, "Synthetic term", "menuitem");
    const dialog = page.getByRole("dialog", { name: "Rename or move" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Synthetic year");
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "hidden" });
    await show(page, "Synthetic year", "menuitem");
    await dialog.getByRole("button", { name: "Delete folder" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await app.kitty.request("/notes")).folders.some((one) => one.title === "Synthetic year"), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the search asks for notes only, and shows what the list did not load", async () => {
    const { page, problems, context } = await onPage();
    await makePage(page, "Zeppelin ledger");
    const asked = [];
    await page.route("**/api/notes", async (route) => { const answer = await route.fetch(), body = await answer.json(); await route.fulfill({ response: answer, json: { ...body, pages: body.pages.filter((one) => one.title !== "Zeppelin ledger") } }); });
    page.on("request", (request) => { if (request.url().includes("/api/search?")) asked.push(new URL(request.url()).searchParams.get("kinds")); });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await row(page, "Zeppelin ledger").waitFor({ state: "detached" });
    await page.getByRole("searchbox", { name: "Search notes" }).fill("Zeppelin");
    await row(page, "Zeppelin ledger").waitFor();
    assert.deepEqual(asked, ["note_page,quick_note,sheet,document"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone a link shows its note, the list has no menu of an unseen note, and a loading error shows", async () => {
    const note = await quick("Linked on a phone");
    await quick("Newest, so it opens first");
    const { page, problems, context } = await open("notes", { viewport: PHONE, touch: true });
    await row(page, "Linked on a phone").waitFor();
    const more = page.locator(".page-head").getByRole("button", { name: "More", exact: true });
    assert.equal(await more.count(), 0, "⋯ offers a note that is not in sight");
    const follow = () => page.evaluate((id) => { location.hash = `#quick-notes/${id}`; }, note.id);
    await follow();
    await quickText(page).waitFor();
    await more.waitFor();
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    await list(page).waitFor();
    // Search finds the one that is open behind the list.
    await (await openSearch(page)).fill("Linked on a phone");
    // By its start: Rika's row has the words too, and is there before the index has answered.
    await page.getByRole("option", { name: /^Linked on a phone/ }).first().click();
    await quickText(page).waitFor();
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    await page.route("**/api/notes", (route) => route.fulfill({ status: 500, json: { error: "Synthetic loading failure" } }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByRole("alert").getByText("Synthetic loading failure").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("with the last thing deleted, the place says so", async () => {
    const { page, problems, context } = await onPage();
    await makePage(page, "The very last one");
    const { pages } = await app.kitty.request("/notes");
    for (const one of pages) if (one.title !== "The very last one") await app.kitty.request(`/notes/pages/${one.id}/delete`, { revision: one.revision, confirm: true });
    for (const one of (await app.kitty.request("/quick-notes")).notes) await app.kitty.request("/quick-notes/delete", { id: one.id, revision: one.revision });
    for (const one of (await app.kitty.request("/sheets")).sheets) await app.kitty.request("/sheets/delete", { id: one.id, revision: one.revision });
    for (const one of (await app.kitty.request("/schema")).maps) await app.kitty.request("/schema/delete", { id: one.id, revision: one.revision, confirm: true });
    for (const one of (await app.kitty.request("/documents")).documents) await app.kitty.request(`/documents/${one.id}/delete`, { revision: one.revision });
    // Maps are read again when the window comes back to the front.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(async () => (await list(page).locator("button.row").count()) <= 1, "the list is down to one");
    await choose(page, "Delete");
    await page.getByText("Nothing written yet").waitFor();
    assert.equal(await title(page).count(), 0, "the deleted page still shows");
    await make(page, "Page");
    await shows(page, "Untitled page");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
