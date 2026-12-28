import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DESKTOP, PHONE, reachBar, rect, startApp } from "./app.mjs";
import { STRIDE, unpack } from "../src/lib/ink/samples.ts";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

/** The map on screen, once it has loaded; or that there is none yet. */
async function openMindMaps(page) {
  const schema = page.getByRole("region", { name: "Mental schema maps" });
  await schema.locator("svg.stage").or(schema.getByText("No maps yet")).first().waitFor();
  await editable(page);
  return schema;
}

/** Fills in the panel for a map from a template. */
async function fillNewMap(page, title, template) {
  const panel = page.getByRole("complementary", { name: "From a template" });
  await panel.getByRole("textbox", { name: "Name" }).fill(title);
  await panel.getByRole("combobox", { name: "Start from" }).click();
  await page.getByRole("option", { name: template, exact: true }).click();
  await panel.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForFunction((label) => [...document.querySelectorAll("svg.stage [data-node]")].some((node) => node.textContent.includes(label)), title.slice(0, 24));
}

/** Starts a map from `template`, in the page's ⋯ menu. */
async function createMap(page, schema, title, template) {
  await pageAction(page, "New from a template…");
  await fillNewMap(page, title, template);
  await editable(page);
  return { schema, nodes: schema.locator("svg.stage [data-node]") };
}

/** The header's New. */
async function newMap(page) {
  await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Map", exact: true }).click();
}

/** Opens a map made from `template`; returns its node locator. */
async function newMindMap(page, title, template = "Lecture") {
  return createMap(page, await openMindMaps(page), title, template);
}

/** Waits for the autosave (Ctrl+S saves at once): the editor reports "saved". */
async function savedMap(page) {
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => document.querySelector(".schema")?.dataset.saveState === "saved");
}

/** Runs an item of the selected topic's ⋯ menu (in its panel). */
async function topicAction(page, name) {
  await topicPanel(page).getByRole("button", { name: "Topic actions" }).click();
  // An item's name ends with its key ("Copy colour Alt C").
  await page.getByRole("menu", { name: "Topic actions" }).getByRole("menuitem", { name }).click();
}

/** The small panel that edits what is selected. */
const topicPanel = (page) => page.getByRole("complementary", { name: "Topic" });

/** Runs an item of the page's ⋯ menu. */
async function pageAction(page, name) {
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menu", { name: "More" }).getByRole("menuitem", { name, exact: true }).click();
}

/** The colour a topic is drawn in, and a theme's colour by its slot, as the page computes them. */
const toneOf = (page, label) => mapNode(page, label).evaluate((node) => getComputedStyle(node).getPropertyValue("--b").trim());
const slot = (page, n) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(`--c${n}`).trim(), n);

/** Label of the focused mind-map node. */
const focusedNode = (page) => page.evaluate(() => document.activeElement?.closest("[data-node]")?.querySelector("text.label")?.textContent ?? null);

/** Map positions (top-left, world units) of the nodes whose labels are given. */
const nodeBoxes = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("svg.stage [data-node]")].map((node) => {
  const [, x, y] = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec(node.getAttribute("transform"));
  return [node.querySelector("text.label").textContent, { x: Number(x), y: Number(y) }];
})));

const mapNode = (page, label) => page.locator("svg.stage [data-node]").filter({ has: page.locator("text.label", { hasText: new RegExp(`^${label}$`) }) });

const centre = async (locator) => { const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

/** A row of the list beside the map. */
const written = (page, name) => page.getByRole("navigation", { name: "Everything written" }).locator("button.row", { has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });

/** Waits until the map editor takes input again: it ignores keys and drags while it splits, undoes or reloads. */
const editable = (page) => page.waitForFunction(() => document.querySelector(".schema")?.getAttribute("aria-busy") === "false");

describe("mind-map editing", () => {
  test("keyboard building: arrows move, Ctrl+arrows reorder, Tab child, Enter sibling, Ctrl+Enter edits", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Keyboard map");
    await page.waitForFunction(() => document.activeElement?.closest("[data-node]"));
    assert.equal(await focusedNode(page), "Keyboard map");
    await page.keyboard.press("ArrowRight");
    assert.equal(await focusedNode(page), "Key ideas");
    await page.keyboard.press("ArrowDown");
    assert.equal(await focusedNode(page), "Examples");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focusedNode(page), "Key ideas");
    await page.keyboard.press("Control+ArrowDown");
    let boxes = await nodeBoxes(page);
    assert.ok(boxes["Key ideas"].y > boxes.Examples.y && boxes["Key ideas"].y < boxes.Questions.y, "Ctrl+Down did not move Key ideas below Examples");
    assert.equal(await focusedNode(page), "Key ideas");
    await page.keyboard.press("Control+ArrowUp");
    boxes = await nodeBoxes(page);
    assert.ok(boxes["Key ideas"].y < boxes.Examples.y, "Ctrl+Up did not move Key ideas back");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Alpha");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Beta");
    await page.keyboard.press("Escape");
    assert.equal(await focusedNode(page), "Beta");
    boxes = await nodeBoxes(page);
    for (const label of ["Alpha", "Beta"]) assert.ok(boxes[label].x > boxes["Key ideas"].x, `${label} is not a child of Key ideas`);
    assert.ok(boxes.Beta.y > boxes.Alpha.y, "Beta is not Alpha's next sibling");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await focusedNode(page), "Key ideas");
    await page.keyboard.press("Control+Enter");
    const editor = page.getByRole("textbox", { name: "Node label" });
    await editor.waitFor();
    assert.equal(await editor.inputValue(), "Key ideas");
    await page.keyboard.press("End");
    await page.keyboard.type(" core");
    await page.keyboard.press("Escape");
    assert.equal(await focusedNode(page), "Key ideas core");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("dragging lights the drop target and reparents; D mid-drag or Detach breaks a branch off", async () => {
    const { page, problems, context } = await open("schema");
    const { schema } = await newMindMap(page, "Drag map");
    const pill = (label) => mapNode(page, label).locator("rect.box");
    await mapNode(page, "Key ideas").click();
    await page.keyboard.press("Tab");
    await page.keyboard.type("Leaf");
    await page.keyboard.press("Escape");
    // Drag Leaf onto Questions: Questions lights up, and Leaf becomes its child.
    const from = await centre(pill("Leaf")), to = await centre(pill("Questions"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    assert.match(await mapNode(page, "Questions").getAttribute("class"), /drop-target/, "the drop target is not highlighted");
    await page.mouse.up();
    assert.doesNotMatch(await mapNode(page, "Questions").getAttribute("class"), /drop-target/);
    let boxes = await nodeBoxes(page);
    assert.ok(boxes.Leaf.x > boxes.Questions.x, "Leaf did not move under Questions");
    assert.ok(Math.abs((await centre(pill("Leaf"))).y - (await centre(pill("Questions"))).y) < 4, "Leaf is not Questions' only child");
    // Drag Examples to empty space and press D: it breaks off as a floating root where it was dropped.
    const start = await centre(pill("Examples"));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y + 120, { steps: 5 });
    await page.keyboard.press("d");
    await page.locator("svg.stage [data-node].detaching").waitFor();
    await page.mouse.move(start.x + 60, start.y + 150, { steps: 3 });
    await page.mouse.up();
    assert.match(await mapNode(page, "Examples").getAttribute("class"), /\broot\b/, "Examples was not detached");
    const dropped = await centre(pill("Examples"));
    assert.ok(Math.abs(dropped.x - (start.x + 60)) < 6 && Math.abs(dropped.y - (start.y + 150)) < 6, "the detached branch did not stay where it was dropped");
    // Detach breaks Questions (with Leaf) off too.
    await mapNode(page, "Questions").click();
    await topicAction(page, "Detach");
    assert.match(await mapNode(page, "Questions").getAttribute("class"), /\broot\b/);
    boxes = await nodeBoxes(page);
    assert.ok(boxes.Leaf.x > boxes.Questions.x, "Leaf did not stay with Questions");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map free positioning", () => {
  test("Alt-drag places a node anywhere and keeps its parent; Reset position snaps it back into the layout", async () => {
    const { page, problems, context } = await open("schema");
    const { schema } = await newMindMap(page, "Free map");
    const pill = (label) => mapNode(page, label).locator("rect.box");
    const stage = schema.locator("svg.stage");
    await stage.evaluate((svg) => svg.scrollIntoView({ block: "end" }));
    const before = await nodeBoxes(page);
    // Alt-drag Examples across Questions (no snap while Alt is held) into empty space.
    const start = await centre(pill("Examples")), over = await centre(pill("Questions")), origin = await rect(stage);
    await page.keyboard.down("Alt");
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(over.x, over.y, { steps: 5 });
    assert.doesNotMatch(await mapNode(page, "Questions").getAttribute("class"), /drop-target/, "Alt-drag still snaps into a target");
    await page.mouse.move(start.x + 180, start.y + 140, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    // Positions are taken within the stage: the map toolbar above it rewraps when its status
    // text changes (more so with many merge targets), which moves the whole stage, not the node.
    const dropped = await centre(pill("Examples")), shifted = await rect(stage);
    const [dx, dy] = [dropped.x - shifted.left - (start.x - origin.left), dropped.y - shifted.top - (start.y - origin.top)];
    assert.ok(Math.abs(dx - 180) < 6 && Math.abs(dy - 140) < 6, "Examples did not stay where it was dropped");
    assert.doesNotMatch(await mapNode(page, "Examples").getAttribute("class"), /\broot\b/, "Alt-drag detached the node from its parent");
    assert.match(await mapNode(page, "Examples").getAttribute("aria-label"), /placed freely/);
    // A child added to the free node is laid out beside it, not back in the tree.
    await mapNode(page, "Examples").click();
    await page.keyboard.press("Tab");
    await page.keyboard.type("Case");
    await page.keyboard.press("Escape");
    let boxes = await nodeBoxes(page);
    assert.ok(boxes.Case.x > boxes.Examples.x && Math.abs(boxes.Case.y - boxes.Examples.y) < 4, "the free node's child is not laid out beside it");
    // Reset position puts Examples back between its siblings.
    await mapNode(page, "Examples").click();
    await topicAction(page, "Reset position");
    boxes = await nodeBoxes(page);
    assert.equal(boxes.Examples.x, before.Examples.x, "Examples is not back in its column");
    assert.ok(boxes.Examples.y > boxes["Key ideas"].y && boxes.Examples.y < boxes.Questions.y, "Examples is not back between its siblings");
    assert.doesNotMatch(await mapNode(page, "Examples").getAttribute("aria-label"), /placed freely/);
    await mapNode(page, "Examples").click();
    await topicPanel(page).getByRole("button", { name: "Topic actions" }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Reset position" }).getAttribute("aria-disabled"), "true");
    await page.keyboard.press("Escape");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map recolour", () => {
  test("the topic's panel recolours a topic or its whole branch, colours copy and paste, and they survive a reload", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Colour map");
    const dot = (label) => toneOf(page, label);
    const colour = (n) => slot(page, n);
    const tools = topicPanel(page);
    await mapNode(page, "Key ideas").click();
    await page.keyboard.press("Tab");
    await page.keyboard.type("Alpha");
    await page.keyboard.press("Escape");
    const alpha = await dot("Alpha");
    await mapNode(page, "Key ideas").click();
    await tools.getByRole("button", { name: "Colour 4" }).click();
    assert.equal(await dot("Key ideas"), await colour(4), "the node was not recoloured");
    assert.equal(await dot("Alpha"), alpha, "node-only recolour changed its child");
    await tools.getByRole("button", { name: "Whole branch" }).click();
    await tools.getByRole("button", { name: "Colour 5" }).click();
    assert.equal(await dot("Key ideas"), await colour(5));
    assert.equal(await dot("Alpha"), await colour(5), "branch recolour skipped the child");
    // Copy the style from Key ideas and paste it onto Questions (menu) and Examples (Alt+V).
    await topicAction(page, "Copy colour");
    await mapNode(page, "Questions").click();
    await topicAction(page, "Paste colour");
    assert.equal(await dot("Questions"), await colour(5));
    await mapNode(page, "Examples").click();
    await page.keyboard.press("Alt+v");
    assert.equal(await dot("Examples"), await colour(5));
    await savedMap(page);
    await page.reload();
    await openMindMaps(page);
    await mapNode(page, "Questions").waitFor();
    assert.equal(await dot("Questions"), await colour(5), "the colour was not saved");
    await mapNode(page, "Questions").click();
    await tools.getByRole("button", { name: "Automatic colour" }).click();
    assert.notEqual(await dot("Questions"), await colour(5), "Automatic colour did not clear the colour");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map cross connections", () => {
  test("Connect to… links any two topics with a labelled curve that stays out of the tree layout and folds with its ends", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Link map");
    await mapNode(page, "Key ideas").click();
    await page.keyboard.press("Tab");
    await page.keyboard.type("Alpha");
    await page.keyboard.press("Escape");
    const before = await nodeBoxes(page);
    await mapNode(page, "Alpha").click();
    await topicAction(page, "Connect to…");
    await page.getByRole("status").filter({ hasText: "Choose the other topic" }).waitFor();
    await mapNode(page, "Questions").click();
    const label = page.getByRole("textbox", { name: "Connection label" });
    await label.waitFor();
    await label.fill("explains");
    await label.press("Enter");
    const text = page.locator("svg.stage text.edge-label", { hasText: "explains" });
    await text.waitFor();
    assert.deepEqual(await nodeBoxes(page), before, "linking moved topics");
    assert.doesNotMatch(await mapNode(page, "Questions").getAttribute("class"), /\broot\b/);
    // The link is a curve, not a straight chord.
    const bend = await page.locator("svg.stage path.edge.cross").evaluate((path) => {
      const length = path.getTotalLength(), a = path.getPointAtLength(0), b = path.getPointAtLength(length), m = path.getPointAtLength(length / 2);
      return Math.abs((b.x - a.x) * (a.y - m.y) - (a.x - m.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y);
    });
    assert.ok(bend > 10, `the connection is not curved (${bend}px)`);
    await pageAction(page, "Tree layout");
    const relaid = await nodeBoxes(page);
    assert.equal(relaid.Questions.x, relaid.Examples.x, "the link pulled Questions out of its tree column");
    // Folding Key ideas hides Alpha and its link, but not Questions.
    await mapNode(page, "Key ideas").click();
    await page.keyboard.press(" ");
    assert.equal(await text.count(), 0, "the link stayed visible with its end folded away");
    assert.equal(await mapNode(page, "Questions").count(), 1);
    await page.keyboard.press(" ");
    await savedMap(page);
    await page.reload();
    await openMindMaps(page);
    await text.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map multi-select", () => {
  test("Shift+arrows and a Shift-drag box select several topics to recolour, move and delete together", async () => {
    const { page, problems, context } = await open("schema");
    const { schema } = await newMindMap(page, "Bulk map");
    const pill = (label) => mapNode(page, label).locator("rect.box");
    const dot = (label) => toneOf(page, label);
    const picked = () => page.locator("svg.stage [data-node].selected text.label").allTextContents();
    await schema.locator("svg.stage").evaluate((svg) => svg.scrollIntoView({ block: "end" }));
    await mapNode(page, "Key ideas").click();
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    assert.deepEqual((await picked()).sort(), ["Examples", "Key ideas", "Questions"]);
    await topicPanel(page).getByText("3 topics").waitFor();
    await topicPanel(page).getByRole("button", { name: "Colour 6" }).click();
    const six = await slot(page, 6);
    for (const label of ["Key ideas", "Examples", "Questions"]) assert.equal(await dot(label), six, `${label} was not recoloured`);
    // A plain click selects one topic again; a Shift-drag box from empty space picks Examples and Questions.
    await mapNode(page, "Key ideas").click();
    assert.deepEqual(await picked(), ["Key ideas"]);
    const a = await pill("Examples").boundingBox(), b = await pill("Questions").boundingBox();
    await page.keyboard.down("Shift");
    await page.mouse.move(b.x + b.width + 40, b.y + b.height + 12);
    await page.mouse.down();
    await page.mouse.move(a.x + 10, a.y - 6, { steps: 6 });
    assert.equal(await page.locator("svg.stage rect.marquee").count(), 1, "no selection box is drawn");
    await page.mouse.up();
    await page.keyboard.up("Shift");
    assert.deepEqual((await picked()).sort(), ["Examples", "Questions"]);
    // Alt-dragging one of them moves both by the same amount.
    const before = await nodeBoxes(page), from = await centre(pill("Examples"));
    await page.keyboard.down("Alt");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 150, from.y + 60, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    const after = await nodeBoxes(page);
    for (const label of ["Examples", "Questions"]) {
      assert.ok(after[label].x - before[label].x > 80 && after[label].y - before[label].y > 30, `${label} did not move with the selection`);
    }
    assert.ok(Math.abs((after.Examples.x - before.Examples.x) - (after.Questions.x - before.Questions.x)) < 2, "the selection did not move together");
    assert.deepEqual((await picked()).sort(), ["Examples", "Questions"], "the drag dropped the selection");
    // Delete removes both.
    await page.keyboard.press("Delete");
    assert.equal(await mapNode(page, "Examples").count(), 0);
    assert.equal(await mapNode(page, "Questions").count(), 0);
    assert.equal(await mapNode(page, "Key ideas").count(), 1);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map history", () => {
  test("undo and redo restore drags and colours across saving, and a new edit clears redo", async () => {
    const { page, problems, context } = await open("schema");
    const { schema } = await newMindMap(page, "History map");
    await mapNode(page, "Examples").click();
    const before = await nodeBoxes(page);
    const p = await centre(mapNode(page, "Examples").locator("rect.box"));
    await page.keyboard.down("Alt");
    await page.mouse.move(p.x, p.y); await page.mouse.down();
    await page.mouse.move(p.x + 100, p.y + 70, { steps: 4 }); await page.mouse.up();
    await page.keyboard.up("Alt");
    const moved = await nodeBoxes(page);
    await page.keyboard.press("Control+z");
    assert.deepEqual((await nodeBoxes(page)).Examples, before.Examples);
    await page.keyboard.press("Control+Shift+z");
    assert.deepEqual((await nodeBoxes(page)).Examples, moved.Examples);
    await mapNode(page, "Examples").click();
    await topicPanel(page).getByRole("button", { name: "Colour 4", exact: true }).click();
    await savedMap(page);
    await editable(page);
    await page.keyboard.press("Control+z");
    const dot = () => toneOf(page, "Examples");
    assert.notEqual(await dot(), await slot(page, 4));
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await dot(), await slot(page, 4));
    await page.keyboard.press("Control+z");
    await mapNode(page, "Questions").click();
    await topicPanel(page).getByRole("button", { name: "Colour 5", exact: true }).click();
    assert.equal(await schema.getByRole("toolbar", { name: "Map tools" }).getByRole("button", { name: "Redo", exact: true }).isDisabled(), true);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mind-map split and merge", () => {
  test("split creates linked maps, paired undo/redo works, and its root merges back", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Transfer map");
    await mapNode(page, "Key ideas").click(); await page.keyboard.press("Tab");
    await page.keyboard.type("Leaf"); await page.keyboard.press("Escape");
    await mapNode(page, "Key ideas").click();
    await topicAction(page, "Move to its own map");
    await page.waitForFunction(() => [...document.querySelectorAll('svg.stage text.label')].length === 2);
    await mapNode(page, "Leaf").waitFor();
    await editable(page);
    assert.equal(await mapNode(page, "Transfer map").count(), 0);
    await written(page, "Key ideas").and(page.locator('[aria-current="page"]')).waitFor();
    await written(page, "Transfer map").waitFor();
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => document.querySelectorAll('svg.stage [data-node]').length === 0);
    await editable(page);
    await page.keyboard.press("Control+Shift+z");
    await mapNode(page, "Key ideas").waitFor();
    await editable(page);
    // A map's first topic can move into another map.
    await mapNode(page, "Key ideas").click();
    await topicPanel(page).getByRole("button", { name: "Topic actions" }).click();
    await page.getByRole("menuitemradio", { name: "All fields" }).click();
    await topicPanel(page).getByRole("combobox", { name: "Merge into" }).click();
    await page.getByRole("option", { name: "Transfer map" }).click();
    await mapNode(page, "Transfer map").waitFor();
    await mapNode(page, "Leaf").waitFor();
    assert.equal(await mapNode(page, "Key ideas").count(), 1);
    await page.reload();
    await openMindMaps(page);
    await mapNode(page, "Leaf").waitFor();
    assert.equal(await mapNode(page, "Key ideas").count(), 1);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("one mind-map editor", () => {
  test("the map fills the page beside the list, the tool pill sits at its foot, one panel edits what is selected, and edits save themselves", async () => {
    const { page, problems, context } = await open("schema", { viewport: DESKTOP });
    const schema = await openMindMaps(page);
    await createMap(page, schema, "Chrome map", "Lecture");
    const body = await rect(schema.locator("..")), stage = await rect(schema.locator("svg.stage"));
    for (const side of ["left", "right", "top", "bottom"]) assert.ok(Math.abs(stage[side] - body[side]) <= 1, `the map does not reach the pane's ${side}`);
    const pill = schema.getByRole("toolbar", { name: "Map tools" }), pillBox = await rect(pill);
    assert.ok(Math.abs(pillBox.left + pillBox.width / 2 - (stage.left + stage.width / 2)) < 2 && stage.bottom - pillBox.bottom < 24, "the pill is not at the bottom centre");
    // Pressing empty space lets go of the topic, and its panel with it.
    await mapNode(page, "Key ideas").click();
    const panel = topicPanel(page);
    await panel.waitFor();
    await page.mouse.click(stage.left + 30, stage.bottom - 30);
    await panel.waitFor({ state: "detached" });
    // The pill's Connect links the selection to the next topic pressed; the panel names and lists it.
    await mapNode(page, "Key ideas").click();
    await pill.getByRole("button", { name: "Connect topics" }).click();
    await mapNode(page, "Questions").click();
    await page.getByRole("textbox", { name: "Connection label" }).press("Enter");
    await page.locator("svg.stage path.edge.cross").waitFor();
    await mapNode(page, "Questions").click();
    await panel.getByRole("textbox", { name: "Connection with Key ideas" }).fill("tests");
    await panel.getByRole("textbox", { name: "Topic name" }).fill("Open questions");
    await panel.getByRole("textbox", { name: "Topic notes" }).fill("Ask on Friday");
    await page.locator("svg.stage text.edge-label", { hasText: "tests" }).waitFor();
    // What is typed in one go is one step to undo.
    await page.keyboard.press("Control+z");
    await mapNode(page, "Open questions").or(mapNode(page, "Questions")).first().waitFor();
    await page.keyboard.press("Control+Shift+z");
    await mapNode(page, "Open questions").waitFor();
    const name = schema.getByRole("textbox", { name: "Map name" });
    await name.fill("Chrome map, renamed");
    await page.waitForFunction(() => document.querySelector(".schema")?.dataset.saveState === "unsaved");
    await page.waitForFunction(() => document.querySelector(".schema")?.dataset.saveState === "saved");
    await page.reload();
    await page.waitForFunction(() => document.querySelector(".map-name")?.value === "Chrome map, renamed");
    await mapNode(page, "Open questions").waitFor();
    assert.equal(await page.locator("svg.stage path.edge.cross").count(), 1, "the saved connection was lost");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("an imported map opens and is in the list at once", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Exported map");
    await savedMap(page);
    const [download] = await Promise.all([page.waitForEvent("download"), pageAction(page, "Export")]);
    const map = JSON.parse(await readFile(await download.path(), "utf8"));
    await page.locator('input[type="file"]').setInputFiles({ name: "map.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...map, title: "Carried over" })) });
    await written(page, "Carried over").and(page.locator('[aria-current="page"]')).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a mention opens the very page that mentions the topic", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Clair de Lune");
    await savedMap(page);
    await pageAction(page, "Mentions…");
    await page.getByRole("complementary", { name: "Mentions" }).getByRole("link", { name: /^Clair de Lune/ }).first().click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Page title"]')?.value === "Clair de Lune");
    assert.match(await page.evaluate(() => location.hash), /^#notes\/\d+$/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a right click opens a topic's actions and removes nothing", async () => {
    const { page, problems, context } = await open("schema");
    const { nodes } = await newMindMap(page, "Pointer map");
    await mapNode(page, "Examples").click({ button: "right" });
    await page.getByRole("menu", { name: "Topic actions" }).waitFor();
    assert.equal(await nodes.count(), 4);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a session on a topic starts the timer in the sidebar, and the map stays", async () => {
    const { page, problems, context } = await open("schema", { viewport: DESKTOP });
    page.on("dialog", (dialog) => void dialog.accept());
    const { nodes } = await newMindMap(page, "Tides");
    await nodes.first().click();
    const asked = page.waitForRequest((request) => request.url().endsWith("/api/study/timer") && request.method() === "POST");
    await topicAction(page, "Start a session");
    assert.deepEqual((({ action, notes }) => ({ action, notes }))((await asked).postDataJSON()), { action: "start", notes: "Tides" });
    await page.locator(".next").getByText(/^\d\d:\d\d$/).waitFor();
    assert.match(await page.evaluate(() => location.hash), /^#schema/);
    // While one runs there is no second: why stays on the map until it is read.
    await topicAction(page, "Start a session");
    const why = page.getByRole("region", { name: "Mental schema maps" }).getByRole("alert").filter({ hasText: "before starting another" });
    await why.waitFor();
    await page.waitForTimeout(2600);
    assert.equal(await why.count(), 1, "the reason went away by itself");
    await reachBar(page);
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Stop", exact: true }).click();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a map of a class that was deleted still starts a session, and a mention of a class opens where classes are", async () => {
    const { item } = await app.kitty.request("/study/subjects", { action: "save", name: "Oceanography", color: "#4c9be8" });
    const { page, problems, context } = await open("schema", { viewport: DESKTOP });
    page.on("dialog", (dialog) => void dialog.accept());
    const { nodes } = await newMindMap(page, "Oceanography");
    await savedMap(page);
    await pageAction(page, "Mentions…");
    const mentions = page.getByRole("complementary", { name: "Mentions" });
    assert.equal(await mentions.getByRole("link", { name: /Class/ }).first().getAttribute("href"), "#settings/advanced");
    await mentions.getByRole("button", { name: "Close" }).click();
    await pageAction(page, "Add a class or note…");
    await page.getByRole("combobox", { name: "Add a class" }).click();
    await page.getByRole("option", { name: "Oceanography" }).click();
    await page.waitForFunction(() => document.querySelectorAll("svg.stage [data-node]").length === 5);
    await savedMap(page);
    await app.kitty.request("/study/subjects", { action: "delete", id: item.id, revision: item.revision });
    await page.reload();
    await editable(page);
    await nodes.first().click();
    const asked = page.waitForRequest((request) => request.url().endsWith("/api/study/timer") && request.method() === "POST");
    await topicAction(page, "Start a session");
    assert.equal((await asked).postDataJSON().subject_id, null);
    await page.locator(".next").getByText(/^\d\d:\d\d$/).waitFor();
    await reachBar(page);
    await page.getByRole("button", { name: "What's next" }).click();
    await page.locator(".next-list").getByRole("button", { name: "Stop", exact: true }).click();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the outline finds a topic, unfolds its branch and brings it into view", async () => {
    const { page, problems, context } = await open("schema");
    await newMindMap(page, "Outline map");
    await page.keyboard.press(" ");
    assert.equal(await mapNode(page, "Examples").count(), 0);
    await pageAction(page, "Outline…");
    const panel = page.getByRole("complementary", { name: "Outline" });
    await panel.getByRole("searchbox", { name: "Find a topic" }).fill("exam");
    await panel.getByRole("button", { name: "Examples" }).click();
    await mapNode(page, "Examples").waitFor();
    assert.equal(await focusedNode(page), "Examples");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a new map starts with one topic in the middle, ready to be named, and takes its name", async () => {
    const { page, problems, context } = await open("schema", { viewport: DESKTOP });
    const schema = await openMindMaps(page);
    await newMap(page);
    await page.getByRole("textbox", { name: "Node label" }).waitFor();
    await editable(page);
    const canvas = await rect(schema.locator("svg.stage")), first = await rect(schema.locator("[data-node] rect.box"));
    assert.ok(Math.abs(first.left + first.width / 2 - canvas.left - canvas.width / 2) < 4, "the first topic is not in the middle");
    assert.ok(Math.abs(first.top + first.height / 2 - canvas.top - canvas.height / 2) < 60, "the first topic is not half way down");
    await page.keyboard.type("Thermodynamics");
    await page.keyboard.press("Escape");
    const name = schema.getByRole("textbox", { name: "Map name" });
    assert.equal(await name.inputValue(), "Thermodynamics");
    await page.getByRole("navigation", { name: "Everything written" }).getByRole("button", { name: /^Thermodynamics/ }).first().waitFor();
    // Named apart, each keeps its own.
    await mapNode(page, "Thermodynamics").click();
    await topicPanel(page).getByRole("textbox", { name: "Topic name" }).fill("Heat");
    assert.equal(await name.inputValue(), "Heat", "the map goes by its first topic until it is named itself");
    await page.keyboard.press("Control+z");
    await mapNode(page, "Thermodynamics").waitFor();
    const id = await page.evaluate(() => location.hash);
    assert.match(id, /^#schema\/\d+$/);
    await savedMap(page);
    await page.reload();
    await mapNode(page, "Thermodynamics").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone the map and its tools fit the width", async () => {
    const { page, problems, context } = await open("schema", { viewport: PHONE });
    await newMap(page);
    await page.getByRole("textbox", { name: "Node label" }).waitFor();
    await page.keyboard.type("Narrow map with a rather long title that will not fit");
    await page.keyboard.press("Escape");
    const schema = page.getByRole("region", { name: "Mental schema maps" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
    const pill = await rect(schema.getByRole("toolbar", { name: "Map tools" }));
    assert.ok(pill.left >= 0 && pill.right <= PHONE.width, "the tool pill is cut");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a note page's own map is the same editor, inside the page", async () => {
    const { page, problems, context } = await open("notes");
    await page.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Page/ }).click();
    await page.getByRole("textbox", { name: "Page title" }).waitFor();
    const mode = async () => {
      await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitemradio", { name: "Mind map" }).click();
    };
    await mode();
    const schema = page.getByRole("region", { name: "Mental schema maps" });
    const create = schema.getByRole("button", { name: "Create map" });
    await create.click();
    const root = schema.locator("svg.stage [data-node].root");
    await root.waitFor();
    const tab = await page.getByRole("textbox", { name: "Page title", includeHidden: true }).inputValue();
    assert.equal((await root.locator("text.label").textContent()).replace(/^▤ /, ""), tab, "the map is not the page's");
    await schema.getByRole("toolbar", { name: "Map tools" }).waitFor();
    assert.equal(await schema.getByRole("textbox", { name: "Map name" }).count(), 0, "a page's map is named by its page");
    await root.click();
    await page.keyboard.press("Tab");
    await page.keyboard.type("Branch");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".schema")?.dataset.saveState === "saved");
    // Back to the text and to the map again: it comes back.
    await mode();
    await schema.waitFor({ state: "detached" });
    await mode();
    await mapNode(page, "Branch").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

/** Dispatches a synthetic PointerEvent at a viewport point, on whatever is drawn there (like a real pointer). */
const pointer = (page, type, x, y, init = {}) => page.evaluate(({ type, x, y, init }) => {
  const stage = document.querySelector("svg.stage"), hit = document.elementFromPoint(x, y);
  // Leaving fires on the stage itself; everything else lands on what is under the pointer.
  const target = type === "pointerleave" || !hit ? stage : hit;
  target.dispatchEvent(new PointerEvent(type, { bubbles: type !== "pointerleave", cancelable: true, composed: true, clientX: x, clientY: y, isPrimary: true, ...init }));
}, { type, x, y, init });

/** Synthetic pointers are not active device pointers, so capturing one is a no-op in these tests. */
const capturable = (page) => page.evaluate(() => {
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch { /* not a device pointer */ } };
});

/** A pen (or other pointer) press, path and lift; `init` sets pointerType, pressure, button and buttons. */
async function stroke(page, points, { pressure = () => 0.5, ...init } = {}) {
  const pressed = { pointerId: 7, pointerType: "pen", button: 0, buttons: 1, ...init };
  await pointer(page, "pointerdown", points[0].x, points[0].y, { ...pressed, pressure: pressure(0) });
  for (const [index, point] of points.slice(1).entries()) await pointer(page, "pointermove", point.x, point.y, { ...pressed, button: -1, pressure: pressure(index + 1) });
  const last = points.at(-1);
  await pointer(page, "pointerup", last.x, last.y, { ...pressed, buttons: 0, pressure: 0 });
}

describe("mind-map pen", () => {
  test("ink sticks to the nearest topic, moves, folds and saves with it; the barrel lasso selects; the eraser removes only ink; palms are ignored", async () => {
    const { page, problems, context } = await open("schema");
    const { schema } = await newMindMap(page, "Pen map");
    const pill = (label) => mapNode(page, label).locator("rect.box");
    const strokes = page.locator("svg.stage g.ink path[data-stroke]");
    const picked = () => page.locator("svg.stage [data-node].selected text.label").allTextContents();
    await schema.locator("svg.stage").evaluate((svg) => svg.scrollIntoView({ block: "end" }));
    await capturable(page);
    const examplesId = await mapNode(page, "Examples").getAttribute("data-node");
    // Ink mode: a pressure-varying wavy stroke across Examples attaches to Examples.
    const ink = schema.getByRole("toolbar", { name: "Map tools" }).getByRole("button", { name: "Ink", exact: true });
    await ink.click();
    assert.equal(await ink.getAttribute("aria-pressed"), "true");
    const e = await pill("Examples").boundingBox();
    const wave = Array.from({ length: 40 }, (_, i) => ({ x: e.x + 8 + i * (e.width - 16) / 39, y: e.y + e.height / 2 + Math.sin(i / 3) * 0.4 }));
    await stroke(page, wave, { pressure: (i) => 0.2 + (0.7 * i) / 39 });
    assert.equal(await strokes.count(), 1, "no ink stroke was drawn");
    assert.equal(await strokes.getAttribute("data-ink-node"), examplesId, "the stroke is not attached to the nearest topic");
    // Folding the root hides the topic and its ink.
    await ink.click();
    await mapNode(page, "Pen map").click();
    await page.keyboard.press(" ");
    assert.equal(await strokes.count(), 0, "ink stayed visible with its topic folded away");
    await page.keyboard.press(" ");
    assert.equal(await strokes.count(), 1);
    // An Alt pen drag moves Examples freely, and the ink travels with it.
    const inkBefore = await strokes.boundingBox(), from = await centre(pill("Examples"));
    await stroke(page, [from, { x: from.x + 80, y: from.y + 60 }, { x: from.x + 170, y: from.y + 110 }], { altKey: true });
    const moved = await centre(pill("Examples")), inkAfter = await strokes.boundingBox();
    assert.ok(Math.abs(moved.x - from.x - 170) < 3 && Math.abs(moved.y - from.y - 110) < 3, "the pen did not drag Examples");
    assert.ok(Math.abs(inkAfter.x - inkBefore.x - 170) < 3 && Math.abs(inkAfter.y - inkBefore.y - 110) < 3, "the ink did not move with its topic");
    // Saved with the map: every sample, relative to Examples, with its pressure.
    await savedMap(page);
    await page.reload();
    await openMindMaps(page);
    await strokes.waitFor();
    assert.equal(await strokes.getAttribute("data-ink-node"), examplesId);
    const saved = await page.evaluate(async () => {
      const { api } = await import("/src/lib/api.ts");
      return (await api(`/schema/map?id=${location.hash.split("/")[1]}`)).graph.strokes;
    });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].node, examplesId);
    const { samples } = unpack(saved[0].ink);
    assert.equal(samples.length / STRIDE, wave.length, "samples were dropped");
    assert.ok(samples[0] > 0 && samples[0] < 20, "the stroke is not stored relative to the topic");
    assert.ok(samples.at(2 - STRIDE) - samples[2] > 0.5, "pressure was not kept");
    await capturable(page);
    // Barrel-button lasso around Key ideas and Questions selects both (Examples now sits outside the loop).
    const k = await pill("Key ideas").boundingBox(), q = await pill("Questions").boundingBox();
    const left = Math.min(k.x, q.x) - 12, right = Math.max(k.x + k.width, q.x + q.width) + 12, top = Math.min(k.y, q.y) - 6, bottom = Math.max(k.y + k.height, q.y + q.height) + 6;
    const ex = await centre(pill("Examples"));
    assert.ok(ex.x > right || ex.y > bottom, "Examples is inside the lasso area");
    await stroke(page, [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top + 2 }], { button: 2, buttons: 2 });
    assert.deepEqual((await picked()).sort(), ["Key ideas", "Questions"]);
    // The eraser end rubs out the ink on Examples but never the topic itself.
    const nodes = await page.locator("svg.stage [data-node]").count(), over = await strokes.boundingBox();
    await stroke(page, [{ x: over.x + over.width / 2, y: over.y - 4 }, { x: over.x + over.width / 2, y: over.y + over.height + 4 }], { button: 5, buttons: 32 });
    assert.equal(await strokes.count(), 0, "the eraser left the ink");
    assert.equal(await page.locator("svg.stage [data-node]").count(), nodes, "the eraser removed a topic");
    await page.keyboard.press("Control+z");
    assert.equal(await strokes.count(), 1, "undo did not bring the ink back");
    // Double-tapping a topic with the pen edits it.
    const tap = await centre(pill("Questions"));
    await stroke(page, [tap]);
    await stroke(page, [tap]);
    const editor = page.getByRole("textbox", { name: "Node label" });
    await editor.waitFor();
    assert.equal(await editor.inputValue(), "Questions");
    await page.keyboard.press("Escape");
    // While the pen hovers, a palm touching Key ideas neither selects nor drags it; once the pen leaves, a finger works.
    const palm = await centre(pill("Key ideas")), still = await nodeBoxes(page);
    await pointer(page, "pointermove", palm.x + 30, palm.y, { pointerId: 7, pointerType: "pen", buttons: 0, pressure: 0 });
    await stroke(page, [palm, { x: palm.x + 80, y: palm.y + 60 }], { pointerId: 9, pointerType: "touch" });
    assert.deepEqual(await picked(), ["Questions"], "the palm changed the selection");
    assert.deepEqual(await nodeBoxes(page), still, "the palm dragged a topic");
    await pointer(page, "pointerleave", palm.x + 30, palm.y, { pointerId: 7, pointerType: "pen", buttons: 0 });
    await page.waitForTimeout(800);
    await stroke(page, [palm], { pointerId: 9, pointerType: "touch" });
    assert.deepEqual(await picked(), ["Key ideas"], "a finger no longer selects after the pen left");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
