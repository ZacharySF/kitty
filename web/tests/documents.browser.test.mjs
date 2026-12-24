import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const source = (page) => page.getByRole("textbox", { name: "Markdown source" });
/** The page a document is written on. */
const writing = (page) => page.getByRole("textbox", { name: "Document text" });
/** A row of the list of everything written. */
const row = (page, title) => page.getByRole("navigation", { name: "Everything written", includeHidden: true }).getByRole("button", { name: new RegExp(`^${title}`), includeHidden: true }).first();
async function menuItem(page, name, role = "menuitem") {
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole(role, { name, exact: true }).click();
}
async function newDocument(page, title, text) {
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Document", exact: true }).click();
  await writing(page).waitFor();
  const stored = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/documents" && response.request().method() === "POST");
  await page.getByRole("textbox", { name: "Document title" }).pressSequentially(title);
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await stored;
  await row(page, title).waitFor({ state: "attached" });
}

describe("documents", () => {
  test("a document saves itself, comes back after a reload and exports a PDF", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    await newDocument(page, "Lab notes", "First line");
    const second = page.waitForResponse((response) => /\/api\/documents\/\d+$/.test(new URL(response.url()).pathname) && response.request().method() === "POST");
    await page.keyboard.type(" and more");
    await page.keyboard.press("Control+s");
    await second;
    assert.equal(await writing(page).innerText(), "First line and more", "saving disturbed the typing");
    assert.match(await page.evaluate(() => location.hash), /^#documents\/\d+$/);
    await page.reload();
    await writing(page).getByText("First line and more").waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Document title" }).inputValue(), "Lab notes");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export PDF" }).click()]);
    assert.equal(download.suggestedFilename(), "Lab-notes.pdf");
    assert.equal(readFileSync(await download.path()).subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("marks typed at the start of a line become headings and lists, stored as Markdown; imported text joins the document", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    await newDocument(page, "Marked notes", "# Heat");
    await writing(page).getByRole("heading", { name: "Heat" }).waitFor();
    await page.keyboard.press("Enter");
    await page.keyboard.type("- first");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second");
    assert.deepEqual(await writing(page).locator("li").allInnerTexts(), ["first", "second"]);
    await menuItem(page, "Source", "menuitemradio");
    assert.match(await source(page).inputValue(), /^# Heat\n+- first\n- second\n*$/);
    await menuItem(page, "Import…");
    const panel = page.getByRole("complementary", { name: "Import" });
    await panel.getByRole("button", { name: "This document" }).click();
    await panel.getByRole("textbox", { name: "Text" }).fill("Pasted from the lab manual");
    await panel.getByRole("button", { name: "Import", exact: true }).click();
    await page.waitForFunction(() => /^# Heat[\s\S]*Pasted from the lab manual/.test(document.querySelector("textarea.plain")?.value ?? ""));
    await page.getByRole("textbox", { name: "Document title" }).click();
    assert.deepEqual(problems, []);
    await context.close();
  });

  /** Markdown with everything the editor does not draw, or draws in more than one way of writing it. */
  const TRICKY = [
    "# Orbital  notes ", "", "x_1 + y_2 = my_variable_name, 2 * 3 * 4 and a*b*c", "https://example.org/wiki/Angular_momentum_operator", "",
    "_slanted_, *leaning*, __heavy__, **bold**, ***both***, `a_b_c` and \\*not this\\*", "##   Steps", "1. first", "Some text.", "2. second", "3. third", "",
    "1. every", "1. one", "1. the same", "", "* star", "    * deep, four spaces in", "    + plus", "* star again", "-   wide", "", "- [ ] open", "- [x] done", "",
    "```python title=a", "def f(x):", "    return x_1 * x_2  # <b>&amp;</b>", "```", "", "> quoted", ">tight", "> ", "", "| a | b |", "| - | - |", "", "---", "Two spaces at the end  ", "\tA tab\u00a0and a hard space", "",
  ].join("\n");

  test("the text becomes a page and Markdown again without a byte changed", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    const samples = [TRICKY, "", "\n\n", "one", "one\n", "```\nnot closed\n  still code", "- a\n  - b\n    - c\n - d", "3. three\n4. four\n9. nine", "#\n# \n####### seven", "a\n```\n```\nb"];
    const wrong = await page.evaluate(async (samples) => {
      const { documentHTML, documentMarkdown } = await import("/src/lib/notesDocument.ts");
      return samples.map((text) => {
        const surface = document.createElement("div");
        surface.innerHTML = documentHTML(text);
        return [text, documentMarkdown(surface)];
      }).filter(([before, after]) => before !== after);
    }, samples);
    assert.deepEqual(wrong, []);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("editing one line of a document leaves every other line as it was written", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    const stored = async (id) => (await app.kitty.request(`/documents/${id}`)).content;
    const { notebooks } = await app.kitty.request("/notes");
    const { id } = await app.kitty.request("/documents", { title: "Tricky", content: TRICKY, format: "markdown", notebook_id: notebooks[0].id });
    const saves = (count) => page.waitForResponse((response) => new URL(response.url()).pathname === `/api/documents/${id}` && response.request().method() === "POST" && --count === 0);
    const edits = [
      { at: "Two spaces at the end", type: "!", from: "Two spaces at the end  ", to: "Two spaces at the end  !" },
      { at: "deep, four spaces in", type: " here", from: "    * deep, four spaces in", to: "    * deep, four spaces in here" },
      { at: "second", type: " step", from: "2. second", to: "2. second step" },
      { at: "return x_1 * x_2", type: " ok", from: "  # <b>&amp;</b>", to: "  # <b>&amp;</b> ok" },
      { at: "the same", type: "\nnew", from: "1. the same", to: "1. the same\n1. new" },
      { at: "third", type: "\nfourth", from: "3. third", to: "3. third\n4. fourth" },
      { at: "tight", type: " enough", from: ">tight", to: ">tight enough" },
    ];
    await page.evaluate((id) => (location.hash = `documents/${id}`), id);
    await writing(page).getByText("Two spaces at the end").waitFor();
    let expected = TRICKY;
    for (const { at, type, from, to } of edits) {
      const line = writing(page).locator("p, li, pre, blockquote").filter({ hasText: at }).last();
      await line.click();
      await line.evaluate((node) => { const range = document.createRange(); range.selectNodeContents(node); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); });
      const saved = saves(1);
      for (const part of type.split(/(\n)/)) await (part === "\n" ? page.keyboard.press("Enter") : page.keyboard.type(part));
      await page.keyboard.press("Control+s");
      await saved;
      assert.equal(expected.split(from).length, 2, `the test's own line is not unique: ${from}`);
      expected = expected.replace(from, to);
      for (let tries = 0; tries < 40 && await stored(id) !== expected; tries += 1) await page.waitForTimeout(50);
      assert.equal(await stored(id), expected, `after typing in “${at}”`);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Tab nests a list item and Shift + Tab takes it back; Enter in code stays in the code", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    await newDocument(page, "Nested notes", "- outer");
    await page.keyboard.press("Enter");
    await page.keyboard.type("inner");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second");
    await page.keyboard.press("Enter");
    await page.keyboard.type("last");
    await page.keyboard.press("Shift+Tab");
    await menuItem(page, "Source", "menuitemradio");
    assert.equal((await source(page).inputValue()).trimEnd(), "- outer\n  - inner\n  - second\n- last");
    await source(page).fill("Before\n```js\nlet a;\n```\nAfter");
    await menuItem(page, "Source", "menuitemradio");
    const code = writing(page).locator("pre");
    await code.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("let b;");
    await writing(page).getByText("Before").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Tab");
    await page.keyboard.type("x");
    await menuItem(page, "Source", "menuitemradio");
    assert.equal(await source(page).inputValue(), "Before\tx\n```js\nlet a;\nlet b;\n```\nAfter");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a save from another window is never overwritten without asking", async () => {
    const { page, problems, context } = await open("documents", { viewport: DESKTOP });
    await newDocument(page, "Shared notes", "mine");
    let refused = false;
    await context.route(/\/api\/documents\/\d+$/, (route) => {
      if (route.request().method() !== "POST" || refused) return route.continue();
      refused = true;
      return route.fulfill({ status: 409, json: { error: "Document changed in another window" } });
    });
    await writing(page).fill("mine, edited");
    await page.getByRole("alert").getByText("changed in another window").waitFor();
    assert.equal(await writing(page).innerText(), "mine, edited");
    await page.getByRole("button", { name: "Keep mine" }).click();
    await page.getByRole("alert").waitFor({ state: "detached" });
    await page.reload();
    await writing(page).getByText("mine, edited").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Delete moves the open document to Trash unasked, last words included, and Undo brings it back", async () => {
    const { page, problems, context } = await open("documents");
    page.on("dialog", (dialog) => { problems.push(`asked: ${dialog.message()}`); void dialog.dismiss(); });
    await newDocument(page, "Short lived", "First line");
    await page.keyboard.type(" and the last words");
    await menuItem(page, "Delete");
    await row(page, "Short lived").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await row(page, "Short lived").waitFor();
    await writing(page).getByText("First line and the last words").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone the page fits the width", async () => {
    const { page, problems, context } = await open("documents", { viewport: PHONE });
    await newDocument(page, "A rather long title for a page on a phone", "Words");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const text = await rect(writing(page));
    assert.ok(text.left >= 8 && text.right <= PHONE.width - 8 && text.width > 300);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("numbered source sits beside the preview; the separator drags, arrow-keys and remembers; source scroll drives the preview", async () => {
    const { page, problems, context } = await open("documents");
    await newDocument(page, "Cheat sheet", "First");
    await menuItem(page, "Source and preview", "menuitemradio");
    const source = page.getByRole("textbox", { name: "Markdown source" });
    const lines = Array.from({ length: 160 }, (_, i) => (i % 16 === 0 ? `## Section ${i / 16 + 1}` : `Line ${i + 1} of the cheat sheet.`));
    await source.fill(lines.join("\n"));
    const preview = page.getByRole("region", { name: "Document preview" });
    await page.waitForFunction(() => document.querySelector('[aria-label="Document preview"]')?.textContent?.includes("Section 10"));

    const [left, right] = [await rect(source), await rect(preview)];
    assert.ok(right.left >= left.right - 1, `preview (${right.left}) does not sit right of the source (${left.right})`);
    assert.ok(Math.abs(right.bottom - left.bottom) < 2, `source and preview are not side by side (${left.bottom} vs ${right.bottom})`);
    const gutter = page.locator('[data-testid="line-numbers"]');
    const numbers = await gutter.locator("span").evaluateAll((nodes) => nodes.map((node) => node.textContent).filter(Boolean));
    assert.equal(numbers.length, 160, "line numbers do not match the source lines");
    assert.deepEqual([numbers[0], numbers.at(-1)], ["1", "160"]);

    const separator = page.getByRole("separator", { name: "Resize source and preview" });
    const value = async () => Number(await separator.getAttribute("aria-valuenow"));
    const start = await value();
    await separator.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.ok((await value()) > start, "ArrowRight did not widen the source");
    assert.ok((await rect(source)).width > left.width + 10, "source pane did not grow with the keyboard");
    const keyed = await value();
    const handle = await separator.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x - 220, handle.y + handle.height / 2, { steps: 6 });
    await page.mouse.up();
    const dragged = await value();
    assert.ok(dragged < keyed - 5, `dragging left did not shrink the source (${keyed} → ${dragged})`);
    assert.ok((await rect(source)).width < left.width, "source pane did not shrink with the drag");

    await source.evaluate((node) => { node.scrollTop = (node.scrollHeight - node.clientHeight) / 2; });
    await page.waitForFunction(() => {
      const pane = document.querySelector('[aria-label="Document preview"]');
      return pane && Math.abs(pane.scrollTop / (pane.scrollHeight - pane.clientHeight) - 0.5) < 0.05;
    });
    const offsets = await page.evaluate(() => [
      document.querySelector('[data-testid="line-numbers"]').scrollTop,
      document.querySelector('textarea[aria-label="Markdown source"]').scrollTop,
    ]);
    assert.ok(Math.abs(offsets[0] - offsets[1]) <= 1, `line numbers drifted from the source (${offsets})`);

    await page.reload();
    await writing(page).waitFor();
    await menuItem(page, "Source and preview", "menuitemradio");
    await separator.waitFor();
    assert.equal(await value(), dragged, "split ratio was not remembered");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
