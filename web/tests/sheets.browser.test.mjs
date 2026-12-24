// A sheet among the notes, over real data: a new one ready to type in, its menus, and a CSV brought in and out.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const menuItem = async (page, name) => {
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const nameField = (page) => page.getByRole("textbox", { name: "Sheet name" });
async function newSheet(page) {
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sheet", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Sheet name");
}
const firstColumn = (page) => page.locator("tbody tr:has([data-active-cell]), tbody tr:has(.value)").evaluateAll((rows) => rows.map((row) => { const cell = row.querySelector("td"); return cell.querySelector("input")?.value ?? cell.textContent.trim(); }));

test("a new sheet is named, then typed in; its rows move, go and stay after a reload", async () => {
  const { page, problems, context } = await app.open("sheets", { viewport: DESKTOP });
  await newSheet(page);
  // Its name is selected: typing replaces it, Enter goes to the first cell.
  await page.keyboard.type("Quiz grades");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Name, row 1");
  assert.equal((await firstColumn(page)).length, 4, "a new sheet has a few rows to write in");
  await page.keyboard.type("Quiz 1");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Quiz 2");
  await page.keyboard.press("Enter");
  await page.getByRole("navigation", { name: "Everything written" }).getByRole("button", { name: /^Quiz grades/ }).waitFor();
  await page.getByRole("button", { name: "Row", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Name, row 5");
  // A row's number opens what can be done with the row.
  await page.getByRole("button", { name: "Row 1 actions" }).click();
  await page.getByRole("menuitem", { name: "Move down" }).click();
  await page.waitForFunction(() => document.querySelector("tbody td")?.textContent.trim() === "Quiz 2");
  await page.getByRole("button", { name: "Row 1 actions" }).click();
  await page.getByRole("menuitem", { name: "Delete row" }).click();
  await page.waitForFunction(() => document.querySelectorAll("tbody .gutter").length === 4);
  assert.match(await page.evaluate(() => location.hash), /^#sheets\/\d+$/);
  await page.reload();
  await nameField(page).waitFor();
  assert.equal(await nameField(page).inputValue(), "Quiz grades");
  assert.equal((await firstColumn(page))[0], "Quiz 1");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a CSV comes in typed and goes out again; a column is renamed in the panel at the right", async () => {
  const { page, problems, context } = await app.open("sheets", { viewport: DESKTOP });
  await menuItem(page, "Import CSV or XLSX…");
  const dialog = page.getByRole("dialog", { name: "Import a sheet" });
  await dialog.getByLabel("File").setInputFiles({ name: "Problem log.csv", mimeType: "text/csv", buffer: Buffer.from("Problem,Score\nTwo dice,4\nBroken stick,3\n") });
  await dialog.getByRole("button", { name: "Import 2 rows" }).click();
  await page.waitForFunction(() => document.querySelector(".sheet-name")?.value === "Problem log");
  await page.getByRole("button", { name: "Score column actions" }).click();
  await page.getByRole("menuitem", { name: "Edit column…" }).click();
  const panel = page.getByRole("complementary", { name: "Column" });
  const grid = await rect(page.locator(".grid-scroll")), side = await rect(panel);
  assert.ok(grid.right <= side.left + 1, "the panel covers the grid");
  await panel.getByRole("textbox", { name: "Name" }).fill("Points");
  await panel.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Sort by Points" }).click();
  assert.equal(await page.locator("tbody td.number").first().innerText(), "3");
  const [download] = await Promise.all([page.waitForEvent("download"), menuItem(page, "Export CSV")]);
  assert.match(readFileSync(await download.path(), "utf8"), /^\uFEFF?Problem,Points\r?\nTwo dice,4\r?\nBroken stick,3/);
  assert.deepEqual(problems, []);
  await context.close();
});

test("on a phone a sheet scrolls inside itself, never the page", async () => {
  const { page, problems, context } = await app.open("sheets", { viewport: PHONE });
  await newSheet(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
  assert.deepEqual(problems, []);
  await context.close();
});
