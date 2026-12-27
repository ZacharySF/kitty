// rika!'s shared parts in a real browser on synthetic data (tests/controls-harness.html): the page
// header, the themed Select, the ⋯ menu, anchored popovers, quick-add and the edit drawer.
// Run from web/ with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/controls.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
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

async function harness(theme = "kitty") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript((id) => localStorage.setItem("kitty.theme", id), theme);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/controls-harness.html", base).href, { timeout: 60000 });
  await page.waitForFunction(() => window.controlsReady, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  return { page, problems, context };
}
const log = (page) => page.evaluate(() => window.controlsLog);
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());

describe("page header", () => {
  test("it shows what the page on screen puts there: a page taking another's place brings its own, and leaving empties it", async () => {
    const { page, problems, context } = await harness();
    const header = page.getByRole("region", { name: "Header" });
    const parts = async () => {
      await header.getByRole("button", { name: "More" }).click();
      const menu = (await page.getByRole("menuitem").allInnerTexts()).map((text) => text.trim());
      await page.keyboard.press("Escape");
      return { menu, tabs: await header.locator("[data-page-tabs] button").allInnerTexts(), actions: await header.locator(".button.primary").allInnerTexts() };
    };
    assert.deepEqual(await parts(), { menu: ["Import Decks"], tabs: ["Decks tab"], actions: ["New Decks"] });
    await page.getByRole("button", { name: "Swap the page" }).click();
    await header.getByRole("button", { name: "New Cards" }).waitFor();
    assert.deepEqual(await parts(), { menu: ["Import Cards"], tabs: ["Cards tab"], actions: ["New Cards"] });
    await page.getByRole("button", { name: "Swap the page" }).click();
    await header.getByRole("button", { name: "New Cards" }).waitFor({ state: "detached" });
    assert.equal(await header.locator("[data-page-tabs], .tools button").count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Select", () => {
  test("four or fewer choices are segments: one click switches, arrows move focus", async () => {
    const { page, problems, context } = await harness();
    const group = page.getByRole("group", { name: "Study mode" });
    await group.getByRole("button", { name: "Practice" }).click();
    assert.equal(await group.getByRole("button", { name: "Practice" }).getAttribute("aria-pressed"), "true");
    assert.equal(await group.getByRole("button", { name: "Scheduled" }).getAttribute("aria-pressed"), "false");
    // Choosing the current segment again keeps it chosen.
    await group.getByRole("button", { name: "Practice" }).click();
    assert.equal(await group.getByRole("button", { name: "Practice" }).getAttribute("aria-pressed"), "true");
    assert.deepEqual(await log(page), [["mode", "practice"]]);
    assert.match(await page.getByTestId("values").textContent(), /^practice\|/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("longer lists open the themed listbox: check on the current item, keyboard and type-ahead, Esc returns focus", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("combobox", { name: "Deck" });
    assert.match(await trigger.textContent(), /Biology/);
    await trigger.click();
    const list = page.getByRole("listbox", { name: "Deck" });
    await list.waitFor();
    const options = list.getByRole("option");
    assert.equal(await options.count(), 7);
    assert.equal(await list.getByRole("option", { name: /Biology/ }).getAttribute("aria-selected"), "true");
    assert.equal(await list.getByRole("option", { name: /Unassigned/ }).getAttribute("aria-disabled"), "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await list.waitFor({ state: "detached" });
    assert.match(await trigger.textContent(), /Organic chemistry/);
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true, "focus did not return to the trigger");
    // Type-ahead from the closed trigger.
    await page.keyboard.press("ArrowDown");
    await list.waitFor();
    await page.keyboard.type("ka");
    await page.keyboard.press("Enter");
    assert.match(await trigger.textContent(), /Kanji/);
    // Escape closes without choosing; a click outside closes too.
    await trigger.click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    assert.match(await trigger.textContent(), /Kanji/);
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true);
    await trigger.click();
    await list.waitFor();
    await page.mouse.click(1200, 820);
    await list.waitFor({ state: "detached" });
    assert.deepEqual(await log(page), [["deck", "chem"], ["deck", "kanji"]]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the searchable picker filters as you type, picks with Enter and offers to create from the query", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("combobox", { name: "Notebook" });
    assert.match(await trigger.textContent(), /Choose notebook/);
    await trigger.click();
    const search = page.getByRole("searchbox", { name: "Search Notebook" });
    await search.waitFor();
    assert.equal(await search.evaluate((node) => node === document.activeElement), true, "search is not focused");
    await page.keyboard.type("ha");
    const list = page.getByRole("listbox", { name: "Notebook" });
    assert.deepEqual(await list.getByRole("option").allTextContents().then((all) => all.map((text) => text.trim())), ["Hashing4", "Alphabet", "+New notebook “ha”"]);
    await page.keyboard.press("Enter");
    assert.match(await trigger.textContent(), /Hashing/);
    await trigger.click();
    await page.keyboard.type("zz");
    await page.keyboard.press("Enter");
    assert.deepEqual((await log(page)).at(-1), ["create", "zz"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a name longer than the list ends with an ellipsis, and what stands beside it stays in view", async () => {
    const { page, problems, context } = await harness();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole("combobox", { name: "Chapter" }).click();
      const [long, short] = await page.getByRole("option").evaluateAll((options) => options.map((node) => {
        const [name, hint] = [".label", ".hint"].map((part) => node.querySelector(part)), list = node.parentElement;
        return { whole: name.scrollWidth <= name.clientWidth, hint: hint.getBoundingClientRect().right <= list.getBoundingClientRect().right, sideways: list.scrollWidth > list.clientWidth };
      }));
      assert.deepEqual([long, short], [{ whole: false, hint: true, sideways: false }, { whole: true, hint: true, sideways: false }], `${width} pixels wide`);
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("time zones are a searchable picker with offsets", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("combobox", { name: "Time zone" });
    await trigger.click();
    await page.keyboard.type("tokyo");
    const option = page.getByRole("listbox", { name: "Time zone" }).getByRole("option", { name: /Asia\/Tokyo/ });
    assert.match(await option.textContent(), /GMT\+9/);
    await option.click();
    assert.match(await page.getByTestId("values").textContent(), /\|Asia\/Tokyo$/);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("overflow menu and popover", () => {
  test("⋯ is a keyboard menu that escapes a clipping ancestor and returns focus", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("button", { name: "More actions" });
    assert.equal(await trigger.getAttribute("aria-haspopup"), "menu");
    await trigger.click();
    const menu = page.getByRole("menu", { name: "More actions" });
    await menu.waitFor();
    const [anchor, panel] = [await box(trigger), await box(menu)];
    assert.ok(panel.top >= anchor.bottom, "menu is not below its trigger");
    assert.ok(panel.height > 100, "menu is clipped by its container");
    assert.equal(await menu.getByRole("menuitem", { name: "Import…" }).evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown"); // skips the disabled item
    assert.equal(await menu.getByRole("menuitem", { name: "Delete" }).evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await menu.waitFor({ state: "detached" });
    assert.deepEqual(await log(page), [["menu", "export"]]);
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true);
    await trigger.press("Enter");
    await menu.waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a popover anchors to its control, focuses its first field and stays open while a nested picker is used", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("button", { name: "Reminder" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Reminder" });
    await dialog.waitFor();
    const [anchor, panel] = [await box(trigger), await box(dialog)];
    assert.ok(Math.abs(panel.left - anchor.left) < 2 && panel.top >= anchor.bottom, "popover is not anchored below-start");
    assert.equal(await dialog.getByPlaceholder("tomorrow 9am").evaluate((node) => node === document.activeElement), true);
    await dialog.getByRole("combobox", { name: "Repeat" }).click();
    await page.getByRole("listbox", { name: "Repeat" }).getByRole("option", { name: "Weekly" }).click();
    assert.equal(await dialog.isVisible(), true, "choosing inside a nested picker closed the popover");
    assert.match(await dialog.getByRole("combobox", { name: "Repeat" }).textContent(), /Weekly/);
    await page.mouse.click(1200, 820);
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("adding and editing", () => {
  test("quick-add: the + opens one phrase field and up to two chips; Enter saves, Esc cancels", async () => {
    const { page, problems, context } = await harness();
    const trigger = page.getByRole("button", { name: "Add exam" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add exam" });
    await dialog.waitFor();
    const field = dialog.getByRole("textbox", { name: "Add exam" });
    assert.equal(await field.evaluate((node) => node === document.activeElement), true);
    assert.equal(await dialog.getByRole("textbox").count(), 1, "more than one text field");
    await page.keyboard.press("Enter");
    assert.equal(await dialog.isVisible(), true, "an empty phrase saved");
    await page.keyboard.type("Orgo quiz Fri 9am");
    await page.keyboard.press("Enter");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(await log(page), [["save", "Orgo quiz Fri 9am"]]);
    await trigger.click();
    assert.equal(await dialog.getByRole("textbox", { name: "Add exam" }).inputValue(), "", "the phrase was not cleared after saving");
    await page.keyboard.type("draft");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await trigger.evaluate((node) => node === document.activeElement), true);
    assert.equal((await log(page)).length, 1, "Escape saved");
    await trigger.click();
    await dialog.getByRole("button", { name: "More" }).click();
    assert.deepEqual((await log(page)).at(-1), ["more", "draft"]);
    await page.getByRole("dialog", { name: "Orgo quiz" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("edit drawer: a non-modal pane at the right edge; Esc closes and returns focus", async () => {
    const { page, problems, context } = await harness();
    const opener = page.getByRole("button", { name: "Open exam" });
    await opener.click();
    const drawer = page.getByRole("dialog", { name: "Orgo quiz" });
    await drawer.waitFor();
    assert.equal(await drawer.getAttribute("aria-modal"), "false");
    assert.equal(await drawer.getByRole("textbox").first().evaluate((node) => node === document.activeElement), true);
    const rect = await box(drawer);
    assert.ok(rect.right > 1260 && rect.width <= 420, "drawer is not on the right edge");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    assert.equal(await opener.evaluate((node) => node === document.activeElement), true);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
