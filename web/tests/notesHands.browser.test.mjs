// The list of notes in the real app: choosing many and deleting them at once with one undo, folding the list away, and full
// screen for every kind of thing in it.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";

let app;
let book;
before(async () => {
  app = await startApp();
  book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic" })).id;
});
after(() => app?.stop());

const list = (page) => page.getByRole("navigation", { name: "Everything written" });
const row = (page, name) => list(page).locator("button.row", { has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
const chosen = (page) => list(page).locator('button.row[aria-pressed="true"] strong').allTextContents();
const bar = (page) => page.getByRole("group", { name: "Selected notes" });
const makePage = async (title) => (await app.kitty.request("/notes/pages", { notebook_id: book, title })).id;
const MAKE = {
  notes: makePage,
  "quick-notes": async (title) => (await app.kitty.request("/quick-notes/create", { body: title })).id,
  sheets: async (title) => (await app.kitty.request("/sheets/create", { title })).id,
  schema: async (title) => (await app.kitty.request("/schema/create", { title, mode: "study" })).id,
  documents: async (title) => (await app.kitty.request("/documents", { title, content: "Synthetic words", format: "markdown", notebook_id: book })).id,
};
async function until(check, what, seconds = 5) {
  for (let attempt = 0; attempt < seconds * 20; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
/** Notes on a page of this name's run, with `titles` made before it, so that the list shows them in this order under it. */
async function onList(titles, options = {}) {
  for (const title of [...titles].reverse()) await makePage(title);
  const open = await makePage(options.open ?? "Open page");
  const opened = await app.open(`notes/${open}`, { viewport: DESKTOP, ...options });
  if (!options.phone) await row(opened.page, options.open ?? "Open page").waitFor();
  return { ...opened, id: open };
}
const trashed = async () => [...(await app.kitty.request("/blocks/trash")).items, ...(await app.kitty.request("/schema/trash")).items].map((item) => item.title);
const heard = (page) => page.locator('.place aside [role="status"]').textContent();

describe("choosing many", () => {
  test("Ctrl adds one, Shift a range, Ctrl A all the search shows, Escape lets go; a plain click opens", async () => {
    const { page, problems, context } = await onList(["Ax one", "Ax two", "Ax three", "Ax four"], { open: "Ax open" });
    await row(page, "Ax two").click({ modifiers: ["Control"] });
    assert.deepEqual(await chosen(page), ["Ax open", "Ax two"], "what is open is chosen already, as its fill says");
    await row(page, "Ax open").click({ modifiers: ["Control"] });
    await row(page, "Ax four").click({ modifiers: ["Control"] });
    assert.deepEqual(await chosen(page), ["Ax two", "Ax four"]);
    assert.equal(await heard(page), "2 selected");
    assert.equal((await bar(page).textContent()).replace(/\s+/g, " ").trim(), "2 selected Delete");
    assert.equal(await page.evaluate(() => location.hash.startsWith("#notes/")), true);
    await row(page, "Ax one").click();
    assert.deepEqual(await chosen(page), []);
    await page.waitForFunction(() => document.querySelector('[aria-label="Page title"]')?.value === "Ax one");
    await row(page, "Ax three").click({ modifiers: ["Shift"] });
    assert.deepEqual(await chosen(page), ["Ax one", "Ax two", "Ax three"]);
    await row(page, "Ax two").click({ modifiers: ["Shift"] });
    assert.deepEqual(await chosen(page), ["Ax one", "Ax two"], "the range did not follow");
    await page.keyboard.press("Escape");
    await bar(page).waitFor({ state: "detached" });
    assert.equal(await heard(page), "");
    await page.getByRole("searchbox", { name: "Search notes" }).fill("Ax t");
    await until(async () => await list(page).locator("button.row").count() === 2, "the search showed two");
    await row(page, "Ax two").focus();
    await page.keyboard.press("Control+a");
    assert.deepEqual(await chosen(page), ["Ax two", "Ax three"]);
    await page.getByRole("button", { name: "Clear selection" }).click();
    assert.deepEqual(await chosen(page), []);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("by keyboard alone: Shift and the arrows choose, Ctrl Enter adds, Delete deletes, Ctrl Z brings all back in place", async () => {
    const { page, problems, context } = await onList(["Kb one", "Kb two", "Kb three", "Kb four"], { open: "Kb open" });
    const before = await list(page).locator("strong").allTextContents();
    await row(page, "Kb one").focus();
    await page.keyboard.press("Shift+ArrowDown");
    assert.deepEqual(await chosen(page), ["Kb one", "Kb two"]);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Control+Enter");
    assert.deepEqual(await chosen(page), ["Kb one", "Kb two", "Kb four"]);
    await page.keyboard.press("Backspace");
    await row(page, "Kb one").waitFor({ state: "detached" });
    await page.getByText("3 notes are in Trash").waitFor();
    assert.deepEqual((await list(page).locator("strong").allTextContents()).slice(0, 2), ["Kb open", "Kb three"]);
    assert.ok((await trashed()).filter((name) => /^Kb (one|two|four)$/.test(name)).length === 3);
    await page.keyboard.press("Control+z");
    await row(page, "Kb one").waitFor();
    assert.deepEqual(await list(page).locator("strong").allTextContents(), before, "they did not come back where they stood");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("every kind goes together, unasked, and Undo brings each back; the open one's place is taken by the next", async () => {
    for (const make of Object.values(MAKE).reverse()) await make("Mixed thing");
    const { page, problems, context } = await onList(["Mixed thing"], { open: "Mixed open" });
    page.on("dialog", (dialog) => { problems.push(`asked: ${dialog.message()}`); void dialog.dismiss(); });
    await page.getByRole("searchbox", { name: "Search notes" }).fill("Mixed");
    await until(async () => await list(page).locator("button.row").count() === 7, "the search showed them");
    const before = await list(page).locator("button.row").evaluateAll((rows) => rows.map((node) => node.dataset.key));
    assert.deepEqual([...new Set(before.map((key) => key.split("/")[0]))].sort(), Object.keys(MAKE).sort());
    await row(page, "Mixed open").focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.getByText("7 notes are in Trash").waitFor();
    await page.getByText("Nothing found").waitFor();
    await until(async () => !(await page.evaluate(() => location.hash)).includes(before[0]), "something else opened");
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await until(async () => await list(page).locator("button.row").count() === 7, "all came back");
    assert.deepEqual(await list(page).locator("button.row").evaluateAll((rows) => rows.map((node) => node.dataset.key)), before);
    await until(async () => (await page.evaluate(() => location.hash)) === `#${before[0]}`, "what was open is open again");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a deleted map waits in Trash like a page", async () => {
    await MAKE.schema("Lost map");
    const { page, problems, context } = await onList(["Beside it"], { open: "Trash open" });
    await row(page, "Lost map").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await row(page, "Lost map").waitFor({ state: "detached" });
    await page.locator(".which").click();
    await page.getByRole("menuitem", { name: "Trash…" }).click();
    const trash = page.getByRole("dialog", { name: "Trash" });
    await trash.getByRole("button", { name: "Restore Lost map" }).click();
    await trash.getByText("Restored “Lost map”").waitFor();
    await trash.getByRole("button", { name: "Close Trash" }).click();
    await row(page, "Lost map").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a finger resting on a row chooses it and the next taps add; a drag down the left edge chooses what it passes", async () => {
    const { page, problems, context } = await onList(["Fi one", "Fi two", "Fi three"], { open: "Fi open", touch: true });
    const press = (name, type, ms) => row(page, name).evaluate(async (node, { type, ms }) => {
      const box = node.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, pointerId: 5, pointerType: type, isPrimary: true, clientX: box.left + 90, clientY: box.top + 20, button: 0 };
      node.dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 }));
      await new Promise((resolve) => setTimeout(resolve, ms));
      node.dispatchEvent(new PointerEvent("pointerup", at));
      node.dispatchEvent(new PointerEvent("click", { ...at, detail: 1 }));
    }, { type, ms });
    await press("Fi two", "touch", 600);
    assert.deepEqual(await chosen(page), ["Fi two"]);
    await press("Fi three", "touch", 30);
    assert.deepEqual(await chosen(page), ["Fi two", "Fi three"]);
    await page.keyboard.press("Escape");
    await press("Fi one", "pen", 600);
    assert.deepEqual(await chosen(page), ["Fi one"]);
    await page.keyboard.press("Escape");
    const from = await rect(row(page, "Fi one")), to = await rect(row(page, "Fi three"));
    await page.mouse.move(from.left + 8, from.top + 20);
    await page.mouse.down();
    await page.mouse.move(to.left + 8, to.top + 20, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual(await chosen(page), ["Fi one", "Fi two", "Fi three"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("300 rows are chosen, deleted and brought back without a wait", async () => {
    await app.kitty.request("/notes/notebooks", { title: "Many" });
    for (let index = 0; index < 300; index += 1) await makePage("Untitled heap");
    const { page, problems, context } = await onList(["Heap end"], { open: "Heap open" });
    await page.getByRole("searchbox", { name: "Search notes" }).fill("Untitled heap");
    await until(async () => await list(page).locator("button.row").count() === 300, "300 rows", 30);
    await list(page).locator("button.row").first().focus();
    const drawn = await page.evaluate(async () => {
      const start = performance.now();
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      return performance.now() - start;
    });
    assert.ok(drawn < 2000, `choosing 300 took ${drawn} ms`);
    const start = Date.now();
    await page.keyboard.press("Delete");
    await page.getByText("300 notes are in Trash").waitFor();
    const gone = Date.now() - start;
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await until(async () => await list(page).locator("button.row").count() === 300, "all came back", 30);
    console.log(`# 300 rows: chosen ${Math.round(drawn)} ms, in Trash ${gone} ms, back ${Date.now() - start - gone} ms`);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the list folded away", () => {
  test("one press or ] folds it, opening keeps it folded, the open one's name brings it back, and a reload remembers", async () => {
    const { page, problems, context } = await onList(["Fold one", "Fold two"], { open: "Fold open" });
    const second = (await app.kitty.request("/notes")).pages.find((one) => one.title === "Fold two").id;
    const head = page.locator(".page-head");
    await head.getByRole("button", { name: "Hide the list of notes" }).click();
    await list(page).waitFor({ state: "hidden" });
    const stage = await rect(page.locator(".place > .open")), pane = await rect(page.locator("div.place"));
    assert.ok(Math.abs(stage.width - pane.width) <= 1, "the page did not take the room");
    await page.reload();
    await head.getByRole("button", { name: "Fold open", exact: true }).waitFor();
    assert.equal(await list(page).isVisible(), false);
    await page.evaluate((id) => { location.hash = `#notes/${id}`; }, second);
    await head.getByRole("button", { name: "Fold two", exact: true }).waitFor();
    assert.equal(await list(page).isVisible(), false, "opening a note unfolded the list");
    await head.getByRole("button", { name: "Fold two", exact: true }).click();
    await list(page).waitFor();
    await head.getByRole("button", { name: "Hide the list of notes" }).focus();
    await page.keyboard.press("]");
    await list(page).waitFor({ state: "hidden" });
    await page.keyboard.press("]");
    await list(page).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Goals has the same handle", async () => {
    const { page, problems, context } = await app.open("goals", { viewport: DESKTOP });
    const goals = page.getByRole("navigation", { name: "Your goals" });
    await goals.waitFor();
    await page.getByRole("button", { name: "Hide the list of goals" }).click();
    await goals.waitFor({ state: "hidden" });
    await page.keyboard.press("]");
    await goals.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("full screen", () => {
  const on = (page) => page.waitForFunction(() => document.documentElement.hasAttribute("data-panel-fullscreen") && document.fullscreenElement === document.documentElement);
  const off = (page) => page.waitForFunction(() => !document.documentElement.hasAttribute("data-panel-fullscreen") && !document.fullscreenElement);
  /** Only what is open is on screen, edge to edge. */
  const alone = async (page, what) => {
    const box = await rect(page.locator(".place > .open")), [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
    assert.deepEqual([box.left, box.top, box.width, box.height], [0, 0, width, height], what);
    for (const gone of [page.getByRole("navigation", { name: "Places" }), list(page), page.locator(".page-head")]) assert.equal(await gone.isVisible(), false, `${what}: more than the page is there`);
  };
  for (const [kind, name] of [["notes", "a text page"], ["quick-notes", "a quick note"], ["sheets", "a sheet"], ["schema", "a map"], ["documents", "a document"]]) {
    test(`${name}: the button in the header, the same one in the corner, Ctrl F and Escape`, async () => {
      const id = await MAKE[kind](`Whole ${kind}`);
      const { page, problems, context } = await app.open(`${kind}/${id}`, { viewport: DESKTOP });
      const enter = page.locator(".page-head").getByRole("button", { name: "Full screen", exact: true });
      const exit = page.getByRole("button", { name: "Exit full screen", exact: true });
      await enter.click();
      await on(page);
      await alone(page, name);
      const corner = await rect(exit);
      assert.ok(DESKTOP.width - corner.right < 30 && corner.top < 40, "the way out is not in the corner");
      await exit.click();
      await off(page);
      assert.equal(await enter.evaluate((node) => node === document.activeElement), true, "the focus did not go back");
      await page.keyboard.press("Control+f");
      await on(page);
      await page.keyboard.press("Escape");
      await off(page);
      // The grip at the top edge brings what the header had.
      await page.keyboard.press("Control+f");
      await on(page);
      await page.getByRole("button", { name: "Show page controls" }).click();
      await page.locator(".place > .open header").getByRole("button", { name: "New", exact: true }).waitFor();
      await page.keyboard.press("Control+f");
      await off(page);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("typing in a full screen page: letters stay letters, and one Escape leaves", async () => {
    const { page, problems, context } = await onList(["Type beside"], { open: "Type open" });
    const title = page.getByRole("textbox", { name: "Page title" });
    await title.click();
    await page.keyboard.press("Control+f");
    await on(page);
    await page.keyboard.press("End");
    await page.keyboard.type(" affable f");
    assert.equal(await title.inputValue(), "Type open affable f");
    await page.keyboard.press("Escape");
    await off(page);
    assert.equal(await title.evaluate((node) => node === document.activeElement), true, "the caret was lost");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a drawing: the button stands under the zoom, and it, Escape and Ctrl F leave after a stroke too", async () => {
    const { page, problems, context } = await onList(["Draw beside"], { open: "Draw open" });
    await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
    const canvas = page.getByLabel(/^Infinite drawing canvas/), zoom = page.getByRole("group", { name: "Zoom" });
    await canvas.waitFor();
    assert.equal(await page.locator(".page-head").getByRole("button", { name: "Full screen", exact: true }).count(), 0, "there are two buttons for it");
    const draw = async () => { await page.mouse.move(700, 400); await page.mouse.down(); await page.mouse.move(760, 440, { steps: 4 }); await page.mouse.up(); };
    const exits = [() => zoom.getByRole("button", { name: "Exit full screen", exact: true }).click(), () => page.keyboard.press("Escape"), () => page.keyboard.press("Control+f")];
    for (const leave of exits) {
      await zoom.getByRole("button", { name: "Full screen", exact: true }).click();
      await on(page);
      await alone(page, "a drawing");
      await page.getByRole("toolbar", { name: "Drawing tools" }).waitFor();
      await draw();
      await leave();
      await off(page);
    }
    // Small as it is, the drawing is never blown up.
    await zoom.getByRole("button", { name: "Fit to content" }).click();
    assert.equal((await zoom.getByRole("button", { name: /^Reset zoom/ }).textContent()).trim(), "100%");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("in, out and in again at once ends in full screen", async () => {
    const { page, problems, context } = await onList(["Quick beside"], { open: "Quick open" });
    await page.locator(".page-head").getByRole("button", { name: "Full screen", exact: true }).waitFor();
    for (let round = 0; round < 5; round += 1) {
      for (let press = 0; press < 3; press += 1) await page.keyboard.press("Control+f");
      await on(page);
      await page.waitForTimeout(150);
      await on(page);
      await page.keyboard.press("Control+f");
      await off(page);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("in the desktop app the window itself is asked for the screen, in the order of the presses", async () => {
    const asked = [];
    const { page, problems, context } = await onList(["Shell beside"], { open: "Shell open", setup: async (context) => {
      await context.route("**/api/desktop/command", (route) => { asked.push(route.request().postDataJSON().command); return route.fulfill({ json: { ok: true } }); });
    } });
    // What the shell marks its windows with (desktop/src/main.rs).
    await page.evaluate(() => { document.documentElement.dataset.window = "transparent"; });
    for (let press = 0; press < 3; press += 1) await page.keyboard.press("Control+f");
    await until(() => asked.length === 3, "the window was asked three times");
    assert.deepEqual(asked, ["fullscreen-on", "fullscreen-off", "fullscreen-on"]);
    assert.equal(await page.evaluate(() => document.fullscreenElement), null, "the engine's own full screen was used too");
    await page.keyboard.press("Escape");
    await until(() => asked.length === 4, "Escape gave it back");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("an open menu takes Escape first", async () => {
    const { page, problems, context } = await onList(["Menu beside"], { open: "Menu open" });
    await page.keyboard.press("Control+f");
    await on(page);
    await page.getByRole("button", { name: "Show page controls" }).click();
    await page.locator(".place > .open header").getByRole("button", { name: "More" }).click();
    await page.getByRole("menu", { name: "More" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu", { name: "More" }).waitFor({ state: "detached" });
    await on(page);
    await page.keyboard.press("Escape");
    await off(page);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

test("a phone starts at the list, without a handle, and chooses there", async () => {
  const { page, problems, context } = await onList(["Ph one"], { open: "Ph open", viewport: PHONE, touch: true, phone: true });
  await page.getByRole("button", { name: "All notes" }).click();
  await list(page).waitFor();
  assert.equal(await page.getByRole("button", { name: /the list of notes/ }).count(), 0);
  await row(page, "Ph one").click({ modifiers: ["Shift"] });
  await bar(page).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(problems, []);
  await context.close();
});
