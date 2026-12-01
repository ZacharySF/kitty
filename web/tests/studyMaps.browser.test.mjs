// Study → Mind map, canvas first (Q5 C): no bars; the open map's title floats top left and opens
// a searchable switcher (M), new maps start from the switcher or N, and the tab with no maps is an
// empty state. The standalone Mind maps view keeps its slim top bar. Synthetic `kitty-web --demo`
// data only. Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/studyMaps.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

/** A returning user's fresh profile on `hash`; `maps` replaces the map list the server answers. */
async function open(hash, { viewport = DESKTOP, maps } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, {});
  if (maps) await context.route("**/api/schema", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { maps } }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  return { page, problems, context };
}

/** Opens the Study hub's Mind map tab and waits for the map list (and the reopened map, if any). */
async function openTab(page) {
  const listed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/schema");
  await page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Mind map", exact: true }).click();
  const { maps } = await (await listed).json();
  const schema = page.getByRole("region", { name: "Mental schema maps" });
  if (maps.length) await schema.locator("svg.stage").waitFor();
  else await schema.waitFor();
  return schema;
}
/** Creates a blank map titled `title` with the New map popover. */
async function createMap(page, schema, title) {
  await schema.getByRole("button", { name: "New map", exact: true }).first().click();
  const popover = page.getByRole("dialog", { name: "New map" });
  await popover.getByRole("textbox", { name: "New map" }).fill(title);
  await popover.getByRole("textbox", { name: "New map" }).press("Enter");
  await opened(page, schema, title);
}
/** Waits until the new map `title` is open and takes input, with its root topic focused. */
async function opened(page, schema, title) {
  await switcher(schema, title).waitFor();
  await page.waitForFunction(() => document.querySelector(".schema")?.getAttribute("aria-busy") === "false" && document.activeElement?.closest("[data-node]"));
}
/** The floating title that opens the switcher, showing `title`. */
const switcher = (schema, title) => schema.getByRole("button", { name: `Switch map: ${title}`, exact: true });
/** Moves focus off any topic (an SVG element), so a letter is a shortcut rather than typing a new label. */
const blur = (page) => page.evaluate(() => /** @type {HTMLElement | SVGElement | null} */ (document.activeElement)?.blur?.());
const rect = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON());
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("study mind map, canvas first", () => {
  test("no bars: the title floats top left over the canvas beside New map and ⋯, and M opens a searchable switcher", async () => {
    const { page, problems, context } = await open("study");
    const schema = await openTab(page);
    await createMap(page, schema, "Floating alpha");
    await createMap(page, schema, "Floating beta");

    assert.equal(await schema.locator("header").count(), 0, "the tab still draws a top bar");
    assert.equal(await schema.getByRole("textbox", { name: "Map title" }).count(), 0, "the title is a field, not the floating switcher");
    const box = await rect(schema), title = await rect(switcher(schema, "Floating beta"));
    assert.ok(title.left - box.left <= 24 && title.top - box.top <= 24, `the title does not float top left (${title.left - box.left}, ${title.top - box.top})`);
    const canvas = await rect(schema.locator(".canvas"));
    assert.ok(canvas.top - box.top <= 1, "the canvas does not fill the tab from the top");
    const plus = await rect(schema.getByRole("button", { name: "New map", exact: true }));
    const more = await rect(schema.getByRole("button", { name: "More map actions" }));
    assert.ok(box.right - more.right <= 24 && more.top - box.top <= 24, "⋯ does not float top right");
    assert.ok(plus.right <= more.left && Math.abs(plus.top - more.top) < 8, "New map does not sit beside ⋯");
    assert.equal(await switcher(schema, "Floating beta").getAttribute("aria-keyshortcuts"), "M");

    // M from anywhere on the tab (not a topic, not a field) opens the switcher with its search focused.
    await blur(page);
    await page.keyboard.press("m");
    const menu = page.getByRole("dialog", { name: "Maps" });
    await menu.waitFor();
    const search = menu.getByRole("searchbox", { name: "Find a map" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Find a map");
    assert.equal(await menu.getByRole("button", { name: /^Floating beta/ }).getAttribute("aria-current"), "true");
    await search.fill("alpha");
    await menu.getByRole("button", { name: /^Floating beta/ }).waitFor({ state: "detached" });
    assert.equal(await menu.getByRole("button", { name: /^Floating alpha/ }).count(), 1);
    await search.press("Enter");
    await switcher(schema, "Floating alpha").waitFor();
    await menu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => [...document.querySelectorAll("svg.stage [data-node]")].some((node) => node.textContent.includes("Floating alpha")));

    // Arrows walk the list; Escape closes and returns focus to the title.
    await switcher(schema, "Floating alpha").click();
    await menu.waitFor();
    await page.keyboard.press("ArrowDown");
    assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /^Floating/);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Switch map: Floating alpha");

    // A letter typed on a topic still renames it; M is not taken there.
    await page.locator("svg.stage [data-node].root").focus();
    await page.keyboard.press("m");
    await page.getByRole("textbox", { name: "Node label" }).waitFor();
    assert.equal(await menu.count(), 0, "M on a topic opened the switcher instead of renaming");
    await page.keyboard.press("Escape");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("new maps start from the switcher or N, ⋯ renames the map, and All maps, merged stays reachable", async () => {
    const { page, problems, context } = await open("study");
    const schema = await openTab(page);
    await createMap(page, schema, "Switcher one");
    await createMap(page, schema, "Switcher two");

    await switcher(schema, "Switcher two").click();
    const menu = page.getByRole("dialog", { name: "Maps" });
    await menu.getByRole("button", { name: /^New map/ }).click();
    const popover = page.getByRole("dialog", { name: "New map" });
    await popover.getByRole("textbox", { name: "New map" }).fill("Switcher three");
    await popover.getByRole("textbox", { name: "New map" }).press("Enter");
    await opened(page, schema, "Switcher three");

    await blur(page);
    await page.keyboard.press("n");
    await popover.getByRole("textbox", { name: "New map" }).waitFor();
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "hidden" });

    // Rename lives in ⋯; the floating title becomes a field until Enter.
    await schema.getByRole("button", { name: "More map actions" }).click();
    await page.getByRole("menu", { name: "More map actions" }).getByRole("menuitem", { name: "Rename map" }).click();
    const field = schema.getByRole("textbox", { name: "Map title" });
    await field.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Map title");
    // M is typed into the field, not taken as a shortcut.
    await field.fill("Switcher rena");
    await field.press("m");
    assert.equal(await menu.count(), 0, "M while typing opened the switcher");
    await field.press("Enter");
    await switcher(schema, "Switcher renam").waitFor();

    await switcher(schema, "Switcher renam").click();
    await menu.getByRole("button", { name: "All maps, merged" }).click();
    await switcher(schema, "All maps, merged").waitFor();
    await schema.getByRole("region", { name: "Merged schema network" }).or(schema.locator(".network-view")).first().waitFor();
    const filters = await rect(schema.locator(".network-view .side").first()), title = await rect(switcher(schema, "All maps, merged"));
    assert.ok(filters.top >= title.bottom, "the merged view's filters sit under the floating title");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("with no maps the tab is an empty state that starts one; M and N reach it too", async () => {
    const { page, problems, context } = await open("study", { maps: [] });
    const schema = await openTab(page);
    await schema.getByText("No maps yet. Start one to think in branches.").waitFor();
    assert.equal(await schema.locator("header").count(), 0);
    await schema.getByRole("button", { name: "New map", exact: true }).first().waitFor();
    await blur(page);
    await page.keyboard.press("m");
    const menu = page.getByRole("dialog", { name: "Maps" });
    await menu.waitFor();
    await menu.getByText("No maps yet.").waitFor();
    await page.keyboard.press("Escape");
    await blur(page);
    await page.keyboard.press("n");
    await page.getByRole("dialog", { name: "New map" }).getByRole("textbox", { name: "New map" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("at 390px nothing scrolls sideways and the floating pieces do not cover each other", async () => {
    const { page, problems, context } = await open("study", { viewport: PHONE });
    const schema = await openTab(page);
    await createMap(page, schema, "Narrow map with a rather long title");
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(scroll <= 0, `the page scrolls sideways by ${scroll}px`);
    const title = await rect(switcher(schema, "Narrow map with a rather long title"));
    const more = await rect(schema.getByRole("button", { name: "More map actions" }));
    const zoom = await rect(schema.getByRole("group", { name: "Zoom" }));
    assert.ok(!overlaps(title, more), "the title runs under ⋯");
    assert.ok(!overlaps(zoom, more) && !overlaps(zoom, title), "the zoom corner covers a floating control");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the M shortcut is listed in Keyboard shortcuts, and the standalone Mind maps view keeps its top bar", async () => {
    const { page, problems, context } = await open("schema");
    const schema = page.getByRole("region", { name: "Mental schema maps" });
    await schema.getByRole("button", { name: "Switch map", exact: true }).waitFor();
    assert.equal(await schema.locator("header.top").count(), 1, "the Mind maps view lost its top bar");
    await page.locator("body").press("?");
    await page.getByText("Find or switch a map / start a new one").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});
