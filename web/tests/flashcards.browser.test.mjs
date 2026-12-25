// Flashcards in the real app: making decks and cards, finding them, a round of review from the keyboard, the charts.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { PHONE, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

/** Flashcards, open; `done()` closes it once nothing went wrong on the page. */
async function flashcards(options) {
  const { page, problems, context } = await app.open("flashcards", options);
  page.setDefaultTimeout(40_000);
  page.setDefaultNavigationTimeout(90_000);
  await tabs(page).waitFor({ timeout: 90_000 });
  return { page, done: async () => { assert.deepEqual(problems, []); await context.close(); } };
}
const tabs = (page) => page.getByRole("navigation", { name: "Flashcards" });
const cards = (page) => page.getByRole("list", { name: "Cards" }).getByRole("listitem");
const heading = (page, name) => page.getByRole("heading", { level: 1, name, exact: true });
const newCard = (page) => page.getByRole("dialog", { name: "Quick add card" });
const primary = (page) => page.getByRole("button", { name: /^Review( \d+)?$/ });
const menu = async (page, item) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menu").getByText(item, { exact: true }).click();
};

/** A deck of Basic cards, made through the API. */
async function seed(name, faces) {
  const { types } = await app.kitty.request("/flashcards");
  const type = types.find((item) => item.kind === "basic");
  const { deck } = await app.kitty.request("/flashcards/deck", { name, settings: {} });
  for (const [front, back] of faces) await app.kitty.request("/flashcards/note", { deck_id: deck.id, type_id: type.id, fields: { Front: front, Back: back }, tags: [] });
  return deck.id;
}
async function gradeOne(deck_id, rating) {
  const { card } = await app.kitty.request("/flashcards/review", { deck_id, search: "", mode: "regular" });
  await app.kitty.request("/flashcards/reveal", { token: card.token });
  await app.kitty.request("/flashcards/grade", { token: card.token, rating, duration_ms: 5000 });
}
const fronts = async (id) => (await app.kitty.request(`/flashcards/fronts?deck_id=${id}`)).fronts.sort();
const history = async () => (await app.kitty.request("/flashcards/history")).reviews;
/** Opens deck `name` from its card, then starts its round. */
async function review(name, options) {
  const opened = await flashcards(options);
  await opened.page.getByRole("button", { name: new RegExp(`^${name}, \\d+ due$`) }).click();
  await heading(opened.page, name).waitFor();
  await primary(opened.page).click();
  await opened.page.locator("[data-review-card]").waitFor();
  return opened;
}
const left = (page, count) => page.locator("[data-left]", { hasText: new RegExp(`^${count} left$`) }).waitFor();

describe("decks and cards", () => {
  // First, while the demo's collection is still empty.
  test("from nothing: a new deck opens, and its first cards are typed one after another", async () => {
    const { page, done } = await flashcards();
    await page.getByRole("heading", { name: "No cards yet" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Review", exact: true }).isDisabled(), true, "a review can start with nothing due");
    await page.getByRole("button", { name: "New deck" }).click();
    await page.getByRole("dialog", { name: "New deck" }).getByRole("textbox", { name: "Name" }).fill("Capitals");
    await page.keyboard.press("Enter");
    await heading(page, "Capitals").waitFor();
    await page.keyboard.press("n");
    const dialog = newCard(page);
    await dialog.getByRole("combobox", { name: "Deck" }).filter({ hasText: "Capitals" }).waitFor();
    for (const [front, back] of [["Capital of Peru?", "Lima"], ["Capital of Chile?", "Santiago"]]) {
      await page.keyboard.type(front);
      await page.keyboard.press("Enter");
      await page.keyboard.type(back);
      await page.keyboard.press("Enter");
      await dialog.getByText("Added to Capitals.").waitFor();
    }
    // A front already in the deck needs a second Enter.
    await page.keyboard.type("capital of  PERU?");
    await dialog.getByText(/already in this deck/).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await cards(page).nth(1).waitFor();
    await page.getByRole("button", { name: "Review 2" }).waitFor();
    await done();
  });

  test("a deck's card shows what is due and how much is known; opening it lists its cards under its path", async () => {
    const id = await seed("Physics::Circuits", [["Ohm's law", "V = IR"], ["Unit of charge", "The coulomb"], ["RC time constant", "\\(RC\\)"]]);
    await gradeOne(id, 4);
    const { page, done } = await flashcards();
    const deck = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Physics › Circuits, 2 due" }) });
    await deck.getByText("1 of 3 known").waitFor();
    await deck.getByText("Circuits", { exact: true }).click();
    await heading(page, "Circuits").waitFor();
    await cards(page).nth(2).waitFor();
    assert.equal(await tabs(page).count(), 0, "the tabs stay beside an open deck's path");
    await page.getByRole("button", { name: "Physics", exact: true }).click();
    await heading(page, "Physics").waitFor();
    await page.getByRole("button", { name: "Flashcards", exact: true }).last().click();
    await tabs(page).waitFor();
    await done();
  });

  test("a deck is archived from its ⋯, and comes back from the archived ones", async () => {
    await seed("Old deck", [["One?", "1"]]);
    const { page, done } = await flashcards();
    const deck = page.getByRole("button", { name: /^Old deck, / });
    await deck.focus();
    await page.getByRole("button", { name: "Old deck actions" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await deck.waitFor({ state: "detached" });
    await menu(page, "Show archived decks");
    await deck.focus();
    await page.getByRole("button", { name: "Old deck actions" }).click();
    await page.getByRole("menuitem", { name: "Restore" }).click();
    await page.getByRole("button", { name: "Old deck, 1 due" }).waitFor();
    await done();
  });

  test("Cards: search as you type, one deck at a time, open, edit, suspend and delete", async () => {
    const id = await seed("Cities", [["Capital of Kenya?", "Nairobi"], ["Capital of Japan?", "Tokyo"], ["Capital of Spain?", "Madrid"]]);
    await gradeOne(id, 4);
    const { page, done } = await flashcards();
    await tabs(page).getByRole("button", { name: "Cards" }).click();
    await page.getByRole("combobox", { name: "Deck" }).click();
    await page.getByRole("searchbox", { name: "Search Deck" }).fill("citi");
    await page.getByRole("option", { name: "Cities" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cards"] li').length === 3);
    const search = page.getByRole("searchbox", { name: "Search cards" });
    await search.fill("Japan");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cards"] li').length === 1);
    await search.fill("");
    await cards(page).nth(2).waitFor();
    // The reviewed card knows its recall; the open one is the same card after it is edited.
    await cards(page).filter({ hasText: /\d+ days/ }).getByRole("button").click();
    const detail = page.getByRole("region", { name: "Card details" });
    assert.match(await detail.getByRole("meter", { name: "Recall now" }).getAttribute("aria-valuenow"), /^(9\d|100)$/);
    assert.match(await detail.getByRole("list", { name: "Last reviews" }).getByRole("listitem").first().getAttribute("aria-label"), /Easy/);
    await detail.getByRole("button", { name: "Edit" }).click();
    const editor = page.getByRole("form", { name: "Edit card" });
    await editor.getByRole("textbox", { name: "Back" }).fill("Edited here");
    await editor.getByRole("button", { name: "Save" }).click();
    await detail.getByText("Edited here").waitFor();
    await detail.getByRole("button", { name: "Card actions" }).click();
    await page.getByRole("menuitem", { name: "Suspend" }).click();
    await detail.getByText("Suspended").waitFor();
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
    page.once("dialog", (dialog) => dialog.accept());
    await cards(page).filter({ hasText: "Spain" }).getByRole("button").click();
    await detail.getByRole("button", { name: "Card actions" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cards"] li').length === 2);
    assert.equal((await fronts(id)).includes("Capital of Spain?"), false);
    await done();
  });

  test("Delete says how many cards go when a note made several", async () => {
    const { types } = await app.kitty.request("/flashcards");
    const cloze = types.find((item) => item.kind === "cloze");
    const { deck } = await app.kitty.request("/flashcards/deck", { name: "Organs", settings: {} });
    await app.kitty.request("/flashcards/note", { deck_id: deck.id, type_id: cloze.id, fields: { ...Object.fromEntries(cloze.fields.map((field) => [field, ""])), [cloze.fields[0]]: "The {{c1::heart}} feeds the {{c2::brain}}" }, tags: [] });
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Organs, / }).click();
    await cards(page).nth(1).getByRole("button").click();
    let asked = "";
    page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
    await page.getByRole("button", { name: "Card actions" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.waitForTimeout(200);
    assert.match(asked, /2 cards/);
    assert.equal(await cards(page).count(), 2);
    await done();
  });

  test("a card being written is not thrown away by a click or a search in the list", async () => {
    await seed("Rivers", [["Longest river?", "Nile"], ["River in Paris?", "Seine"]]);
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Rivers, / }).click();
    await cards(page).filter({ hasText: "Paris" }).getByRole("button").click();
    await page.getByRole("region", { name: "Card details" }).getByRole("button", { name: "Edit" }).click();
    const editor = page.getByRole("form", { name: "Edit card" }), back = editor.getByRole("textbox", { name: "Back" });
    await back.fill("The Seine, from Burgundy to the Channel");
    let asked = 0;
    page.on("dialog", (dialog) => { asked += 1; void dialog.dismiss(); });
    await page.getByRole("searchbox", { name: "Search cards" }).fill("Longest");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cards"] li').length === 1);
    assert.equal(await back.inputValue(), "The Seine, from Burgundy to the Channel", "searching closed the editor");
    await cards(page).first().getByRole("button").click();
    assert.equal(asked, 1, "it did not ask before leaving the edit");
    assert.equal(await back.inputValue(), "The Seine, from Burgundy to the Channel");
    await page.getByRole("link", { name: "Goals", exact: true }).click();
    assert.equal(asked, 2, "leaving the page did not ask");
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.waitFor({ state: "detached" });
    await done();
  });

  test("a cloze card is written with every field of its type", async () => {
    const id = await seed("Cells", [["Seed", "x"]]);
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Cells, / }).click();
    await menu(page, "Cloze or custom card");
    const editor = page.getByRole("form", { name: "New card" });
    await editor.getByRole("textbox", { name: "Text" }).fill("The powerhouse is the {{c1::mitochondrion}}.");
    await page.keyboard.press("Control+Enter");
    await editor.waitFor({ state: "detached" });
    await cards(page).nth(1).waitFor();
    assert.equal((await fronts(id)).length, 2);
    await done();
  });

  test("Ctrl K 'New card' works from another page, for the deck last used; N in a field is a letter", async () => {
    await seed("Elsewhere", [["Seed", "x"]]);
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Elsewhere, / }).click();
    const search = page.getByRole("searchbox", { name: "Search cards" });
    await search.click();
    await page.keyboard.press("n");
    assert.equal(await search.inputValue(), "n");
    assert.equal(await newCard(page).count(), 0, "N opened the dialog while typing");
    await page.evaluate(() => { location.hash = "#calendar"; });
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox").fill("new card");
    await page.getByRole("option", { name: /New card/ }).first().click();
    await newCard(page).getByRole("combobox", { name: "Deck" }).filter({ hasText: "Elsewhere" }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#calendar");
    await page.keyboard.press("Control+Enter");
    await newCard(page).getByText("Write the front (question) first.").waitFor();
    await done();
  });

  test("a table is imported into the chosen deck", async () => {
    const id = await seed("Imported", [["Seed", "x"]]);
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Imported, / }).click();
    await menu(page, "Import…");
    const dialog = page.getByRole("dialog", { name: "Import cards" });
    await dialog.getByRole("button", { name: "CSV" }).click();
    await dialog.locator('input[type="file"]').setInputFiles({ name: "cards.csv", mimeType: "text/csv", buffer: Buffer.from("Uno,One,\nDos,Two,\n") });
    await page.getByText(/^Imported 2 notes\./).waitFor();
    assert.deepEqual(await fronts(id), ["Dos", "Seed", "Uno"]);
    await done();
  });
});

describe("a round", () => {
  test("Space turns the card, 1–4 grade it, undo takes it back, Escape leaves", async () => {
    await seed("Round deck", [["Capital of Peru?", "Lima"], ["Capital of Chile?", "Santiago"], ["Capital of Cuba?", "Havana"]]);
    const { page, done } = await review("Round deck");
    await left(page, 3);
    const keys = page.getByRole("group", { name: "Grade" }).getByRole("button");
    assert.equal(await keys.count(), 1, "grades show before the answer");
    await page.keyboard.press("2");
    await page.keyboard.press("Space");
    await keys.nth(3).waitFor();
    const labels = (await keys.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    assert.deepEqual(labels.map((text) => text.replace(/ \d+[mhd]$/, "")), ["Again 1", "Hard 2", "Good 3", "Easy 4"]);
    for (const text of labels) assert.match(text, / \d+[mhd]$/, "a grade does not say when the card comes back");
    const shown = await page.locator("[data-review-card] .face.back").innerText();
    await page.keyboard.press("4");
    await left(page, 2);
    assert.equal((await history())[0].rating, 4);
    await page.getByRole("button", { name: "Undo last review" }).click();
    await left(page, 3);
    assert.ok((await history())[0].undone, "the grade still stands");
    // The same card again; Space twice turns it and grades it Good.
    await page.keyboard.press("Space");
    await keys.nth(3).waitFor();
    assert.equal(await page.locator("[data-review-card] .face.back").innerText(), shown);
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Grade"] button').length === 1);
    assert.equal((await history())[0].rating, 3);
    await page.keyboard.press("Escape");
    await heading(page, "Round deck").waitFor();
    await done();
  });

  test("a turned card is dragged towards its grade", async () => {
    await seed("Swipe deck", [["Capital of Peru?", "Lima"], ["Capital of Chile?", "Santiago"]]);
    const { page, done } = await review("Swipe deck", { viewport: PHONE, touch: true });
    const card = page.locator("[data-review-card]");
    await card.click();
    await page.getByRole("button", { name: /^Good/ }).waitFor();
    const box = await card.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 150, y + 8, { steps: 8 });
    await card.getByText("Again").waitFor();
    await page.mouse.up();
    await page.getByRole("button", { name: /^Show answer/ }).waitFor();
    assert.equal((await history())[0].rating, 1);
    await done();
  });

  test("the card is edited where it is, and the round goes on", async () => {
    await seed("Edit deck", [["Capital of Peru?", "Lina"]]);
    const { page, done } = await review("Edit deck");
    await page.getByRole("button", { name: "Edit card" }).click();
    const editor = page.getByRole("form", { name: "Edit card" });
    await editor.getByRole("textbox", { name: "Back" }).fill("Lima");
    await editor.getByRole("button", { name: "Save" }).click();
    await page.locator("[data-review-card]").waitFor();
    await page.keyboard.press("Space");
    await page.locator("[data-review-card]").getByText("Lima").waitFor();
    await page.keyboard.press("4");
    await page.getByRole("heading", { name: "Round done" }).waitFor();
    await done();
  });

  test("practice leaves the schedule alone, and an unfinished one goes on after a reload", async () => {
    const id = await seed("Practice deck", [["Capital of Peru?", "Lima"], ["Capital of Chile?", "Santiago"]]);
    const { page, done } = await flashcards();
    await page.getByRole("button", { name: /^Practice deck, / }).click();
    await menu(page, "Practice…");
    await page.getByRole("dialog", { name: "Practice" }).getByRole("checkbox", { name: "Type the answer" }).check();
    await page.getByRole("dialog", { name: "Practice" }).getByRole("button", { name: "Start" }).click();
    await left(page, 2);
    // The answer is typed straight away, and Enter turns the card.
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Your answer");
    await page.keyboard.type("Lima");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /^Good/ }).waitFor();
    await page.keyboard.press("3");
    await left(page, 1);
    await page.reload();
    await tabs(page).waitFor();
    await menu(page, "Resume practice");
    await left(page, 1);
    assert.equal((await app.kitty.request("/flashcards")).decks.find((deck) => deck.id === id).new, 2, "practice counted as reviews");
    await done();
  });
});

describe("stats", () => {
  test("what is coming, how well it sticks and the review calendar, for the chosen deck", async () => {
    const id = await seed("Stats deck", [["Sun?", "Star"], ["Moon?", "Satellite"], ["Mars?", "Planet"]]);
    await gradeOne(id, 4);
    await gradeOne(id, 1);
    const { page, done } = await flashcards();
    await tabs(page).getByRole("button", { name: "Stats" }).click();
    await page.getByRole("combobox", { name: "Deck" }).click();
    await page.getByRole("searchbox", { name: "Search Deck" }).fill("stats");
    await page.getByRole("option", { name: "Stats deck" }).click();
    await page.getByRole("img", { name: /^2 reviews in 26 weeks, 1-day streak$/ }).waitFor();
    assert.match(await page.getByRole("region", { name: "Coming up" }).getByRole("img").getAttribute("aria-label"), /^1 card due today/);
    assert.match(await page.getByRole("region", { name: "How well it sticks" }).getByRole("img").getAttribute("aria-label"), /recalled \d\d% .* the aim is 90%/);
    await done();
  });
});
