// Win + N's quick note (`kitty-workspace --quick-note`): the standalone `#quick-note` page, its latest-notes list
// and the ways it saves and closes. The window's own side-docked geometry is niri's, checked in the real-window run.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());
afterEach(async () => {
  for (const note of (await app.kitty.request("/quick-notes")).notes) await app.kitty.request("/quick-notes/delete", { id: note.id, revision: note.revision });
});

const text = (page) => page.getByRole("textbox", { name: "Quick note text" });
const list = (page) => page.getByRole("listbox", { name: "Latest quick notes" });
const hash = (page) => page.evaluate(() => location.hash);
async function seed(body, { pinned = false } = {}) {
  const note = await app.kitty.request("/quick-notes/create", { body, tint: "sky" });
  return pinned ? app.kitty.request("/quick-notes/save", { id: note.id, revision: note.revision, pinned: true }) : note;
}
/** Stubs the window going away (the webview would really close) so we can see it was asked to, without ending the page. */
async function openAlone(hash) {
  const { page } = await open(hash, { setup: (context) => context.addInitScript(() => { window.__closed = 0; window.close = () => { window.__closed += 1; }; }) });
  return page;
}
/**
 * As the key's own window has it (desktop/src/note.rs's `STAYS` init script): the page says that it can be written in, and once it
 * has saved asks to be hidden, by navigations that lead nowhere (`/quick-note-ready`, `/quick-note-away`; refused by the real shell's navigation guard; stubbed here so the
 * page stays put). The fresh note only comes once the window is actually hidden, which we simulate with `hide`.
 */
async function openStaying(hash) {
  const { page } = await open(hash, {
    setup: (context) => {
      // The init script can run before the parser has even added <html>: mark it the moment it is there.
      context.addInitScript(() => {
        const mark = () => { document.documentElement.dataset.stays = ""; };
        if (document.documentElement) mark();
        else new MutationObserver((_entries, observer) => { if (document.documentElement) { mark(); observer.disconnect(); } }).observe(document, { childList: true });
      });
      return context.route(/\/quick-note-(ready|away)$/, (route) => route.fulfill({ status: 204 }));
    },
  });
  return page;
}
/** The real window being hidden by the shell, once it has handled `/quick-note-away`. */
async function hide(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("the quick note window", () => {
  test("opens empty with the caret in it, and lists the latest notes under it, pinned first", async () => {
    await seed("First");
    await seed("Second");
    await seed("Pinned one", { pinned: true });
    const page = await openAlone("quick-note");
    assert.equal(await text(page).evaluate((node) => node === document.activeElement), true, "the text box has the caret");
    const options = list(page).getByRole("option");
    await options.first().waitFor();
    const names = await options.allTextContents();
    assert.equal(names[0].includes("Pinned one"), true, "the pinned note leads");
    assert.equal(names.slice(1).some((name) => name.includes("Second")), true);
    assert.equal(names.slice(1).some((name) => name.includes("First")), true);
  });

  test("more than six notes: only six show, pinned ones among them", async () => {
    for (let i = 0; i < 7; i += 1) await seed(`Note ${i}`);
    const page = await openAlone("quick-note");
    const options = list(page).getByRole("option");
    await options.first().waitFor();
    assert.equal(await options.count(), 6);
  });

  test("arrow keys move the selection, not the caret; Enter opens it in the same window", async () => {
    const a = await seed("Alpha");
    const b = await seed("Bravo");
    const page = await openAlone("quick-note");
    await list(page).getByRole("option").first().waitFor();
    await page.keyboard.press("ArrowDown");
    const first = await list(page).locator('[aria-selected="true"]').textContent();
    await page.keyboard.press("ArrowDown");
    const second = await list(page).locator('[aria-selected="true"]').textContent();
    assert.notEqual(first, second, "the selection moved");
    assert.equal(await text(page).evaluate((node) => document.activeElement === node), true, "the caret stayed in the text box");
    const activeId = await text(page).getAttribute("aria-activedescendant");
    assert.ok(activeId, "the text box names the selected option");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /^#quick-note\/\d+$/.test(location.hash));
    const opened = await hash(page);
    assert.ok(opened === `#quick-note/${a.id}` || opened === `#quick-note/${b.id}`, opened);
    assert.equal(await text(page).inputValue(), opened.endsWith(`/${a.id}`) ? "Alpha" : "Bravo");
    const atEnd = await text(page).evaluate((node) => node.selectionStart === node.value.length);
    assert.equal(atEnd, true, "the caret sits at the end of the opened note");
  });

  test("a press on a listed note opens it in the same window", async () => {
    const note = await seed("Clicked open");
    const page = await openAlone("quick-note");
    await list(page).getByRole("option", { name: /Clicked open/ }).click();
    await page.waitForFunction((id) => location.hash === `#quick-note/${id}`, note.id);
    assert.equal(await text(page).inputValue(), "Clicked open");
  });

  test("typing hides the list", async () => {
    await seed("Shown while empty");
    const page = await openAlone("quick-note");
    await list(page).getByRole("option").first().waitFor();
    await text(page).pressSequentially("x");
    await list(page).waitFor({ state: "detached", timeout: 1000 });
  });

  test("Ctrl+N saves the open note and starts a fresh one, the list showing again", async () => {
    const page = await openAlone("quick-note");
    await text(page).fill("Carried over by Ctrl+N");
    await page.keyboard.press("Control+n");
    // The address is "#quick-note" before it is saved too: the emptied words say that the new one is there.
    await page.waitForFunction(() => document.querySelector('[aria-label="Quick note text"]')?.value === "" && location.hash === "#quick-note");
    await list(page).getByRole("option", { name: /Carried over by Ctrl\+N/ }).waitFor();
    assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.body === "Carried over by Ctrl+N"), true);
  });

  test("an untouched empty note creates nothing on Escape", async () => {
    const page = await openAlone("quick-note");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Quick note text");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__closed > 0);
    assert.equal((await app.kitty.request("/quick-notes")).notes.length, 0);
  });

  for (const [leave, act] of [
    ["Escape", (page) => page.keyboard.press("Escape")],
    ["the close button", (page) => page.getByRole("button", { name: "Close note window" }).click()],
    ["the shell's kitty:away request", (page) => page.evaluate(() => window.dispatchEvent(new Event("kitty:away", { cancelable: true })))],
  ]) {
    test(`${leave} saves what was typed, then closes the window`, async () => {
      const page = await openAlone("quick-note");
      await text(page).fill(`Saved by ${leave}`);
      await act(page);
      await page.waitForFunction(() => window.__closed > 0);
      assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.body === `Saved by ${leave}`), true);
    });
  }

  test("the kitty:away request is prevented, so the shell waits for the save", async () => {
    const page = await openAlone("quick-note");
    await text(page).fill("Holds the shell");
    const prevented = await page.evaluate(() => new Promise((resolve) => {
      const event = new Event("kitty:away", { cancelable: true });
      window.dispatchEvent(event);
      resolve(event.defaultPrevented);
    }));
    assert.equal(prevented, true);
  });

  test("a note emptied out is deleted, not saved blank, on the way out", async () => {
    const note = await seed("Erase me entirely");
    const page = await openAlone(`quick-note/${note.id}`);
    await text(page).waitFor({ timeout: 2000 });
    assert.equal(await text(page).inputValue(), "Erase me entirely");
    await text(page).fill("");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__closed > 0);
    assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.id === note.id), false);
  });
});

describe("the key's own window hides instead of closing", () => {
  for (const [leave, act] of [
    ["Escape", (page) => page.keyboard.press("Escape")],
    ["the close button", (page) => page.getByRole("button", { name: "Close note window" }).click()],
    ["the shell's kitty:away request", (page) => page.evaluate(() => window.dispatchEvent(new Event("kitty:away", { cancelable: true })))],
  ]) {
    test(`${leave} saves, then asks to be hidden; a fresh note comes once it is`, async () => {
      const page = await openStaying("quick-note");
      await text(page).fill(`Kept by ${leave}`);
      const asked = page.waitForRequest("**/quick-note-away");
      await act(page);
      await asked;
      assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.body === `Kept by ${leave}`), true, "saved before being asked to hide");
      assert.equal(await text(page).inputValue(), `Kept by ${leave}`, "stays as it was until the window is actually hidden");
      await hide(page);
      await page.waitForFunction(() => document.querySelector('[aria-label="Quick note text"]')?.value === "");
      await list(page).getByRole("option", { name: new RegExp(`Kept by ${leave}`) }).waitFor();
    });
  }

  test("deleting the open note from its menu also asks to be hidden, then a fresh one comes", async () => {
    const note = await seed("Delete me via the menu");
    const page = await openStaying(`quick-note/${note.id}`);
    page.on("dialog", (dialog) => void dialog.accept());
    await text(page).waitFor({ timeout: 2000 });
    const asked = page.waitForRequest("**/quick-note-away");
    await page.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await asked;
    assert.equal((await app.kitty.request("/quick-notes")).notes.some((one) => one.id === note.id), false);
    await hide(page);
    await page.waitForFunction(() => document.querySelector('[aria-label="Quick note text"]')?.value === "");
  });
});

describe("the foot's controls", () => {
  const opacity = (locator) => locator.evaluate((node) => getComputedStyle(node).opacity);

  test("stay out of sight at rest and while typing, and come for a pointer that moves over the note", async () => {
    const page = await openAlone("quick-note");
    const close = page.getByRole("button", { name: "Close note window" });
    assert.equal(await opacity(close), "0", "at rest");
    await text(page).fill("Writing, not pointing");
    assert.equal(await opacity(close), "0", "while typing");
    // Two distinct positions: the page only counts a pointer that moved, not one that merely arrived.
    await page.evaluate(() => {
      const main = document.querySelector("main");
      main.dispatchEvent(new PointerEvent("pointermove", { clientX: 20, clientY: 20, bubbles: true }));
      main.dispatchEvent(new PointerEvent("pointermove", { clientX: 60, clientY: 60, bubbles: true }));
    });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[aria-label="Close note window"]')).opacity === "1");
  });

  test("come for Tab too", async () => {
    const page = await openAlone("quick-note");
    await text(page).waitFor();
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[aria-label="Close note window"]')).opacity === "1");
  });

  test("a note with a class keeps the class's name visible without the pointer", async () => {
    const { item: subject } = await app.kitty.request("/study/subjects", { action: "save", name: "Biology", color: "#e0567a" });
    const note = await seed("Filed under a class");
    await app.kitty.request("/quick-notes/save", { id: note.id, revision: note.revision, subject_id: subject.id });
    const page = await openAlone(`quick-note/${note.id}`);
    const chip = page.getByRole("combobox", { name: "Class" });
    await chip.waitFor();
    assert.equal(await opacity(chip), "1", "the class's name stands there at rest");
    assert.equal(await opacity(page.getByRole("button", { name: "Close note window" })), "0", "the other controls still wait for the pointer");
  });
});

describe("the caret, after a choice at the foot", () => {
  test("comes back to the text after pin, a colour, or a class", async () => {
    const page = await openAlone("quick-note");
    await text(page).fill("Keeps the caret");
    const backInText = () => page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Quick note text");

    await page.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await backInText();

    await page.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitemradio", { name: "Mint" }).click();
    await backInText();

    await page.getByRole("combobox", { name: "Class" }).click();
    await page.getByRole("listbox", { name: "Class" }).getByRole("option", { name: "No class" }).click();
    await backInText();
  });
});
