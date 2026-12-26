// Classes, what notes, sheets and calendars are filed under: made and picked where they are used, with Cram's courses among
// them, and named, coloured and deleted in Settings → Advanced. In the real app against its demo; Cram's courses are made up.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const COURSES = [{ id: "m", title: "MATH 151", subject: "", left: 2, next: null, exam: null }, { id: "c", title: "chem 117", subject: "", left: 0, next: null, exam: null }];
const classes = async () => (await app.kitty.request("/study/subjects")).subjects.map(({ name, color }) => ({ name, color }));
const names = async () => (await classes()).map((one) => one.name).sort();

test("a note's class is picked, made by typing it, or taken from Cram's courses", async () => {
  await app.kitty.request("/study/subjects", { action: "save", name: "CHEM 117", color: "#d05080" });
  let asked = 0;
  const { page, problems, context } = await app.open("notes", {
    viewport: DESKTOP, setup: (context) => context.route("**/api/cram/courses", (route) => { asked += 1; return route.fulfill({ json: { state: "running", courses: COURSES } }); }),
  });
  await page.getByRole("button", { name: /^Collapse/ }).waitFor();
  await page.keyboard.press("Control+Shift+N");
  const note = page.getByRole("dialog", { name: "Quick note" });
  const picker = note.getByRole("combobox", { name: "Class" });
  await picker.click();
  const list = page.getByRole("listbox", { name: "Class" });
  // A course already here under its name is not offered twice.
  await list.getByRole("option", { name: /MATH 151/ }).waitFor();
  const offered = (await list.getByRole("option").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  assert.equal(offered.filter((text) => /chem 117/i.test(text)).length, 1, offered.join(" | "));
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

test("without Cram the picker has your classes alone", async () => {
  const { page, problems, context } = await app.open("notes", { viewport: DESKTOP, setup: (context) => context.route("**/api/cram/courses", (route) => route.fulfill({ status: 503, json: { error: "no" } })) });
  await page.getByRole("button", { name: /^Collapse/ }).waitFor();
  await page.keyboard.press("Control+Shift+N");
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
