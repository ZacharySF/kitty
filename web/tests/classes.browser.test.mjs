// Classes, what notes, sheets and calendars are filed under: made and picked where they are used, with Cram's courses among
// them, and named, coloured and deleted in Settings → Advanced. In the real app against its demo; Cram's courses are made up.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const course = (id, title) => ({ id, title, subject: "", left: 0, next: null, exam: null });
// Cram's titles are not unique: the same course may be there twice.
const COURSES = [course("m", "MATH 151"), course("c", "chem 117"), course("m2", "Math 151")];
/** Opened by its keys once the page has its own things on screen: before that the app takes none. */
async function quickNote(page) {
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).waitFor();
  await page.keyboard.press("Control+Shift+N");
}
const classes = async () => (await app.kitty.request("/study/subjects")).subjects.map(({ name, color }) => ({ name, color }));
const names = async () => (await classes()).map((one) => one.name).sort();

test("a note's class is picked, made by typing it, or taken from Cram's courses", async () => {
  await app.kitty.request("/study/subjects", { action: "save", name: "CHEM 117", color: "#d05080" });
  let asked = 0;
  const { page, problems, context } = await app.open("notes", {
    viewport: DESKTOP, setup: (context) => context.route("**/api/cram/courses", (route) => { asked += 1; return route.fulfill({ json: { state: "running", courses: COURSES } }); }),
  });
  await quickNote(page);
  const note = page.getByRole("dialog", { name: "Quick note" });
  const picker = note.getByRole("combobox", { name: "Class" });
  await picker.click();
  const list = page.getByRole("listbox", { name: "Class" });
  // A course already here under its name is not offered twice.
  await list.getByRole("option", { name: /MATH 151/ }).waitFor();
  const offered = (await list.getByRole("option").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  for (const name of [/chem 117/i, /math 151/i]) assert.equal(offered.filter((text) => name.test(text)).length, 1, offered.join(" | "));
  assert.ok(offered.includes("MATH 151 Cram"), offered.join(" | "));
  await list.getByRole("option", { name: /MATH 151/ }).click();
  await picker.getByText("MATH 151").waitFor();
  assert.ok((await names()).includes("MATH 151"), "the course did not become a class");
  await picker.click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Search Class");
  await page.keyboard.type("BIOL 111");
  await list.getByRole("option", { name: "Add “BIOL 111”" }).click();
  await picker.getByText("BIOL 111").waitFor();
  const made = await classes();
  const mine = made.find((one) => one.name === "BIOL 111");
  assert.ok(mine && made.filter((one) => one.color === mine.color).length === 1, "a new class takes a colour of its own");
  assert.equal(asked, 2, "Cram is asked once each time the list opens");
  assert.deepEqual(problems, []);
  await context.close();
});

test("a class that could not be made says why, until another is picked", async () => {
  await app.kitty.request("/study/subjects", { action: "save", name: "ARTS 104", color: "#4c9be8" });
  const { page, context } = await app.open("notes", { viewport: DESKTOP, setup: async (context) => {
    await context.route("**/api/cram/courses", (route) => route.fulfill({ json: { state: "running", courses: [course("p", "PHYS 206")] } }));
    await context.route("**/api/study/subjects", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 400, json: { error: "No room for another class." } }) : route.continue()));
  } });
  await quickNote(page);
  const note = page.getByRole("dialog", { name: "Quick note" }), picker = note.getByRole("combobox", { name: "Class" });
  await picker.click();
  await page.getByRole("option", { name: /PHYS 206/ }).click();
  await note.getByRole("alert").filter({ hasText: "No room for another class." }).waitFor();
  assert.match(await picker.innerText(), /No class/, "a class that was not made stands as the note's");
  await picker.click();
  await page.getByRole("option", { name: "ARTS 104" }).click();
  await note.getByRole("alert").waitFor({ state: "detached" });
  await context.close();
});

test("the notes list and a sheet know a class that was made after they opened", async () => {
  const { page, problems, context } = await app.open("notes", { viewport: DESKTOP, setup: (context) => context.route("**/api/cram/courses", (route) => route.fulfill({ json: { state: "missing", courses: [] } })) });
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Page/ }).click();
  const row = page.getByRole("navigation", { name: "Everything written" }).locator('[aria-current="page"]');
  await row.waitFor();
  await page.getByRole("combobox", { name: "Class" }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Search Class");
  await page.keyboard.type("GEOL 101");
  await page.getByRole("option", { name: "Add “GEOL 101”" }).click();
  await page.getByRole("combobox", { name: "Class" }).getByText("GEOL 101").waitFor();
  const { color } = (await classes()).find((one) => one.name === "GEOL 101");
  await page.waitForFunction((color) => {
    const swatch = Object.assign(document.createElement("i"), { style: `background: ${color}` });
    return document.querySelector('nav [aria-current="page"] .tone')?.style.background === swatch.style.background;
  }, color);
  // Made elsewhere (by Rika, in another window), then a sheet is opened here.
  await app.kitty.request("/study/subjects", { action: "save", name: "STAT 211", color: "#46b38a" });
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sheet", exact: true }).click();
  await page.getByRole("textbox", { name: "Sheet name" }).waitFor();
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /class/i }).click();
  await page.getByRole("complementary", { name: "Class" }).getByRole("combobox", { name: "Class" }).click();
  await page.getByRole("option", { name: "STAT 211" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("without Cram the picker has your classes alone", async () => {
  const { page, problems, context } = await app.open("notes", { viewport: DESKTOP, setup: (context) => context.route("**/api/cram/courses", (route) => route.fulfill({ status: 503, json: { error: "no" } })) });
  await quickNote(page);
  await page.getByRole("dialog", { name: "Quick note" }).getByRole("combobox", { name: "Class" }).click();
  await page.getByRole("option", { name: "CHEM 117" }).waitFor();
  assert.equal(await page.getByRole("option", { name: /Cram/ }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Settings names, colours and deletes a class; notes keep their words", async () => {
  await app.kitty.request("/study/subjects", { action: "save", name: "HIST 105", color: "#4c9be8" });
  const { page, problems, context } = await app.open("settings/advanced", { viewport: DESKTOP });
  page.on("dialog", (dialog) => void dialog.accept());
  const section = page.getByRole("region", { name: "Classes" });
  const name = section.getByRole("textbox", { name: "Name of HIST 105" });
  await name.fill("HIST 106");
  await page.keyboard.press("Enter");
  await section.getByRole("textbox", { name: "Name of HIST 106" }).waitFor();
  assert.ok((await names()).includes("HIST 106"));
  await section.getByLabel("Colour of HIST 106").evaluate((node) => { node.value = "#46b38a"; node.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForFunction(() => document.querySelector('[aria-label="Colour of HIST 106"]')?.value === "#46b38a");
  for (let tries = 0; (await classes()).find((one) => one.name === "HIST 106")?.color !== "#46b38a"; tries += 1) {
    assert.ok(tries < 40, "the colour was not saved");
    await page.waitForTimeout(100);
  }
  await section.getByRole("button", { name: "Delete HIST 106" }).click();
  await section.getByRole("textbox", { name: "Name of HIST 106" }).waitFor({ state: "detached" });
  assert.ok(!(await names()).includes("HIST 106"));
  // A name that is refused goes back to the one that stands, with why.
  const other = section.getByRole("textbox", { name: "Name of CHEM 117" });
  await other.fill("  ");
  await page.keyboard.press("Enter");
  await section.getByRole("alert").waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-label="Name of CHEM 117"]').value === "CHEM 117");
  assert.deepEqual(problems, []);
  await context.close();
});
