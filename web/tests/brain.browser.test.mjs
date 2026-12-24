// The Brain look: a mindcorpus-style point cloud, shaped like a neural-network brain, where every record and every edit is a point.
// `/api/brain` is mocked with a synthetic ~20k-node workspace (tests/brainFixture.mjs).
// Run with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/brain.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { syntheticBrain } from "./brainFixture.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const BRAIN = syntheticBrain({ total: 20000 });
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/**
 * A fresh profile whose `/api/brain` answers with `brain` (or `status`), and every other API with synthetic data.
 * The View panel is opened (most tests use its controls) unless `fresh` keeps the first-run view.
 */
async function open({ reducedMotion = "reduce", brain = BRAIN, status = 200, settings = {}, fresh = false, storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, reducedMotion });
  await context.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/brain") return status === 200 ? route.fulfill({ json: brain }) : route.fulfill({ status, json: { error: "Not found" } });
    if (path === "/api/atlas") return route.fulfill({ json: { sections: [{ kind: "notes", label: "Notes", view: "notes", count: 3 }] } });
    return route.fulfill({ status: 503, json: { error: "synthetic harness" } });
  });
  // The view settings start in the harness's build (moved there from the old key, as on upgrade); the open panel is device state.
  if (!fresh) storage = { "kitty.brain.view": JSON.stringify(settings), "kitty.brain.panel": "open", ...storage };
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/brain-harness.html", base).href);
  await page.waitForFunction(() => !!window.brainHarness);
  return { page, problems, context };
}
const mount = (page, kind, options = {}) => page.evaluate(([kind, options]) => window.brainHarness.mount(kind, options), [kind, options]);
const screenPoint = (page, id) => page.evaluate((id) => window.brainHarness.screenPoint(id), id);
const worldPoint = (page, id) => page.evaluate((id) => window.brainHarness.worldPoint(id), id);
const drawn = (page) => page.locator("[data-brain-stage] canvas[data-points]");
/** The saved view: the harness build's `ui.brain` (written once a change settles) and the device's panel state. */
const stored = async (page) => {
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const view = window.harnessBuild.build.ui.brain;
    return { layout: view.layout, groupBy: view.group_by, labels: view.labels, turning: view.turning, speed: view.speed,
      lines: view.lines, scaffold: view.scaffold, pointSize: view.point_size, background: view.background,
      panel: localStorage.getItem("kitty.brain.panel") === "open" };
  });
};
const savedBuild = (page) => page.evaluate(() => window.harnessBuild.build);
const pointColour = (page, id) => page.evaluate((id) => window.brainHarness.pointColour(id), id);
const stage = (page) => page.locator("[data-brain-stage]");
const legendOf = (page) => page.getByRole("list", { name: "Legend" });
const choose = (page, setting, choice) => page.getByRole("group", { name: setting }).getByRole("button", { name: choice }).click();
const legendDot = (page, key) => page.getByRole("list", { name: "Legend" }).locator(`[data-key="${key}"] i`).evaluate((element) => getComputedStyle(element).backgroundColor);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const near = (a, b, tolerance = 0.02) => a.every((value, c) => Math.abs(value - b[c]) <= tolerance);
const RECORD_IDS = BRAIN.nodes.filter((node) => node.kind === "record").map((node) => node.id);
/** Projected bounding box of the brain: every record, each a neuron in its cortex. */
const brainBox = (page) => page.evaluate((ids) => {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const id of ids) {
    const point = window.brainHarness.screenPoint(id);
    if (!point) continue;
    box.left = Math.min(box.left, point.x);
    box.right = Math.max(box.right, point.x);
    box.top = Math.min(box.top, point.y);
    box.bottom = Math.max(box.bottom, point.y);
  }
  return box;
}, RECORD_IDS);
const within = (box, area) => box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom;

async function brainReady(page) {
  // The first page also waits for Vite to build three.js.
  await drawn(page).waitFor({ timeout: 90_000 });
  await page.waitForFunction(() => document.querySelector("[data-brain-stage]")?.getAttribute("data-birth") === "done", null, { timeout: 30_000 });
}

describe("brain stage", () => {
  test("draws one point per node on a transparent WebGL canvas; a build's Black paints the night sky", async () => {
    const { page, problems, context } = await open();
    await mount(page, "stage");
    await brainReady(page);
    const canvas = drawn(page);
    assert.equal(Number(await canvas.getAttribute("data-points")), BRAIN.nodes.length);
    const gl = await canvas.evaluate((element) => {
      const context = element.getContext("webgl2") || element.getContext("webgl");
      return context ? context.getContextAttributes().alpha : null;
    });
    assert.equal(gl, true, "the drawing buffer keeps an alpha channel");
    assert.equal(await canvas.getAttribute("data-clear-alpha"), "0", "the renderer clears to nothing");
    const background = () => stage(page).evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.equal(await background(), "rgba(0, 0, 0, 0)");
    assert.deepEqual(problems, []);
    await context.close();
    // Set in the build: a night sky, whatever the theme.
    const night = await open({ settings: { background: "black" } });
    await mount(night.page, "stage");
    assert.equal(await stage(night.page).evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(0, 0, 0)");
    await night.context.close();
  });

  test("hovering a sphere highlights its group; clicking opens it alone; Escape returns", async () => {
    const { page, problems, context } = await open({ settings: { turning: false, layout: "spheres" } });
    await mount(page, "stage");
    await brainReady(page);
    const jobs = BRAIN.nodes.filter((node) => node.section === "jobs").length;
    const point = await screenPoint(page, "jobs.job:0");
    assert.ok(point, "a job is on screen");
    await page.mouse.move(point.x, point.y, { steps: 2 });
    await page.waitForFunction(() => document.querySelector("[data-brain-stage]")?.getAttribute("data-hover-group") === "jobs");
    assert.equal(await page.getByRole("list", { name: "Legend" }).locator('[data-key="jobs"]').evaluate((element) => element.classList.contains("hot")), true);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector("[data-brain-stage]")?.getAttribute("data-isolated") === "jobs");
    assert.equal(Number(await drawn(page).getAttribute("data-shown")), jobs, "only the jobs are shown");
    const legend = page.getByRole("list", { name: "Legend" });
    assert.ok(await legend.locator('[data-key="record:job"]').count(), "the legend lists the group's kinds");
    await page.getByRole("heading", { level: 1, name: "Jobs" }).waitFor();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("[data-brain-stage]")?.hasAttribute("data-isolated"));
    assert.equal(Number(await drawn(page).getAttribute("data-shown")), BRAIN.nodes.length);
    // The header's path returns too.
    await page.mouse.move(point.x, point.y, { steps: 2 });
    await page.waitForFunction(() => document.querySelector("[data-brain-stage]")?.getAttribute("data-hover-group") === "jobs");
    await page.mouse.down();
    await page.mouse.up();
    await page.getByRole("banner").getByRole("button", { name: "Brain", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector("[data-brain-stage]")?.hasAttribute("data-isolated"));
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const groupBy of ["section", "type"]) {
    test(`section labels never overlap (anatomy, by ${groupBy})`, async () => {
      const { page, context } = await open({ settings: { turning: false, labels: "sections", groupBy } });
      await mount(page, "stage");
      await brainReady(page);
      await page.waitForTimeout(300);
      const boxes = await page.locator(".labels span").evaluateAll((elements) =>
        elements.filter((element) => getComputedStyle(element).visibility === "visible").map((element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          return { text: element.textContent, left, top, right, bottom };
        }));
      assert.ok(boxes.length >= 6, `${boxes.length} labels shown`);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        assert.ok(apart, `${a.text} overlaps ${b.text}`);
      }));
      await context.close();
    });
  }

  test("a group's colour can be picked, survives a reload and a theme switch, and goes back to the theme's for good", async () => {
    const { page, problems, context } = await open();
    await mount(page, "stage");
    await brainReady(page);
    await page.evaluate(() => window.brainHarness.setTheme("dracula"));
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.legend [data-key="notes"] i')).backgroundColor !== "rgb(255, 61, 61)");
    const dracula = await legendDot(page, "notes");
    const draculaPoint = await pointColour(page, "notes.page:0");
    await page.evaluate(() => window.brainHarness.setTheme("gruvbox"));
    await page.waitForFunction((before) => getComputedStyle(document.querySelector('.legend [data-key="notes"] i')).backgroundColor !== before, dracula);
    assert.notDeepEqual(await pointColour(page, "notes.page:0"), draculaPoint, "the theme recolours the brain");

    await page.getByRole("button", { name: "Colour of Notes" }).click();
    await page.getByLabel("Another colour").fill("#e05a9a");
    const picked = [0xe0, 0x5a, 0x9a].map((value) => value / 255);
    await page.waitForFunction((want) => getComputedStyle(document.querySelector('.legend [data-key="notes"] i')).backgroundColor === want, rgb("#e05a9a"));
    assert.ok(near(await pointColour(page, "notes.page:0"), picked), "the points take the picked colour");
    await page.waitForTimeout(500);
    assert.deepEqual((await savedBuild(page)).ui.brain.colors.section, { notes: "#e05a9a" });

    await page.reload();
    await page.waitForFunction(() => !!window.brainHarness);
    await page.evaluate(() => window.brainHarness.setTheme("dracula"));
    await mount(page, "stage");
    await brainReady(page);
    assert.equal(await legendDot(page, "notes"), rgb("#e05a9a"), "the pick survives a reload and a theme switch");
    assert.ok(near(await pointColour(page, "notes.page:0"), picked));

    await page.getByRole("button", { name: "Colour of Notes" }).click();
    await page.getByRole("button", { name: "Use the theme's" }).click();
    await page.waitForFunction((want) => getComputedStyle(document.querySelector('.legend [data-key="notes"] i')).backgroundColor === want, dracula);
    assert.ok(near(await pointColour(page, "notes.page:0"), draculaPoint, 0.001), "the point is the theme's again");
    await page.waitForFunction(() => !window.harnessBuild.build.ui.brain.colors.section.notes);
    await page.waitForTimeout(300);
    assert.equal(await legendDot(page, "notes"), dracula, "the picked colour came back once the build was saved");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the legend counts every section's records and edits, and opens one as pressing it in the brain does", async () => {
    const { page, context } = await open();
    await mount(page, "stage");
    await brainReady(page);
    const legend = legendOf(page);
    await legend.getByRole("button", { name: /\d+ more/ }).click({ timeout: 1000 }).catch(() => {});
    for (const section of BRAIN.sections) {
      const item = legend.locator(`[data-key="${section.id}"]`);
      const nodes = BRAIN.nodes.filter((node) => node.section === section.id);
      assert.equal(await item.locator(".name").innerText(), section.label);
      assert.equal(await item.locator(".count").innerText(), nodes.length.toLocaleString("en-US"), section.id);
    }
    await legend.locator('[data-key="notes"]').press("Enter");
    await page.getByRole("heading", { level: 1, name: "Notes" }).waitFor();
    const kind = legend.locator('[data-key="record:page"], [data-key^="record:page@"]').first();
    await kind.click();
    assert.equal(await kind.getAttribute("aria-pressed"), "true", "a kind lights up inside its group");
    await page.keyboard.press("Escape");
    await legend.locator('[data-key="jobs"]').waitFor();
    await context.close();
  });

  test("switching layout moves the points", async () => {
    const { page, context } = await open();
    await mount(page, "stage");
    await brainReady(page);
    const sample = ["notes.page:0", "jobs.job:0", "edit:0", "edit:9000", `edit:${BRAIN.total.edits - 1}`];
    const before = await Promise.all(sample.map((id) => worldPoint(page, id)));
    assert.ok(before.every((point) => Array.isArray(point) && point.length === 3));
    for (const layout of ["Spheres", "Wheel"]) {
      await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: layout }).click();
      assert.equal(await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: layout }).getAttribute("aria-pressed"), "true");
      const after = await Promise.all(sample.map((id) => worldPoint(page, id)));
      const moved = after.filter((point, index) => Math.hypot(...point.map((value, axis) => value - before[index][axis])) > 0.05);
      assert.equal(moved.length, sample.length, `${layout} left points in place`);
      assert.equal(Number(await drawn(page).getAttribute("data-points")), BRAIN.nodes.length);
    }
    assert.equal((await stored(page)).layout, "wheel");
    await context.close();
  });

  test("hovering a point shows its name, type and date", async () => {
    const { page, context } = await open({ settings: { turning: false } });
    await mount(page, "stage");
    await brainReady(page);
    const point = await screenPoint(page, "notes.page:0");
    assert.ok(point, "the known record is on screen");
    await page.mouse.move(point.x, point.y, { steps: 2 });
    const tooltip = page.getByRole("tooltip");
    await tooltip.waitFor();
    assert.equal(await tooltip.locator("strong").innerText(), "Notes anchor");
    assert.match(await tooltip.innerText(), /Page, \w+/);
    await context.close();
  });

  test("Reset restores the default view, what the build editor set included", async () => {
    const { page, context } = await open({ settings: { lines: true, pointSize: 2, background: "black" } });
    await mount(page, "stage");
    await brainReady(page);
    await choose(page, "Layout", "Wheel");
    await choose(page, "Group by", "Type");
    await choose(page, "Labels", "All");
    const changed = await stored(page);
    assert.deepEqual([changed.layout, changed.groupBy, changed.labels, changed.lines, changed.pointSize], ["wheel", "type", "sections", true, 2]);
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    assert.deepEqual(
      { ...(await stored(page)), panel: undefined },
      { layout: "anatomy", groupBy: "section", labels: "hover", turning: true, speed: 0.5, lines: false, scaffold: true, pointSize: 1, background: "transparent", panel: undefined },
    );
    assert.equal(await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Brain" }).getAttribute("aria-pressed"), "true");
    await legendOf(page).locator('[data-key="notes"]').waitFor();
    await context.close();
  });

  test("the View panel starts closed with the brain in view; open, it reframes the brain beside it and is remembered", async () => {
    const { page, problems, context } = await open({ fresh: true });
    await mount(page, "stage");
    await brainReady(page);
    const toggle = page.getByRole("button", { name: "View", exact: true });
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByRole("group", { name: "Layout" }).count(), 0);
    const area = await stage(page).evaluate((element) => element.getBoundingClientRect().toJSON());
    const closed = await brainBox(page);
    assert.ok(within(closed, area), `the brain ${JSON.stringify(closed)} leaves the stage ${JSON.stringify(area)}`);

    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal((await stored(page)).panel, true);
    const panel = await page.locator(".brain-view").evaluate((element) => element.getBoundingClientRect().toJSON());
    let beside = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      beside = await brainBox(page);
      if (beside.right <= panel.left - 4) break;
      await page.waitForTimeout(100);
    }
    assert.ok(beside.right <= panel.left - 4, `the panel (from x ${panel.left}) covers the brain (to x ${beside.right})`);
    assert.ok(within(beside, { ...area, right: panel.left }), "the brain stays inside the stage beside the panel");

    await mount(page, "stage");
    await brainReady(page);
    assert.equal(await page.getByRole("button", { name: "View", exact: true }).getAttribute("aria-expanded"), "true", "the open panel is remembered");
    await page.getByRole("button", { name: "View", exact: true }).click();
    assert.equal((await stored(page)).panel, false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the brain builds itself and pulses travel its network unless reduced motion is requested", async () => {
    const animated = await open({ reducedMotion: "no-preference" });
    await animated.page.evaluate(() => {
      window.births = new Set();
      new MutationObserver((changes) => changes.forEach(({ target }) => window.births.add(target.getAttribute("data-birth"))))
        .observe(document, { subtree: true, attributes: true, attributeFilter: ["data-birth"] });
    });
    await mount(animated.page, "stage");
    await drawn(animated.page).waitFor({ timeout: 30_000 });
    assert.ok(Number(await drawn(animated.page).getAttribute("data-filaments")) > 1000, "the neural network is drawn");
    assert.equal(await drawn(animated.page).getAttribute("data-pulses"), "on");
    await animated.page.waitForFunction(() => document.querySelector("[data-brain-stage]")?.getAttribute("data-birth") === "done", null, { timeout: 30_000 });
    assert.ok(await animated.page.evaluate(() => window.births.has("running")), "it did not build itself");
    await animated.context.close();

    const still = await open({ reducedMotion: "reduce" });
    await mount(still.page, "stage");
    await drawn(still.page).waitFor({ timeout: 30_000 });
    assert.equal(await still.page.locator("[data-brain-stage]").getAttribute("data-birth"), "done");
    assert.ok(Number(await drawn(still.page).getAttribute("data-filaments")) > 1000, "the network is still drawn");
    assert.equal(await drawn(still.page).getAttribute("data-pulses"), "off", "but holds still: no pulses");
    await still.page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Spheres" }).click();
    await still.page.waitForFunction(() => document.querySelector("[data-brain-stage] canvas")?.getAttribute("data-filaments") === "0");
    await still.context.close();
  });

  test("a Brain that could not load says why and loads on Try again", async () => {
    const { page, problems, context } = await open({ status: 500 });
    await mount(page, "stage");
    await page.getByRole("alert").filter({ hasText: "Not found" }).waitFor();
    await context.route("**/api/brain**", (route) => route.fulfill({ json: BRAIN }));
    await page.getByRole("button", { name: "Try again" }).click();
    await brainReady(page);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the Brain page is the Brain or the 2D map", () => {
  const tabs = (page) => page.getByRole("navigation", { name: "Brain view" });
  const current = (page) => tabs(page).locator('[aria-current="page"]').innerText();
  const map = (page) => page.getByRole("region", { name: "Your pages, as a map" }).locator("canvas");

  test("it opens on the Brain; the header's tabs choose the 2D map, which has no View settings, and the choice is remembered", async () => {
    const { page, problems, context } = await open({ fresh: true });
    await mount(page, "page");
    await brainReady(page);
    assert.deepEqual(await tabs(page).getByRole("button").allInnerTexts(), ["Brain", "2D"]);
    await tabs(page).getByRole("button", { name: "2D" }).click();
    await map(page).waitFor();
    assert.equal(await stage(page).count(), 0);
    assert.equal(await page.getByRole("button", { name: "View", exact: true }).count(), 0);
    assert.equal((await savedBuild(page)).ui.brain.look, "2d");
    assert.ok(!(await page.evaluate(() => window.harnessBuild.preferences.some((patch) => patch.ui?.graph))), "the page's choice leaves other graphs alone");
    await mount(page, "page");
    await map(page).waitFor();
    assert.equal(await current(page), "2D");
    await tabs(page).getByRole("button", { name: "Brain" }).click();
    await brainReady(page);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the Brain stays fitted to its stage as the window narrows and widens again", async () => {
    const { page, problems, context } = await open({ settings: { turning: false }, storage: { "kitty.brain.panel": "closed" } });
    await mount(page, "stage");
    await brainReady(page);
    const fit = async (label) => {
      await page.waitForFunction(() => {
        const outer = document.querySelector("#host").getBoundingClientRect(), canvas = document.querySelector("[data-brain-stage] canvas[data-points]");
        if (!canvas?.width) return false;
        const box = canvas.getBoundingClientRect();
        return Math.abs(box.width - outer.width) <= 2 && Math.abs(box.bottom - outer.bottom) <= 2 && Math.abs(canvas.width / canvas.height - box.width / box.height) < 0.02;
      }, null, { timeout: 20_000, polling: 200 }).catch(() => assert.fail(`${label}: the Brain is not fitted to its stage`));
      const area = await stage(page).evaluate((node) => node.getBoundingClientRect().toJSON());
      // The camera reframes: the brain stays whole inside the stage once it settles.
      let brain;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        brain = await brainBox(page);
        if (within(brain, area)) break;
        await page.waitForTimeout(150);
      }
      assert.ok(within(brain, area), `${label}: the brain ${JSON.stringify(brain)} leaves the stage ${JSON.stringify(area)}`);
      return area;
    };
    const wide = await fit("wide");
    await page.setViewportSize({ width: 820, height: 760 });
    const narrow = await fit("narrow");
    assert.ok(wide.width - narrow.width >= 150, `the stage only narrowed ${wide.width - narrow.width}px`);
    await page.setViewportSize({ width: 1200, height: 760 });
    const again = await fit("wide again");
    assert.ok(Math.abs(again.width - wide.width) <= 1, "the stage did not return to its width");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const theme of ["liquid-glass", "kitty"]) {
    test(`on ${theme}, Transparent shows the page's own backdrop behind the Brain, not a darker panel`, async () => {
      const { page, problems, context } = await open({ settings: { turning: false } });
      await page.evaluate((id) => window.brainHarness.setTheme(id), theme);
      await mount(page, "stage");
      await brainReady(page);
      // Nothing between the Brain and the page paints: no colour, image, blur or shadow.
      const layers = await stage(page).evaluate((element) => {
        const found = [];
        for (let node = element; node && node.id !== "host"; node = node.parentElement) {
          const css = getComputedStyle(node);
          found.push({ layer: node.className, background: css.backgroundColor, image: css.backgroundImage, blur: css.backdropFilter, shadow: css.boxShadow });
        }
        return found;
      });
      for (const { layer, ...paint } of layers) assert.deepEqual(paint, { background: "rgba(0, 0, 0, 0)", image: "none", blur: "none", shadow: "none" }, layer);
      // A bright page backdrop shows through the stage's corner unchanged.
      const backdrop = [40, 170, 230];
      await page.addStyleTag({ content: `html, body { background: rgb(${backdrop}) !important; } body::before, body::after { display: none !important; }` });
      const corner = async () => {
        const box = await stage(page).evaluate((element) => element.getBoundingClientRect().toJSON());
        const shot = await page.screenshot({ clip: { x: box.left + 16, y: box.top + 16, width: 4, height: 4 } });
        return page.evaluate(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return Array.from(context.getImageData(1, 1, 1, 1).data.slice(0, 3));
        }, shot.toString("base64"));
      };
      const seen = await corner();
      assert.ok(seen.every((value, c) => Math.abs(value - backdrop[c]) <= 4), `the stage's corner shows ${seen}, not the backdrop ${backdrop}`);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  for (const [saved, shown] of [["3d", "brain"], ["brain", "brain"], ["2d", "2d"]]) {
    test(`an old shared look of ${saved} opens the Brain page as ${shown}`, async () => {
      // Saved by a rika! from before builds; moved into the build on first start.
      const { page, problems, context } = await open({ storage: { "kitty.graph.look": saved } });
      await mount(page, "page");
      if (shown === "brain") await brainReady(page);
      else await map(page).waitFor();
      assert.equal(await current(page), shown === "brain" ? "Brain" : "2D");
      assert.equal((await savedBuild(page)).ui.brain.look, shown);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});
