// The Goals and Flashcards widget looks in a real browser against an in-memory stand-in for
// the goals and flashcards routes (tests/looksGoalsCardsHarness.js; synthetic data only): every
// look is the widget's region with its title as name, draws what the routes say at a full and a
// half tile without spilling, presses through to the widget's page, never writes, and says when
// the cards are caught up or a route fails.
// Run from web/ with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksGoalsCards.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
const GOAL_LOOKS = ["battery-bars", "rings", "big-number", "tonal-tiles", "pill-rows", "hero-goal", "classic"];
const CARD_LOOKS = ["battery-bars", "rings", "big-number", "tonal-tiles", "pill-rows", "card-stack", "classic"];
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** The harness with `query` (widget, look, w, data, theme); every look loaded. */
async function harness(query) {
  const context = await browser.newContext({ viewport: { width: 1568, height: 942 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  // The first load pays Vite's cold transform of every look; give it time.
  await page.goto(new URL(`tests/looks-goals-cards-harness.html?${query}`, base).href, { timeout: 60_000 });
  await page.waitForFunction(() => !!window.looksHarness, null, { timeout: 60_000 });
  await page.waitForFunction(() => {
    const tiles = [...document.querySelectorAll(".slot.tile")];
    return tiles.length > 0 && tiles.every((tile) => tile.querySelector(".home-widget"));
  }, null, { timeout: 60_000 });
  return { context, page, problems };
}
/** One look's tile at `width`. */
const tile = (page, widget, look, width) => page.locator(`[data-look="${widget}:${look}"] .slot[data-width="${width}"]`);

test("every Goals look is the Goals region, shows the active goals' progress at a full and a half tile, and spills nowhere", async () => {
  const { context, page, problems } = await harness("widget=goals&w=560,220");
  for (const look of GOAL_LOOKS) {
    for (const width of [560, 220]) {
      const slot = tile(page, "goals", look, width);
      const region = slot.getByRole("region", { name: "Goals" });
      await region.waitFor();
      assert.equal(await slot.locator('section[aria-labelledby$="-goals"]').count(), 1, `${look} at ${width}px is not one goals region`);
      await region.getByText(/\b(40|75|20)\s*%?/).filter({ visible: true }).first().waitFor();
      const text = await region.innerText();
      assert.ok(!text.includes("Read twelve novels"), `${look} shows a paused goal`);
      const spill = await slot.evaluate((node) => [...node.querySelectorAll("*")].filter((child) => {
        const box = child.getBoundingClientRect();
        const frame = node.getBoundingClientRect();
        return box.width > 0 && (box.right > frame.right + 1 || box.left < frame.left - 1);
      }).map((child) => child.className || child.tagName));
      assert.deepEqual(spill, [], `${look} at ${width}px spills out of its tile`);
    }
    // At a full tile every look names each active goal.
    const full = await tile(page, "goals", look, 560).getByRole("region", { name: "Goals" }).innerText();
    for (const title of ["Land a summer 2027 internship", "Finish the frontend deck"]) assert.ok(full.includes(title), `${look} at 560px does not name "${title}"`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("battery bars, the default: the goals' measure and days left on a large tile, glyph, bar and number on a small one", async () => {
  const { context, page } = await harness("widget=goals&look=battery-bars&w=600,220");
  const large = tile(page, "goals", "battery-bars", 600);
  await large.getByText("12 of 30 applications sent").waitFor();
  await large.getByText("90d left").waitFor();
  const small = tile(page, "goals", "battery-bars", 220);
  assert.equal(await small.getByText("12 of 30 applications sent").isVisible(), false, "a small tile counts the measure");
  // The names stay for a screen reader while the bar says the rest.
  const name = small.locator(".name").first();
  assert.equal(await name.textContent(), "Land a summer 2027 internship");
  assert.ok((await name.boundingBox()).width <= 1, "a small tile shows the goal's name");
  const widths = await large.locator(".bar i").evaluateAll((bars) => bars.map((bar) => Math.round((bar.offsetWidth / bar.parentElement.offsetWidth) * 100)));
  assert.deepEqual(widths, [40, 75, 20], "each bar is filled as far as its goal is along");
  await context.close();
});

test("every Flashcards look is the Flashcards region and shows the count due, reading the routes without writing", async () => {
  const { context, page, problems } = await harness("widget=cards&w=560,220");
  for (const look of CARD_LOOKS) {
    for (const width of [560, 220]) {
      const slot = tile(page, "cards", look, width);
      const region = slot.getByRole("region", { name: "Flashcards" });
      await region.waitFor();
      assert.equal(await slot.locator('section[aria-labelledby$="-cards"]').count(), 1, `${look} at ${width}px is not one cards region`);
      if (look === "pill-rows" && width === 560) {
        // A deck per pill: its own count due.
        await region.getByText("11 due").waitFor();
        await region.getByText("MATH 251").waitFor();
      } else {
        await region.getByText("20", { exact: true }).filter({ visible: true }).first().waitFor();
      }
      const spill = await slot.evaluate((node) => [...node.querySelectorAll("*")].filter((child) => {
        const box = child.getBoundingClientRect();
        const frame = node.getBoundingClientRect();
        return box.width > 0 && (box.right > frame.right + 1 || box.left < frame.left - 1);
      }).length);
      assert.equal(spill, 0, `${look} at ${width}px spills out of its tile`);
    }
  }
  const calls = await page.evaluate(() => window.looksHarness.calls);
  assert.ok(calls.length > 0);
  assert.deepEqual(calls.filter((call) => call.method !== "GET"), [], "a look wrote to the server (a review starts only on the Flashcards page)");
  assert.deepEqual(problems, []);
  await context.close();
});

test("the queue looks split today's queue and time it; tonal tiles count each top-level deck", async () => {
  const { context, page } = await harness("widget=cards&w=560");
  const bars = tile(page, "cards", "battery-bars", 560);
  for (const part of ["5 learning", "15 review", "4 new", "≈ 9 min"]) await bars.getByText(part).waitFor();
  const shares = await bars.locator(".bar i").evaluateAll((parts) => parts.map((part) => part.offsetWidth));
  assert.equal(shares.length, 3);
  assert.ok(shares[1] > shares[0] * 2 && shares[1] > shares[2] * 2, `the review part is not the longest (${shares})`);
  const rings = tile(page, "cards", "rings", 560);
  for (const part of ["Learning", "Review", "New"]) await rings.getByText(part, { exact: true }).waitFor();
  await tile(page, "cards", "big-number", 560).getByText("38 reviewed today").waitFor();
  const decks = await tile(page, "cards", "tonal-tiles", 560).locator(".decks li .name").allTextContents();
  assert.deepEqual(decks, ["CHEM 117", "MATH 251", "Frontend"], "subdecks and empty decks come after the busiest top-level ones");
  await context.close();
});

test("caught up: nothing due and nothing new says so, with what is due tomorrow", async () => {
  const { context, page } = await harness("widget=cards&w=560&data=empty");
  for (const look of ["battery-bars", "rings", "card-stack"]) {
    const region = tile(page, "cards", look, 560).getByRole("region", { name: "Flashcards" });
    await region.getByText("Caught up").filter({ visible: true }).first().waitFor();
    await region.getByText("18 due tomorrow").waitFor();
  }
  await context.close();
});

test("no goals yet says so; a failing route says what failed", async () => {
  const empty = await harness("widget=goals&w=560&data=empty");
  for (const look of GOAL_LOOKS) await tile(empty.page, "goals", look, 560).getByText("No goals yet.").waitFor();
  await empty.context.close();
  const failing = await harness("w=560&data=error");
  for (const [widget, looks] of [["goals", GOAL_LOOKS], ["cards", CARD_LOOKS]]) {
    for (const look of looks) {
      await tile(failing.page, widget, look, 560).getByRole("alert").filter({ hasText: "The server is not answering" }).waitFor();
    }
  }
  await failing.context.close();
});

test("the whole tile presses through to the widget's page, from the keyboard too", async () => {
  const { context, page } = await harness("w=560");
  for (const [widget, title, view] of [["goals", "Goals", "goals"], ["cards", "Flashcards", "flashcards"]]) {
    for (const look of (widget === "goals" ? GOAL_LOOKS : CARD_LOOKS).filter((id) => id !== "classic")) {
      const slot = tile(page, widget, look, 560);
      const open = slot.getByRole("button", { name: title });
      assert.equal(await open.getAttribute("title"), `Open ${view}`);
      // The press covers the tile: its centre and a corner inside the padding both hit it.
      await slot.scrollIntoViewIfNeeded();
      const hits = await slot.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return [[box.left + box.width / 2, box.top + box.height / 2], [box.left + 12, box.bottom - 12]]
          .map(([x, y]) => document.elementFromPoint(x, y)?.closest("button.open") !== null);
      });
      assert.deepEqual(hits, [true, true], `${widget}:${look} does not press through across its tile`);
      const before = await page.evaluate(() => window.looksViews.length);
      await slot.click({ position: { x: 30, y: 30 } });
      await open.focus();
      await page.keyboard.press("Enter");
      const views = await page.evaluate((from) => window.looksViews.slice(from), before);
      assert.deepEqual(views, [view, view], `${widget}:${look} did not open ${view}`);
    }
  }
  await context.close();
});
