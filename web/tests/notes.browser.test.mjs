// Notes: its page list, modes and editing safety in a real browser against an
// in-memory stand-in for the notes API (tests/notesHarness.js; synthetic data).
// Run with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/notes.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { THEMES } from "../src/lib/themes/catalog.ts";
import { textContrast } from "./textContrast.js";

const root = fileURLToPath(new URL("..", import.meta.url));
// rika!'s native window: default 1280×850, minimum 760×500 (desktop/src/main.rs).
const DEFAULT = { width: 1280, height: 850 };
const MINIMUM = { width: 760, height: 500 };
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function notes(viewport = DEFAULT, query = "") {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  // The first load pays Vite's cold transform of the whole Notes graph; give it time.
  await page.goto(new URL(`tests/notes-harness.html${query}`, base).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.notesHarness, null, { timeout: 60000 });
  // The title lives in the Write page; Canvas and Map hide it, so wait for it to exist, not show.
  await assert.doesNotReject(title(page).waitFor({ state: "attached" }));
  await until(async () => (await title(page).inputValue()) !== "", "a page opened");
  return { page, problems, context };
}
async function until(check, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
const titleIs = (page, value) => until(async () => (await title(page).inputValue()) === value, `the page title is ${value}`);
const workspace = (page) => page.getByRole("region", { name: "Notes workspace" });
const list = (page) => page.getByRole("navigation", { name: "Everything written" });
/** The row of the thing called `name`. */
const row = (page, name) => list(page).locator("button.row", { has: page.locator("strong", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
const openPage = (page, name) => row(page, name).click();
// Canvas and Map hide the Write page (and its title) but keep it mounted.
const title = (page) => page.getByRole("textbox", { name: "Page title", includeHidden: true });
const block = (page, n) => page.getByRole("textbox", { name: `Block ${n}`, exact: true });
const modes = (page) => page.getByRole("group", { name: "Page mode" });
const mode = (page, name) => modes(page).getByRole("button", { name, exact: true });
const canvas = (page) => page.getByLabel(/^Infinite drawing canvas/);
const pageMap = (page) => page.getByRole("region", { name: "Page map" });
const more = (page) => page.locator(".page-head").getByRole("button", { name: "More", exact: true });
const menu = (page) => page.getByRole("menu", { name: "More", exact: true });
async function choose(page, name) {
  await more(page).click();
  await menu(page).getByRole(/^(Mind map|Outline|Browser mirror)$/.test(name) ? "menuitemradio" : "menuitem", { name, exact: true }).click();
}
const box = async (locator) => locator.boundingBox();
async function pressedModes(page) {
  const result = [];
  for (const name of ["Text", "Canvas"]) if (await mode(page, name).getAttribute("aria-pressed") === "true") result.push(name);
  return result;
}

for (const [label, viewport] of [["default", DEFAULT], ["minimum", MINIMUM]]) {
  test(`the open page is a title and its writing beside the list, named in its tab, at the ${label} native size`, async () => {
    const { page, problems, context } = await notes(viewport);
    await until(async () => (await block(page, 1).textContent()) === "A hash ring maps each key to the next node clockwise.", "the first block shows");
    await until(async () => (await page.evaluate(() => window.notesHarness.shown?.title)) === "Consistent hashing", "the page names its app tab");
    assert.deepEqual(await pressedModes(page), ["Text"]);
    assert.equal(await page.getByRole("heading", { level: 2 }).getByRole("textbox", { name: "Page title" }).count(), 1, "the title is not a heading");
    const [titleBox, first] = [await box(title(page)), await box(block(page, 1))];
    assert.ok(titleBox.y < first.y && first.y + first.height <= viewport.height, "the first written block is not under the title, in view");
    assert.ok(Math.abs(titleBox.x - first.x) <= 1, "the writing does not line up with the title");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the page scrolls sideways");
    // Enter in the title goes on to the writing.
    await title(page).press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Block 1");
    assert.equal(await title(page).inputValue(), "Consistent hashing");
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test("the one list opens pages and quick notes, narrows by kind, notebook and words, and stays folded after a reload", async () => {
  const { page, problems, context } = await notes();
  await openPage(page, "Raft notes");
  await titleIs(page, "Raft notes");
  assert.equal(await row(page, "Raft notes").getAttribute("aria-current"), "page");
  await until(async () => (await block(page, 1).textContent()) === "A leader replicates log entries to followers.", "the Raft page's block shows");
  assert.match(await row(page, "Raft notes").textContent(), /A leader replicates log entries/, "a row does not say how its text starts");
  await openPage(page, "Synthetic groceries");
  await until(async () => (await page.getByRole("textbox", { name: "Quick note text" }).inputValue().catch(() => "")) === "Synthetic groceries\noat milk", "the quick note opened in the page's place");
  const rows = async () => (await list(page).locator("strong").allTextContents()).sort();
  const show = async (name) => { await page.locator(".which").click(); await page.getByRole("menu", { name: "Show" }).getByRole("menuitemradio", { name, exact: true }).click(); };
  await show("Quick notes");
  assert.deepEqual(await rows(), ["Synthetic groceries"]);
  await show("Reading log");
  assert.deepEqual(await rows(), ["Designing data-intensive applications"]);
  await show("All notes");
  await page.getByRole("searchbox", { name: "Search notes" }).fill("clockwise");
  assert.deepEqual(await rows(), ["Consistent hashing"], "the search does not look into the text");
  await page.getByRole("searchbox", { name: "Search notes" }).fill("");
  await openPage(page, "Consistent hashing");
  await titleIs(page, "Consistent hashing");
  await page.getByRole("button", { name: "Hide the list of notes" }).click();
  assert.equal(await list(page).isVisible(), false, "the list did not fold");
  await page.reload();
  await title(page).waitFor();
  assert.equal(await list(page).isVisible(), false, "the list came back after a reload");
  await page.getByRole("button", { name: "Show the list of notes" }).click();
  await list(page).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a row's ⋯ opens its page in a new tab and marks it a favourite, by pointer and keyboard", async () => {
  const { page, problems, context } = await notes();
  const raft = row(page, "Raft notes");
  await raft.hover();
  const actions = page.getByRole("button", { name: "Raft notes actions" });
  await actions.click();
  await page.getByRole("menuitem", { name: "Open in new tab" }).click();
  await until(async () => page.evaluate(() => window.notesHarness.newTabs?.[0]?.id === 2), "a new tab was asked for");
  await raft.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to favourites" }).click();
  await until(async () => page.evaluate(() => window.notesHarness.calls.some((call) => call.path === "/api/notes/pages/2/organize" && call.body?.favorite === true)), "the favourite was saved");
  await raft.focus();
  await page.keyboard.press("Tab");
  assert.equal(await actions.evaluate((node) => node === document.activeElement), true, "the keyboard cannot reach a row's ⋯");
  await raft.focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.matches("button.row:not([aria-current])")), true, "↓ does not step to the next row");
  assert.deepEqual(problems, []);
  await context.close();
});

test("history opens from ⋯ and today's page from the list", async () => {
  const { page, problems, context } = await notes();
  await choose(page, "History…");
  await page.getByRole("dialog", { name: /history/i }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: /history/i }).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Today's page" }).click();
  await until(async () => (await page.evaluate(() => window.notesHarness.calls.some((call) => call.path === "/api/notes/daily"))), "Today asked for the daily note");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Text, Canvas and the mind map show one active mode with its matching surface and keep canvas shortcuts", async () => {
  const { page, problems, context } = await notes();
  await mode(page, "Canvas").focus();
  await page.keyboard.press("Space");
  assert.deepEqual(await pressedModes(page), ["Canvas"]);
  assert.equal(await canvas(page).isVisible(), true);
  assert.equal(await block(page, 1).isVisible(), false);
  assert.equal(await title(page).isVisible(), false, "the title shows outside Text");
  await canvas(page).focus();
  await page.keyboard.press("e");
  assert.equal(await page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button", { name: "Eraser" }).getAttribute("aria-pressed"), "true");
  await choose(page, "Mind map");
  assert.deepEqual(await pressedModes(page), []);
  await assert.doesNotReject(pageMap(page).waitFor());
  assert.ok(await page.evaluate(() => window.notesHarness.calls.some((call) => call.path === "/api/notes/pages/1/map")), "Map mode did not load the page's map");
  const map = await box(pageMap(page));
  assert.ok(map.height > 300 && map.y + map.height <= DEFAULT.height, "the map does not fill the page");
  assert.equal(await canvas(page).isVisible(), false, "Map mode still shows the drawing canvas");
  await mode(page, "Text").click();
  assert.deepEqual(await pressedModes(page), ["Text"]);
  assert.equal(await canvas(page).isVisible(), false);
  assert.equal(await pageMap(page).count(), 0);
  assert.equal(await block(page, 1).isVisible(), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test("the canvas stage ends above the window bottom and its ⋯ holds paper and layers", async () => {
  const { page, problems, context } = await notes();
  await mode(page, "Canvas").click();
  // The stage is sized to the window after the mode switch lays out; measure once it settles.
  await page.waitForFunction((min) => {
    const el = [...document.querySelectorAll("[aria-label]")].find((node) => /^Infinite drawing canvas/.test(node.getAttribute("aria-label")));
    return el && el.getBoundingClientRect().height >= min;
  }, 320, { timeout: 5000 }).catch(() => {});
  const stage = await box(canvas(page));
  assert.ok(stage.y + stage.height <= DEFAULT.height, `the canvas runs to ${Math.round(stage.y + stage.height)}px, under the window edge`);
  assert.ok(stage.height >= 320, "the canvas is squashed");
  const tools = page.getByRole("toolbar", { name: "Drawing tools" });
  await tools.getByRole("button", { name: "More canvas tools" }).click();
  const options = page.getByRole("dialog", { name: "Canvas options" });
  await options.waitFor();
  const paper = options.getByRole("combobox", { name: "Paper" });
  assert.equal(await paper.textContent().then((text) => text.trim()), "Dotted");
  await paper.click();
  // A pattern nobody can choose any more stands in the list only on a page that has it.
  assert.deepEqual(await page.getByRole("option").allTextContents().then((all) => all.map((text) => text.replace("✓", "").trim())), ["Plain", "Engineering pad", "Dotted", "Slides…"]);
  await page.getByRole("option", { name: "Engineering pad" }).click();
  assert.equal(await paper.textContent().then((text) => text.trim()), "Engineering pad");
  await options.getByRole("button", { name: "Layers…" }).click();
  const layers = page.getByRole("dialog", { name: "Layers" });
  await layers.waitFor();
  assert.equal(await layers.getByRole("textbox", { name: "Layer name", exact: true }).inputValue(), "Drawing");
  await layers.getByRole("textbox", { name: "New layer name" }).fill("Annotations");
  await layers.getByRole("button", { name: "Add layer" }).click();
  assert.equal(await layers.getByRole("textbox", { name: "Layer name", exact: true }).count(), 2);
  await layers.getByRole("button", { name: "Close" }).click();
  await layers.waitFor({ state: "hidden" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("a file is imported from New, and the storage settings are saved from the list's menu", async () => {
  const { page, problems, context } = await notes();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import…" }).click();
  const drawer = page.getByRole("dialog", { name: "Import", exact: true });
  await drawer.getByRole("region", { name: "Import documents" }).waitFor();
  assert.equal(await drawer.getByText("Restore a page file…").count(), 1, "a page file cannot be restored");
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  await page.locator(".which").click();
  await page.getByRole("menuitem", { name: "Storage and privacy…" }).click();
  const privacy = page.getByRole("dialog", { name: "Storage and privacy" });
  assert.equal(await privacy.getByRole("checkbox", { name: "Let AI read selected text" }).isChecked(), false);
  await privacy.getByRole("spinbutton", { name: /^Keep unused images/ }).fill("14");
  await privacy.getByRole("button", { name: "Save", exact: true }).click();
  await until(async () => page.evaluate(() => window.notesHarness.calls.some((call) => call.path === "/api/notes/preferences" && call.body?.retention_days === 14)), "the retention saved");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Find in page steps to the blocks that hold the text", async () => {
  const { page, problems, context } = await notes();
  await choose(page, "Find in page…");
  const field = page.getByRole("searchbox", { name: "Find text" });
  await field.waitFor();
  await field.fill("Virtual nodes");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Block 2");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Ctrl+S saves title and writing, and the page reopens with them", async () => {
  const { page, problems, context } = await notes();
  await title(page).fill("Consistent hashing (revised)");
  await block(page, 1).fill("Each key belongs to the next node clockwise on the ring.");
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => window.notesHarness.saved(1).title === "Consistent hashing (revised)");
  assert.equal(await page.evaluate(() => window.notesHarness.saved(1).blocks[0].text), "Each key belongs to the next node clockwise on the ring.");
  await openPage(page, "Raft notes");
  await titleIs(page, "Raft notes");
  await openPage(page, "Consistent hashing (revised)");
  await titleIs(page, "Consistent hashing (revised)");
  await until(async () => (await block(page, 1).textContent()) === "Each key belongs to the next node clockwise on the ring.", "the saved block reopens");
  assert.deepEqual(problems, []);
  await context.close();
});

test("an unsaved title edit blocks switching pages until Retry save succeeds, and the tab dot shows the failure", async () => {
  const { page, problems, context } = await notes();
  await page.evaluate(() => { window.notesHarness.failSaves = true; });
  await title(page).fill("Draft title that must not be lost");
  await openPage(page, "Raft notes");
  await assert.doesNotReject(page.getByRole("alert").filter({ hasText: "Synthetic save failure" }).waitFor());
  assert.equal(await title(page).inputValue(), "Draft title that must not be lost");
  assert.equal(await page.evaluate(() => window.notesHarness.status?.state), "failed", "the tab dot does not show the failed save");
  await page.evaluate(() => { window.notesHarness.failSaves = false; });
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await page.waitForFunction(() => window.notesHarness.saved(1).title === "Draft title that must not be lost");
  await until(async () => (await page.evaluate(() => window.notesHarness.status?.state)) === "saved", "the tab dot shows saved");
  assert.equal(await page.getByRole("button", { name: "Retry save" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("an edit saved in another window appears live without a reload", async () => {
  const { page, problems, context } = await notes();
  await page.waitForFunction(() => window.notesHarness.sockets.some((socket) => socket.readyState === 1));
  assert.match(await page.evaluate(() => window.notesHarness.sockets[0].url), /^ws:\/\/[^/]+\/api\/live\/socket\?token=synthetic-token$/);
  await page.evaluate(() => window.notesHarness.editElsewhere(1, { title: "Consistent hashing (from window 2)", text: "Edited live in a second window." }));
  // Well under the old 4 s refresh poll: the push itself renders the edit.
  await until(async () => (await block(page, 1).textContent()) === "Edited live in a second window.", "the pushed edit shows");
  await titleIs(page, "Consistent hashing (from window 2)");
  await until(async () => (await list(page).innerText()).includes("Consistent hashing (from window 2)"), "the library shows the new title");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a live change never overwrites an unsaved local edit", async () => {
  const { page, problems, context } = await notes();
  await page.waitForFunction(() => window.notesHarness.sockets.some((socket) => socket.readyState === 1));
  await block(page, 1).waitFor();
  await page.evaluate(() => { window.notesHarness.server.holdAcks = true; });
  await block(page, 1).fill("My unsaved draft.");
  await page.waitForFunction(() => window.notesHarness.server.held.length > 0);
  await page.evaluate(() => window.notesHarness.editElsewhere(1, { text: "Someone else's edit." }));
  await page.waitForTimeout(600);
  assert.equal(await block(page, 1).textContent(), "My unsaved draft.");
  // Once confirmed, the server's order decides: the edit committed after the draft wins, in both places.
  await page.evaluate(() => window.notesHarness.server.release());
  await until(async () => (await block(page, 1).textContent()) === await page.evaluate(() => window.notesHarness.saved(1).blocks[0].text), "editor and server agree");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a link reads as words in its sentence and opens on a click; its brackets show while the caret is on it", async () => {
  const { page, problems, context } = await notes();
  const line = block(page, 3);
  // What stands in the line to read: brackets that are put away take no room.
  const read = () => line.evaluate((node) => {
    const wide = [...node.querySelectorAll("[data-syntax]")].map((mark) => mark.getBoundingClientRect().width > 0);
    const copy = node.cloneNode(true);
    copy.querySelectorAll("[data-syntax]").forEach((mark, index) => { if (!wide[index]) mark.remove(); });
    return { line: copy.textContent, links: [...copy.querySelectorAll("[data-ref]")].map((ref) => ref.textContent) };
  });
  const reads = (text) => until(async () => (await read()).line === text, `the line reads: ${text}`);
  const links = (...texts) => until(async () => (await read()).links.join("|") === texts.join("|"), `the links read: ${texts}`);
  const saved = () => page.evaluate(() => window.notesHarness.saved(1).blocks.find((item) => item.text.includes("Replication")).text);
  await reads("Replication details live in Raft notes.");
  assert.equal(await line.textContent(), "Replication details live in [[Raft notes]].");
  // Said once: no second copy of it under the line.
  assert.equal(await page.locator(".block-row").nth(2).innerText(), "Replication details live in [[Raft notes]].");
  // WebKit deletes what is not drawn (`display: none`) along with the character beside it.
  assert.notEqual(await line.locator("[data-syntax]").first().evaluate((mark) => getComputedStyle(mark).display), "none");

  // The caret beside or in the link brings the brackets out, and moving on puts them away.
  await line.click({ position: { x: 6, y: 12 } });
  await page.keyboard.press("End");
  await reads("Replication details live in Raft notes.");
  await page.keyboard.press("ArrowLeft");
  await reads("Replication details live in [[Raft notes]].");
  await more(page).focus();
  await reads("Replication details live in Raft notes.");
  await line.focus();
  await reads("Replication details live in [[Raft notes]].");
  await page.keyboard.press("Home");
  await reads("Replication details live in Raft notes.");

  // Typed links and tags become links as they are finished; what follows is plain text.
  await page.keyboard.press("End");
  await page.keyboard.type(" See [[Consistent hashing]]");
  await links("Raft notes", "[[Consistent hashing]]");
  // Without its last bracket it is text again; with it, a link again, and the typing goes on after it.
  await page.keyboard.press("Backspace");
  await links("Raft notes");
  await page.keyboard.type("], and #logs too");
  await reads("Replication details live in Raft notes. See Consistent hashing, and #logs too");
  await links("Raft notes", "Consistent hashing", "#logs");
  await until(async () => (await saved()) === "Replication details live in [[Raft notes]]. See [[Consistent hashing]], and #logs too", "the text is saved as typed");
  // The caret at its edge is enough to open it with Ctrl+Enter; typing there stays outside it.
  await page.keyboard.press("Home");
  for (let step = 0; step < "Replication details live in ".length; step += 1) await page.keyboard.press("ArrowRight");
  await links("[[Raft notes]]", "Consistent hashing", "#logs");
  await page.keyboard.type("the ");
  await until(async () => (await saved()).startsWith("Replication details live in the [[Raft notes]]."), "typing before a link stays before it");
  await links("[[Raft notes]]", "Consistent hashing", "#logs");
  await page.keyboard.press("Control+Enter");
  await titleIs(page, "Raft notes");
  await openPage(page, "Consistent hashing");
  await titleIs(page, "Consistent hashing");

  await line.getByText("Raft notes").click();
  await titleIs(page, "Raft notes");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a cited line reads in the sentence, tells how often it is cited, and lists where", async () => {
  const { page, problems, context } = await notes();
  await page.waitForFunction(() => window.notesHarness.sockets.some((socket) => socket.readyState === 1));
  const line = block(page, 3);
  await line.waitFor();
  await page.evaluate(() => window.notesHarness.server.commit([{ op: "text", id: "40000000-0000-4000-8000-000000000003",
    text: "As in ((40000000-0000-4000-8000-000000000004))." }]));
  const shown = () => line.locator("[data-ref=block]").evaluate((node) => getComputedStyle(node, "::after").content);
  await until(async () => (await line.locator("[data-ref=block]").count()) === 1 && (await shown()) === '"A leader replicates log entries to followers."', "the cited words stand in the sentence");
  assert.equal(await line.locator("[data-syntax]").evaluate((mark) => mark.getBoundingClientRect().width), 0, "the id is not shown");
  await line.locator("[data-ref=block]").click();
  const panel = page.getByRole("complementary", { name: "Reference contexts" });
  await panel.getByRole("heading", { name: "1 citation" }).waitFor();
  await panel.getByRole("button", { name: /^Raft notes/ }).click();
  await titleIs(page, "Raft notes");
  const count = page.getByRole("button", { name: "1 citation" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await count.evaluate((node) => node.getBoundingClientRect().right <= node.closest(".page-scroll").getBoundingClientRect().right), "the count is cut off on a phone");
  await page.setViewportSize(DEFAULT);
  await count.click();
  await panel.getByRole("button", { name: /^Consistent hashing/ }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a pinned citation says when its source changed since and shows the change", async () => {
  const { page, problems, context } = await notes();
  await page.waitForFunction(() => window.notesHarness.sockets.some((socket) => socket.readyState === 1));
  await block(page, 1).waitFor();
  // An agent cites block 4 of "Raft notes" as of seq 2 (that page's first transaction); then it changes.
  await page.evaluate(() => {
    const { server } = window.notesHarness;
    const agent = { kind: "agent", name: "claude-code", session: "agent-session-1" };
    server.commit([{ op: "text", id: "40000000-0000-4000-8000-000000000003",
      text: "Replication details live in ((40000000-0000-4000-8000-000000000004@2))." }], undefined, agent);
  });
  await page.waitForTimeout(600);
  const cited = block(page, 3).locator("[data-ref=block]");
  assert.equal(await cited.getAttribute("data-state"), null, "an unchanged source is not flagged");
  await page.evaluate(() => window.notesHarness.editElsewhere(2, { text: "A leader replicates log entries to a majority." }));
  await until(async () => (await cited.getAttribute("data-state")) === "changed", "the citation is marked");
  assert.equal(await cited.getAttribute("title"), "Source changed since cited");
  await cited.click();
  const panel = page.getByRole("region", { name: "Source changed since" });
  await assert.doesNotReject(panel.waitFor());
  // A word diff: the cited words struck through, the new words marked as added, the rest plain.
  assert.equal(await panel.locator("del").textContent(), "followers");
  assert.equal(await panel.locator("ins").textContent(), "a majority");
  assert.equal(await panel.locator(".diff").textContent(), "A leader replicates log entries to followersa majority.");
  const marks = () => panel.evaluate((section) => {
    const [del, ins, diff] = ["del", "ins", ".diff"].map((selector) => getComputedStyle(section.querySelector(selector)));
    return { del: { line: del.textDecorationLine, color: del.color, background: del.backgroundColor },
      ins: { line: ins.textDecorationLine, color: ins.color, background: ins.backgroundColor }, text: diff.color };
  });
  const found = await marks();
  assert.equal(found.del.line, "line-through");
  assert.equal(found.ins.line, "none");
  assert.notEqual(found.del.color, found.ins.color, "removed and added words read apart");
  assert.notEqual(found.del.background, "rgba(0, 0, 0, 0)", "removed words carry a delete wash");
  assert.notEqual(found.ins.background, "rgba(0, 0, 0, 0)", "added words carry an insert wash");
  // Every theme keeps the marks AA over the side panel.
  for (const theme of THEMES) {
    await page.evaluate((id) => window.notesHarness.setTheme(id), theme.id);
    await page.waitForFunction((id) => document.documentElement.dataset.theme === id, theme.id);
    // Colours transition on a theme switch; measure once they have settled (ambient art loops forever: not those).
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition)
      .map((animation) => animation.finished.catch(() => {}))));
    const ratios = await page.evaluate(([measure, grounds]) => {
      const contrast = new Function(`return (${measure})`)();
      const panel = document.querySelector('[aria-label="Source changed since"]');
      return Object.fromEntries([["del", panel.querySelector("del")], ["ins", panel.querySelector("ins")]].map(([name, node]) => [name, contrast(node, grounds)]));
    }, [textContrast.toString(), [theme.roles.void, theme.roles.panel, theme.roles.inset]]);
    assert.deepEqual(Object.entries(ratios).filter(([, ratio]) => ratio < 4.5), [], `${theme.label}: diff marks below AA`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("a page that did not open can be asked for again; until then the list, the address and the tab name the one on screen", async () => {
  const { page, problems, context } = await notes();
  const at = () => page.evaluate(() => [window.notesHarness.shown?.id, window.notesHarness.shown?.title, location.hash]);
  await page.evaluate(() => { window.notesHarness.failOpen = 2; });
  await openPage(page, "Raft notes");
  await page.getByText("Synthetic open failure").waitFor();
  await until(async () => (await at()).join() === "1,Consistent hashing,#notes/1", "the page on screen is named");
  assert.equal(await row(page, "Consistent hashing").getAttribute("aria-current"), "page");
  await page.evaluate(() => { window.notesHarness.failOpen = 0; });
  await openPage(page, "Raft notes");
  await titleIs(page, "Raft notes");
  await until(async () => (await at()).join() === "2,Raft notes,#notes/2", "the opened page is named");
  assert.deepEqual(problems, []);
  await context.close();
});

test("of several rows clicked while a page loads, the last one opens", async () => {
  const { page, problems, context } = await notes();
  await page.evaluate(() => { window.notesHarness.slowOpen = 2; });
  await openPage(page, "Raft notes");
  await openPage(page, "Consistent hashing");
  await openPage(page, "Designing data-intensive applications");
  await titleIs(page, "Designing data-intensive applications");
  await page.waitForTimeout(800);
  await titleIs(page, "Designing data-intensive applications");
  assert.equal(await page.evaluate(() => location.hash), "#notes/3");
  // Another kind, and back to the page that is on its way.
  await openPage(page, "Raft notes");
  await openPage(page, "Synthetic groceries");
  await page.getByRole("textbox", { name: "Quick note text" }).waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => location.hash), "#quick-notes/1", "a late page took the address");
  assert.deepEqual(problems, []);
  await context.close();
});
