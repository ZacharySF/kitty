// Study → Notes in the real app over the synthetic demo workspace (app.mjs): the chosen class's pages, sheets and quick
// notes. Pages and sheets are fixed synthetic answers.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, startApp } from "./app.mjs";

let app;
let subjects;
before(async () => {
  app = await startApp();
  for (const name of ["Synthetic chemistry", "Synthetic calculus"]) await app.kitty.request("/study/subjects", { action: "save", name, color: "#7c6fdb" });
  subjects = (await app.kitty.request("/study")).subjects;
});
after(() => app?.stop());

const stamp = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString();
async function open(viewport = DESKTOP) {
  const [first] = subjects;
  const pages = [
    { id: 901, title: "Synthetic lecture page", updated_at: stamp(-1), subject_id: first.id },
    { id: 902, title: "Loose synthetic page", updated_at: stamp(-2), subject_id: null },
  ];
  const sheets = [{ id: 951, title: "Synthetic formula sheet", subject_id: first.id, updated_at: stamp(-3) }];
  const opened = await app.open("study", { viewport, setup: async (context) => {
    await context.route("**/api/notes", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { notebooks: [{ id: 1 }], pages } }) : route.continue()));
    await context.route("**/api/sheets", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { sheets } }) : route.continue()));
  } });
  await opened.page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Notes", exact: true }).click();
  const notes = opened.page.getByRole("region", { name: "Class notes" });
  await notes.getByRole("list", { name: "Notes" }).waitFor();
  return { ...opened, notes, first };
}

test("a class shows only its pages, sheets and quick notes, each leading to itself in Notes; a new note belongs to it", async () => {
  await app.kitty.request("/quick-notes/create", { body: "Synthetic capture\nwith more", tint: "rose", subject_id: subjects[0].id });
  const { page, context, problems, notes, first } = await open();
  await notes.getByRole("link", { name: /Loose synthetic page/ }).waitFor();
  await page.getByRole("combobox", { name: "Class", exact: true }).click();
  await page.getByRole("option", { name: first.name }).click();
  await notes.getByRole("link", { name: /Loose synthetic page/ }).waitFor({ state: "detached" });
  const href = (name) => notes.getByRole("link", { name }).getAttribute("href");
  assert.equal(await href(/Synthetic lecture page/), "#notes/901");
  assert.equal(await href(/Synthetic formula sheet/), "#sheets/951");
  assert.match(await href(/Synthetic capture/), /^#quick-notes\/\d+$/);

  await page.route("**/api/notes/pages", (route) => route.fulfill({ status: 500, json: { error: "not in this test" } }));
  for (const make of [() => page.getByRole("button", { name: "New note", exact: true }).click(), () => page.keyboard.press("Control+n")]) {
    const asked = page.waitForRequest((request) => request.url().endsWith("/api/notes/pages") && request.method() === "POST");
    await make();
    assert.equal((await asked).postDataJSON().subject_id, first.id);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("the notes fit a phone", async () => {
  const { page, context } = await open(PHONE);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await context.close();
});
