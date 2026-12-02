// Home's Quick note widget in each of its looks (web/src/lib/home/looks/note), in a real browser
// against the disposable synthetic backend (`kitty-web --demo`): every look saves a note
// to the server with Enter from its one field, and with the voice module the mic dictates into
// that field (the transcriber is a stand-in on Rika's socket; the microphone is Chromium's fake).
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksNote.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const LOOKS = ["count-mic", "mic-field", "count-square", "tonal-pill", "sticky", "pill-rows", "ghost-line", "classic"];
const HOME = {
  columns: [["note", "goals"], ["clock"]],
  hidden: ["agents", "session", "agenda", "next", "pipeline", "focus", "week"],
  template_offered: true,
  widths: [1, 1],
  rika: 0,
  tones: [],
  heights: [],
};
const SPOKEN = "Office hours Wednesday at three";

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  // The harness compiles the app on its first load (and may reload once for new dependencies):
  // warm it up so no test's own wait spends that time.
  const { context } = await open({ look: "count-mic", ready: 120_000 });
  await context.close();
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

/** The server's quick notes. */
const notesOnServer = async () => (await kitty.request("/quick-notes")).notes;

/**
 * Home with the Quick note widget in `look` (the Widget looks module on), or its default with
 * the module off. `voice` turns the voice module on (it is off otherwise, whatever the demo
 * runs) and answers Rika's socket with a stand-in transcriber that hears SPOKEN; the
 * returned `heard` lists the controls it was sent.
 */
async function open({ look = null, voice = false, viewport = { width: 1568, height: 942 }, ready = 30_000 } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, { theme: { base: "kitty" }, ui: look ? { looks: { on: true }, home: { ...HOME, looks: [`note:${look}`] } } : { home: HOME } });
  await context.route("**/api/bootstrap", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const others = body.modules.enabled.filter((id) => id !== "voice");
    body.modules.enabled = voice ? [...others, "voice"] : others;
    body.modules.missing = (body.modules.missing ?? []).filter((id) => id !== "voice");
    await route.fulfill({ response, json: body });
  });
  const heard = [];
  if (voice) {
    await context.routeWebSocket("**/api/rika/stream", (ws) => {
      let session = null;
      let bytes = 0;
      const send = (event) => ws.send(JSON.stringify({ ...event, session, mode: "command" }));
      ws.onMessage((message) => {
        if (typeof message !== "string") {
          if (!session) return;
          bytes += message.length;
          send({ type: "voice.partial", text: SPOKEN.split(" ").slice(0, 1 + Math.floor(bytes / 8000)).join(" ") });
          return;
        }
        const control = JSON.parse(message);
        heard.push(control.type);
        if (control.type === "voice.start") {
          session = control.session;
          send({ type: "voice.state", state: "loading" });
          send({ type: "voice.state", state: "listening" });
        } else if (control.type === "voice.stop") {
          send({ type: "voice.state", state: "finishing" });
          send({ type: "voice.final", text: SPOKEN, segments: [{ start: 0, end: 2, text: SPOKEN }], duration: 2 });
          session = null;
        } else if (control.type === "voice.cancel") session = null;
      });
    });
  }
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  const note = page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name: "Quick note", exact: true });
  // A look still loading holds its place with only its title: wait for its controls.
  await note.locator(":is(input, textarea, button)").first().waitFor({ timeout: ready });
  return { page, context, note, problems, heard };
}

/** Polls the server until `ok(notes)` holds. */
async function onServer(ok, what) {
  for (const start = Date.now(); ; ) {
    const notes = await notesOnServer();
    if (ok(notes)) return notes;
    if (Date.now() - start > 5000) assert.fail(`${what}: ${JSON.stringify(notes.map((item) => item.body))}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The look's one field, after pressing what opens it in the looks that keep it closed. */
async function field(note, look) {
  if (look === "count-square" || look === "sticky") await note.getByRole("button", { name: "New note" }).click();
  const box = note.getByRole("textbox", { name: "Quick note" });
  await box.waitFor();
  assert.equal(await note.getByRole("textbox").count(), 1, `${look}: one field`);
  return box;
}

describe("every look saves a quick note with Enter", () => {
  for (const look of LOOKS) {
    test(look, async () => {
      const { page, context, note, problems } = await open({ look });
      assert.equal(await page.locator('section[aria-labelledby$="-note"]').count(), 1);
      const body = `Bring goggles ${look} ${Date.now()}`;
      const box = await field(note, look);
      await box.fill(body);
      // The shipped widget (classic) keeps its own key: Ctrl+Enter.
      await box.press(look === "classic" ? "Control+Enter" : "Enter");
      const saved = await onServer((notes) => notes.some((item) => item.body === body), `${look} saved nothing`);
      assert.equal(saved.filter((item) => item.body === body).length, 1, "saved once");
      if (look !== "count-square" && look !== "sticky") assert.equal(await box.inputValue(), "", "the field clears for the next note");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("Shift+Enter keeps a new line instead of saving", async () => {
    const { context, note } = await open({ look: "ghost-line" });
    const before = (await notesOnServer()).length;
    const box = await field(note, "ghost-line");
    await box.fill("First line");
    await box.press("Shift+Enter");
    await box.pressSequentially("second");
    assert.equal(await box.inputValue(), "First line\nsecond");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await notesOnServer()).length, before);
    await context.close();
  });
});

describe("the default look: today's count over the field, the mic beside it", () => {
  test("with the module off, the count is today's notes and a saved note adds one", async () => {
    const { context, note, problems } = await open();
    const today = new Date().toDateString();
    const count = async () => Number(await note.locator(".n").textContent());
    const expected = (await notesOnServer()).filter((item) => new Date(item.created_at).toDateString() === today).length;
    await note.locator(".n").filter({ hasText: String(expected) }).waitFor();
    assert.equal(await note.getByRole("list", { name: "Notes this week" }).getByRole("listitem").count(), 7);
    const box = note.getByRole("textbox", { name: "Quick note" });
    await box.fill(`Counted ${Date.now()}`);
    await box.press("Enter");
    await note.locator(".n").filter({ hasText: String(expected + 1) }).waitFor();
    assert.equal(await count(), expected + 1);
    assert.equal(await note.getByRole("button", { name: "Dictate a note" }).count(), 0, "no mic without the voice module");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("with the voice module the mic dictates into the field", () => {
  for (const look of ["count-mic", "mic-field"]) {
    test(`${look}: the words land in the field after what was typed, stop keeps them, Enter saves`, async () => {
      const { context, note, problems, heard } = await open({ look, voice: true });
      const box = note.getByRole("textbox", { name: "Quick note" });
      await box.fill("Note:");
      await note.getByRole("button", { name: "Dictate a note" }).click();
      await note.getByRole("timer", { name: "Dictating" }).waitFor();
      await assertEventually(async () => (await box.inputValue()).startsWith("Note: Office"), "the words land in the field");
      await note.getByRole("button", { name: "Stop dictating" }).click();
      await assertEventually(async () => (await box.inputValue()) === `Note: ${SPOKEN}`, "the final words replace the partial ones");
      await note.getByRole("button", { name: "Dictate a note" }).waitFor();
      assert.deepEqual(heard.filter((type) => type.startsWith("voice.")), ["voice.start", "voice.stop"]);
      await box.press("Enter");
      await onServer((notes) => notes.some((item) => item.body === `Note: ${SPOKEN}`), "the dictated note was not saved");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("Escape drops what is being said and gives back what was typed", async () => {
    const { context, note, heard } = await open({ look: "count-mic", voice: true });
    const box = note.getByRole("textbox", { name: "Quick note" });
    await box.fill("Kept");
    await note.getByRole("button", { name: "Dictate a note" }).click();
    await assertEventually(async () => (await box.inputValue()).startsWith("Kept Office"), "the words land in the field");
    await box.press("Escape");
    await note.getByRole("button", { name: "Dictate a note" }).waitFor();
    assert.equal(await box.inputValue(), "Kept");
    assert.ok(heard.includes("voice.cancel"));
    await context.close();
  });
});

async function assertEventually(check, what, timeout = 5000) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > timeout) assert.fail(what);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
