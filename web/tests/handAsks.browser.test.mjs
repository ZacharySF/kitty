// Asking about a spot of a drawing page, in the real app on made-up strokes: the loop that is held still, the tap of the pen's
// button, the curve, his own hand and the clean copy. A stand-in answers for the model, so nothing is ever sent to one.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { startApp } from "./app.mjs";
import { gone, lifted } from "./notesPen.js";
import { fraction, line, write } from "./handwriting.js";
import { bounds, pointsOf } from "../src/lib/notesCanvas.ts";

const VIEW = { width: 1536, height: 830 }, LAVENDER = "#beafea";
let app, book;
before(async () => {
  app = await startApp();
  book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic" })).id;
});
after(() => app?.stop());
const call = (path, body) => app.kitty.request(path, body);
const allow = (on) => call("/rika/hand", { handwriting: on });
const doc = (elements) => ({ version: 1, grid: false, snap: false, background: "blank", layers: [{ id: "default", name: "Drawing", visible: true, locked: false }], elements });
const said = (elements, text, latex = null, unsure = []) => ({ strokes: elements.map(({ id }) => id), text, latex, unsure });
async function note(title, elements, lines = []) {
  const { id, revision = 1 } = await call("/notes/pages", { notebook_id: book, title });
  await call(`/notes/pages/${id}`, { revision, title, document: doc(elements) });
  if (lines.length) await call(`/notes/pages/${id}/hand`, { lines, revision: revision + 1 });
  return id;
}
/** Page `id` open for drawing. `answer(request)`: what Rika says, or an Error; what she is asked goes to `asked`, the lines given to a reader to `read`. */
async function open(t, id, answer = () => ({ result: "", says: "A formula." }), options = {}) {
  const asked = [], read = [];
  const { page, problems, context } = await app.open(`notes/${id}`, {
    viewport: VIEW, ...options,
    async setup(context) {
      await context.route("**/api/rika/hand/ask", async (route) => {
        const body = route.request().postDataJSON();
        asked.push(body);
        const made = await answer(body, asked.length);
        await route.fulfill({ json: made instanceof Error ? { task: { id: "e".repeat(32), status: "failed", error: made.message } } : { answer: made } });
      });
      await context.route("**/api/rika/hand/read", async (route) => { read.push(route.request().postDataJSON()); await route.fulfill({ status: 409, json: { error: "busy" } }); });
    },
  });
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  const canvas = page.getByLabel(/^Infinite drawing canvas/);
  await canvas.waitFor();
  await page.waitForFunction(() => document.querySelector(".canvas-stage")?.clientWidth > 300);
  await canvas.focus();
  const give = (samples) => canvas.evaluate((node, samples) => {
    const box = node.getBoundingClientRect(), now = performance.now();
    dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => [now + t, box.left + x, box.top + y, ...more]) } }));
  }, samples);
  /** The pen draws this line and rests at its end for so long before it lifts. */
  const draw = async (points, rest = 0) => {
    const samples = points.map(([x, y], i) => [i * 8, x, y, 0.5 + (i % 2) * 0.002, 0, 0, 1]);
    if (!rest) { await give(lifted(samples)); return; }
    await give(samples);
    await page.waitForTimeout(rest);
    const [, x, y] = samples.at(-1);
    await give([[0, x, y, 0, 0, 0, 0]]);
  };
  const tap = ({ x, y, w, h }) => canvas.evaluate((node, detail) => node.dispatchEvent(new CustomEvent("kitty:ask", { bubbles: true, detail })), { x: x + w / 2, y: y + h / 2 });
  const elements = async () => { await canvas.focus(); await page.keyboard.press("Control+s"); await page.waitForTimeout(500); return (await call(`/notes/pages/${id}`)).document.elements; };
  const more = async (name) => { await page.getByRole("button", { name: "More canvas tools" }).click(); await page.getByRole("button", { name, exact: true }).click(); };
  return { page, canvas, give, draw, tap, asked, read, elements, more };
}
/** A loop around these, as a hand draws it. */
const around = (elements, by = 16) => {
  const { x, y, w, h } = bounds(elements), [cx, cy] = [x + w / 2, y + h / 2];
  return Array.from({ length: 60 }, (_, i) => { const a = -2.3 + (i / 59) * Math.PI * 2.08, wide = (v) => Math.sign(v) * Math.abs(v) ** 0.75; return [cx + wide(Math.cos(a)) * (w / 2 + by), cy + wide(Math.sin(a)) * (h / 2 + by)]; });
};
const REST = 750;
async function until(check, what, seconds = 8) {
  for (let i = 0; i < seconds * 20; i++) { if (await check()) return; await new Promise((next) => setTimeout(next, 50)); }
  assert.fail(`timed out: ${what}`);
}

describe("a loop that is held still", () => {
  test("asks about what is in it, with its picture and its reading alone; the answer stands beside it and goes with a press", async (t) => {
    await allow(true);
    const formula = write("F=ma", 200, 200, 50), other = write("some words", 200, 480, 40), id = await note("Loop", [...formula, ...other], [said(formula, "F=ma", "F=ma"), said(other, "some words")]);
    let go;
    const { page, draw, asked, elements } = await open(t, id, () => new Promise((done) => { go = () => done({ result: "\\frac{F}{m}", says: "Newton. Force is $ma$." }); }));
    await draw(around(formula), REST);
    const dot = page.getByRole("status", { name: "Rika is looking" });
    await dot.waitFor();
    await until(() => go, "she was asked");
    assert.deepEqual(Object.keys(asked[0]).sort(), ["page", "picture", "reading", "spot"]);
    assert.deepEqual([asked[0].page, asked[0].reading], [id, "F=ma"]);
    go();
    const answer = page.locator(".said");
    await answer.waitFor();
    assert.equal(await dot.count(), 0);
    const style = await answer.evaluate((node) => { const { fontSize, color } = getComputedStyle(node); return [fontSize, color, getComputedStyle(node.querySelector(".result")).color]; });
    assert.deepEqual(style, ["15px", "rgb(134, 134, 139)", "rgb(190, 175, 234)"]);
    const box = await answer.boundingBox(), room = bounds(formula), stage = await page.locator(".canvas-stage").boundingBox();
    assert.ok(Math.abs(box.x - stage.x - (room.x + room.w + 16 + 26)) < 12 && Math.abs(box.y + box.height / 2 - stage.y - (room.y + room.h / 2)) < 12, JSON.stringify([box, room]));
    assert.equal((await elements()).length, formula.length + other.length, "the loop is no ink");
    await gone(page);
    await page.mouse.click(stage.x + 1100, stage.y + 560);
    await until(async () => (await answer.count()) === 0, "a press beside it lets it go");
    assert.equal((await elements()).length, formula.length + other.length, "and leaves no dot");
  });

  test("an ordinary circle stays ink and asks nothing; one that goes on after a rest is ink again; one around nothing is drawn clean", async (t) => {
    await allow(true);
    const formula = write("F=ma", 200, 250, 50), id = await note("Circle", formula, [said(formula, "F=ma", "F=ma")]), { draw, give, page, asked, elements } = await open(t, id);
    await draw(around(formula));
    assert.equal((await elements()).length, formula.length + 1);
    const loop = around(formula, 34).map(([x, y], i) => [i * 8, x, y, 0.5 + (i % 2) * 0.002, 0, 0, 1]), [, x, y] = loop.at(-1);
    // A hand that rests trembles, so a loop has far more samples at its end than around it.
    await give([...loop, ...Array.from({ length: 120 }, (_, i) => [(loop.length + i) * 8, x + 0.4 * (i % 2), y, 0.5, 0, 0, 1])]);
    await page.waitForTimeout(REST);
    const wet = await page.locator("canvas.wet").evaluate((node) => {
      const { data, width } = node.getContext("2d").getImageData(0, 0, node.width, node.height);
      let from = Infinity, to = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 240 && Math.abs(data[i] - 190) < 6 && Math.abs(data[i + 2] - 234) < 6) { const at = (i / 4) % width; from = Math.min(from, at); to = Math.max(to, at); }
      return ((to - from) * node.clientWidth) / width;
    });
    assert.ok(Math.abs(wet - (bounds(formula).w + 68)) < 12, `all of the loop is lavender under the pen: ${wet}`);
    await give(lifted(Array.from({ length: 20 }, (_, i) => [i * 8, x + 4 + i * 4, y - i * 3, 0.5, 0, 0, 1])));
    const now = await elements();
    assert.equal(now.length, formula.length + 2);
    assert.notEqual(now.at(-1).color, LAVENDER);
    await draw(around([{ x: 800, y: 300, w: 200, h: 200 }]), REST);
    const clean = (await elements()).at(-1), far = pointsOf(clean).map(([px, py]) => Math.hypot(px - clean.w / 2, py - clean.h / 2));
    assert.ok(Math.max(...far) - Math.min(...far) < 0.06 * Math.max(...far), "a clean circle");
    assert.equal(asked.length, 0);
  });

  test("while the switch is off nothing is sent and nothing of it is there; only a tap of the pen's button says so, and leads to the switch", async (t) => {
    await allow(false);
    const formula = write("F=ma", 200, 250, 50), { draw, tap, page, asked, elements, canvas } = await open(t, await note("Off", formula));
    await draw(around(formula), REST);
    assert.equal((await elements()).length, formula.length + 1);
    await canvas.focus();
    await page.keyboard.press("Control+a");
    await page.getByRole("button", { name: "Selection actions" }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Ask Rika" }).count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "More canvas tools" }).click();
    assert.equal(await page.getByRole("button", { name: "Clean copy" }).count(), 0);
    await page.keyboard.press("Escape");
    await tap({ x: 1200, y: 100, w: 0, h: 0 });
    assert.deepEqual([asked.length, await page.locator(".asked").count()], [0, 0]);
    await tap(bounds(formula));
    const off = page.getByRole("link", { name: "Handwriting is off" });
    await off.waitFor();
    assert.equal(asked.length, 0);
    await draw([[900, 500], [960, 520], [1000, 500]]);
    await until(async () => (await page.locator(".asked").count()) === 0, "writing on lets go");
    // What was just written is saved a moment later; until then any way off the page asks first.
    assert.equal((await elements()).length, formula.length + 2);
    await tap(bounds(formula));
    await off.click();
    const own = page.getByLabel("Reads handwriting");
    await own.waitFor();
    assert.ok(await own.evaluate((node) => { const { top, bottom } = node.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }), "the switch is in sight");
    await own.click();
    await page.keyboard.press("Enter");
    await page.goBack();
    await canvas.waitFor();
    assert.equal(await page.locator(".asked").count(), 0, "the line waited on the page");
    await until(async () => { await tap(bounds(formula)); return asked.length > 0; }, "asks once it is on");
  });
});

test("the pen's lower button, pressed and let go over a formula with the tip in the air, asks about it; held, it is the ring and asks nothing", async (t) => {
  await allow(true);
  const words = write("late", 200, 250, 50), id = await note("Button", words, [said(words, "late")]);
  const { page, give, asked, elements } = await open(t, id, () => ({ result: "", says: "One word." }));
  const { x, y, w, h } = bounds(words), at = [x + w / 2, y + h / 2], hover = (t, held) => [t, ...at, 0, 0, 0, held];
  await give([hover(0, 0), hover(30, 2), hover(120, 0)]);
  await page.locator(".said").getByText("One word.").waitFor();
  assert.equal(asked.length, 1);
  assert.equal(asked[0].reading, "late");
  assert.equal(await page.locator(".ring").count(), 0, "no ring for a tap");
  await give([hover(0, 0), hover(30, 2)]);
  await page.locator(".ring").waitFor();
  await page.waitForTimeout(300);
  await give([hover(0, 2), hover(10, 0)]);
  await page.locator(".ring").waitFor({ state: "detached" });
  assert.equal(asked.length, 1, "the ring asks nothing");
  assert.equal((await elements()).length, words.length, "and nothing was written");
});
test("a tap of the pen's button asks about what lies under it, the menu about what is picked; a failure is one quiet line; writing on lets go", async (t) => {
  await allow(true);
  const late = write("late", 200, 250, 50), rest = write("cases", late.end + 44, 250, 50), words = [...late, ...rest], id = await note("Tap", words, [said(words, "late cases")]);
  const { page, canvas, tap, draw, asked, elements } = await open(t, id, (_, n) => (n === 1 ? new Error("No answer came. Ask again.") : { result: "", says: "Two words." }));
  await tap(bounds(rest));
  await page.getByText("No answer came. Ask again.").waitFor();
  assert.equal(asked[0].reading, "cases\nin the line: late cases");
  assert.equal(await page.getByRole("alert").count(), 0);
  await draw([[900, 500], [960, 520], [1000, 500]]);
  await until(async () => (await page.locator(".asked").count()) === 0, "writing on lets go");
  assert.equal((await elements()).length, words.length + 1);
  await tap({ x: 1200, y: 100, w: 0, h: 0 });
  await page.waitForTimeout(300);
  assert.equal(asked.length, 1, "nothing lies there");
  await canvas.focus();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Selection actions" }).click();
  await page.getByRole("menuitem", { name: "Ask Rika" }).click();
  await page.getByText("Two words.").waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await page.locator(".asked").count()) === 0, "Escape lets go");
});

describe("the curve", () => {
  const series = () => { const one = write("1+x+", 200, 330, 50), over = fraction("xx", "2", one.end, 330, 40); return [...one, ...over]; };
  const lavender = (page) => page.locator(".graph canvas").evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let sum = 0, count = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i + 2] > 200 && data[i] < 200) { sum += Math.floor(i / 4 / node.width); count++; } return { count, high: sum / Math.max(1, count) }; });
  test("grows beside a function, bends with a pulled number, and stays only when it is pulled onto the page, as Rika's", async (t) => {
    await allow(true);
    const formula = series(), id = await note("Curve", formula, [said(formula, "1+x+xx/2", "1+x+\\frac{xx}{2}")]), { page, draw, asked, read, elements, canvas } = await open(t, id, () => ({ result: "", says: "Three terms of a series." }));
    await draw(around(formula), REST);
    const graph = page.locator(".graph.shown");
    await graph.waitFor();
    await page.getByText("Three terms of a series.").waitFor();
    await page.waitForTimeout(700);
    const [box, says] = [await graph.boundingBox(), await page.locator(".said").boundingBox()];
    assert.ok(says.y >= box.y + box.height, "what she says stands under it");
    assert.deepEqual([box.width, box.height], [300, 230]);
    const before = await lavender(page), pulls = page.getByRole("slider", { name: "Number in the formula" });
    assert.ok(before.count > 250);
    assert.equal(await pulls.count(), 2);
    const two = await pulls.last().boundingBox(), [x, y] = [two.x + two.width / 2, two.y + two.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 78, { steps: 5 });
    await page.mouse.up();
    assert.equal(await pulls.last().getAttribute("aria-valuenow"), "5");
    assert.equal(await pulls.last().textContent(), "5");
    await until(async () => (await lavender(page)).high > before.high + 4, "a larger number under the bar makes it flatter");
    assert.equal((await elements()).length, formula.length, "nothing of it is on the page yet");
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 340, box.y + 240, { steps: 6 });
    await page.mouse.up();
    await until(async () => (await page.locator(".asked").count()) === 0, "the rest goes");
    const now = await elements(), kept = now.slice(formula.length);
    assert.ok(kept.length >= 4 && kept.every((e) => e.by === "rika" && e.group === kept[0].group), JSON.stringify(kept.map(({ by, color }) => [by, color])));
    assert.ok(kept.some((e) => e.color === LAVENDER));
    // Copied, moved and given another colour with everything else, it is Rika's as before; and nobody reads it as his writing.
    await canvas.focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+d");
    await page.keyboard.press("Control+a");
    await page.getByRole("button", { name: "Ink: Teal" }).first().click();
    const all = await elements(), [his, hers] = [all.filter((e) => !e.by), all.filter((e) => e.by)];
    assert.equal(hers.length, 2 * kept.length);
    assert.equal(his.length, 2 * formula.length);
    assert.ok(his.every((e) => e.color !== "#f4f1fa"), "his has the new colour");
    assert.deepEqual([...new Set(hers.map((e) => e.color))].sort(), [...new Set(kept.map((e) => e.color))].sort());
    await page.waitForTimeout(1500);
    assert.ok(read.every(({ lines }) => lines.length <= 2), "her strokes went to be read");
    assert.equal(asked.length, 1);
    // No file that leaves the app has it.
    const file = async (name) => { await page.getByRole("button", { name: "More", exact: true }).click(); const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name }).click()]); return readFile(await download.path(), "utf8"); };
    await page.keyboard.press("Escape");
    assert.ok(!(await file("Export as SVG")).includes(LAVENDER));
    assert.equal(JSON.parse(await file("Export page file")).document.elements.length, his.length);
  });

  test("a sign two readers saw differently is asked about first", async (t) => {
    await allow(true);
    const formula = write("y=x+9", 200, 300, 50), nine = formula.at(-1), doubt = { at: 4, to: 5, choices: ["9", "2"], strokes: [nine.id] }, id = await note("Open sign", formula, [said(formula, "y=x+9", "y=x+9", [doubt])]);
    const { page, draw } = await open(t, id);
    await draw(around(formula), REST);
    const choices = page.getByRole("group", { name: "Which sign is this?" }).getByRole("button");
    await choices.first().waitFor();
    assert.equal(await page.locator(".graph").count(), 0);
    await choices.last().click();
    await page.locator(".graph.shown").waitFor();
    assert.equal(await page.getByRole("slider", { name: "Number in the formula" }).getAttribute("aria-valuenow"), "2");
  });

  test("what is no function of one variable has none", async (t) => {
    await allow(true);
    const formula = write("F=ma", 200, 300, 50), { page, draw } = await open(t, await note("No curve", formula, [said(formula, "F=ma", "F=ma")]));
    await draw(around(formula), REST);
    await page.getByText("A formula.").waitFor();
    assert.equal(await page.locator(".graph").count(), 0);
  });
});

test("once every letter of the answer is known from his pages it stands in his hand, else in print; pulled onto the page it stays, as Rika's", async (t) => {
  await allow(true);
  const texts = ["the mass", "a mass", "at home", "the same", "ma to me"], rows = texts.map((text, i) => write(text, 160, 900 + i * 120, 34, { seed: 20 + i })), formula = write("F=ma", 200, 250, 50);
  const id = await note("His hand", [...formula, ...rows.flat()], [said(formula, "F=ma", "F=ma"), ...rows.map((row, i) => said(row, texts[i]))]);
  const { page, tap, canvas, elements } = await open(t, id, (_, n) => ({ result: "", says: n === 1 ? "The same mass. At home." : "The same width." }));
  await tap(bounds(formula));
  const hand = page.locator(".asked .hand");
  await hand.waitFor();
  assert.equal(await page.locator(".said").count(), 0);
  await page.waitForTimeout(2500);
  assert.ok(await hand.locator("canvas").evaluate((node) => node.getContext("2d").getImageData(0, 0, node.width, node.height).data.some((value, i) => i % 4 === 3 && value > 200)), "it is written");
  const box = await hand.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 160, { steps: 6 });
  await page.mouse.up();
  const kept = (await elements()).filter((e) => e.by);
  assert.ok(kept.length > 12 && kept.every((e) => e.by === "rika" && e.color === LAVENDER));
  await canvas.focus();
  await tap(bounds(formula));
  await page.locator(".said.placed").waitFor();
  assert.equal(await hand.count(), 0, "a w he never wrote");
});

describe("a clean copy", () => {
  test("stands beside his page, line level with line, once every open sign is settled, and changes nothing on it", async (t) => {
    await allow(true);
    const words = write("some words", 100, 160, 40), formula = write("y=x+9", 100, 330, 44), sketch = [line([140, 480], [340, 480], [340, 600], [140, 600], [140, 480])], hers = write("mass", 600, 330, 30).map((e) => ({ ...e, id: `r${e.id}`, by: "rika", color: LAVENDER }));
    const doubt = { at: 4, to: 5, choices: ["9", "q"], strokes: [formula.at(-1).id] }, id = await note("Copy", [...words, ...formula, ...sketch, ...hers], [said(words, "some wrods"), said(formula, "y=x+9", "y=x+9", [doubt])]);
    const { page, more, elements, canvas } = await open(t, id), before = await elements();
    let sent;
    await page.route("**/api/notes/clean-copy", async (route) => { sent = route.request().postDataJSON(); await route.continue(); });
    await more("Clean copy");
    const choices = page.getByRole("group", { name: "Which sign is this?" }).getByRole("button"), copy = page.getByRole("region", { name: "Clean copy" });
    await choices.first().waitFor();
    assert.equal(await copy.count(), 0, "it waits for the sign");
    await choices.first().click();
    await copy.waitFor();
    await page.waitForTimeout(1200);
    const lines = copy.locator(".line"), stage = await page.locator(".canvas-stage").boundingBox();
    assert.deepEqual(await lines.evaluateAll((all) => all.map((node) => (node.querySelector(".katex-html") ?? node).textContent)), ["some wrods", "y=x+9"], "what stands there, not what should");
    const half = await copy.boundingBox();
    assert.ok(Math.abs(half.x - stage.x - stage.width / 2) < 2);
    // Each stands as far into its half as his does, on the same height.
    const left = await lines.evaluateAll((all) => all.map((node) => node.getBoundingClientRect().left));
    assert.ok(Math.abs(left[0] - left[1]) < 6 && Math.abs(left[0] - half.x - 52) < 6, JSON.stringify([left, half]));
    const drawn = await copy.locator("canvas").evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let white = 0, lavender = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { if (data[i] > 225) white++; else if (data[i] > 180 && data[i + 1] < 185) lavender++; } return { white, lavender }; });
    assert.ok(drawn.white > 400, "his drawing is there");
    assert.equal(drawn.lavender, 0, "what Rika wrote is not");
    assert.deepEqual((await elements()).map(({ ink, x, y }) => [ink, x, y]), before.map(({ ink, x, y }) => [ink, x, y]));
    await page.getByRole("button", { name: "More canvas tools" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Clean copy as PDF" }).click()]);
    assert.equal(download.suggestedFilename(), "Copy.pdf");
    assert.equal((await readFile(await download.path())).subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(sent.sheets.map(({ lines }) => lines.map(({ words }) => words)), [["some wrods", "y=x+9"]]);
    assert.ok(!sent.sheets[0].drawn.ink.includes(LAVENDER) && !JSON.stringify(sent.sheets).includes("mass"));
    await canvas.focus();
    await page.keyboard.press("Escape");
    await until(async () => (await copy.count()) === 0, "Escape takes it away");
  });
});
