// Study → Notes as a notebook per class, in a real browser against the disposable synthetic
// backend (`kitty-web --demo`). Pages, sheets and exams are fixed synthetic answers; quick
// notes are saved by the real server.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium (see home.browser.test.mjs).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

let kitty;
let server;
let browser;
let base;
let subjects;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  for (const name of ["Synthetic chemistry", "Synthetic calculus"])
    await kitty.request("/study/subjects", { action: "save", name, color: "#7c6fdb" });
  subjects = (await kitty.request("/study")).subjects;
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

const day = (offset) => { const at = new Date(); at.setDate(at.getDate() + offset); return at.toLocaleDateString("sv"); };
const stamp = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString();

async function open(viewport = { width: 1568, height: 942 }) {
  const [first, second] = subjects;
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, {});
  const pages = [
    { id: 901, title: "Synthetic lecture page", updated_at: stamp(-1), subject_id: first.id },
    { id: 902, title: "Loose synthetic page", updated_at: stamp(-2), subject_id: null },
  ];
  const sheets = [{ id: 951, title: "Synthetic formula sheet", subject_id: first.id, updated_at: stamp(-3) }];
  await context.route("**/api/notes", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { notebooks: [{ id: 1 }], pages } }) : route.continue()));
  await context.route("**/api/sheets", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { sheets } }) : route.continue()));
  // The exam list GET /study returns, with one synthetic exam 5 days out for the first class.
  await context.route("**/api/study", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.exams = [{ id: 77, revision: 1, title: "Synthetic midterm", subject_id: first.id, exam_date: day(5) },
      { id: 78, revision: 1, title: "Past quiz", subject_id: second?.id ?? first.id, exam_date: day(-3) }];
    await route.fulfill({ response, json: body });
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#study", base).href);
  // Study's own tab switch (the shell may render it as a "Study tools" navigation).
  const tools = page.getByRole("navigation", { name: "Study tools" });
  const tabs = (await tools.count()) ? tools : page.locator("main");
  await tabs.getByRole("button", { name: "Notes", exact: true }).last().click();
  const notes = page.getByRole("region", { name: "Class notes" });
  await notes.getByRole("list", { name: "Notebooks" }).waitFor();
  return { page, context, problems, notes, first };
}

describe("study notes notebooks", () => {
  test("a cover per class shows counts and its exam countdown; opening one lists its pages and quick notes", async () => {
    const { page, context, problems, notes, first } = await open();
    const covers = notes.getByRole("list", { name: "Notebooks" }).getByRole("button");
    assert.equal(await covers.count(), subjects.length + 1, "one cover per class plus loose notes");
    const cover = notes.getByRole("button", { name: new RegExp(`^${first.name}: 1 page, \\d+ quick notes?, Synthetic midterm in 5 days$`) });
    await cover.waitFor();
    assert.match(await cover.innerText(), /5d/);
    assert.match(await cover.innerText(), /1 sheet/);
    assert.equal(await notes.getByText("Past quiz").count(), 0, "a past exam is not counted down");
    await notes.getByRole("button", { name: /^No class: 1 page/ }).waitFor();
    await notes.getByRole("heading", { name: "Recently edited" }).waitFor();

    await cover.click();
    await notes.getByRole("heading", { name: first.name, level: 2 }).waitFor();
    const pagesList = notes.getByRole("region", { name: "Pages" });
    await pagesList.getByRole("link", { name: "Synthetic lecture page" }).waitFor();
    await pagesList.getByRole("link", { name: "Synthetic formula sheet" }).waitFor();
    assert.equal(await pagesList.getByRole("link", { name: "Loose synthetic page" }).count(), 0);

    // Quick capture: one field, Enter saves under the open class.
    const field = notes.getByRole("textbox", { name: "Quick note" });
    assert.equal(await field.getAttribute("placeholder"), `Quick note for ${first.name}`);
    await field.fill("Synthetic capture for the class");
    await field.press("Enter");
    await notes.getByRole("region", { name: "Quick notes" }).getByRole("button", { name: "Synthetic capture for the class" }).waitFor();
    assert.equal(await field.inputValue(), "");
    const saved = (await kitty.request(`/quick-notes?subject_id=${first.id}`)).notes;
    assert.ok(saved.some((note) => note.body === "Synthetic capture for the class"), "the quick note was filed under the class");

    // New page is on the open notebook; Escape goes back to the covers.
    await notes.getByRole("button", { name: "New page", exact: true }).waitFor();
    await notes.getByRole("button", { name: "All notebooks" }).focus();
    await page.keyboard.press("Escape");
    await notes.getByRole("list", { name: "Notebooks" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("covers fit a 390px phone without sideways scroll", async () => {
    const { page, context, notes } = await open({ width: 390, height: 844 });
    await notes.getByRole("textbox", { name: "Quick note" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await context.close();
  });
});
