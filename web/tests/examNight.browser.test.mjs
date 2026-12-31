// The night before an exam, in the real app on made-up strokes: four words in the exam in the calendar, and what each opens to.
// In the demo a stand-in answers for the model, so nothing is ever sent to one.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { startApp } from "./app.mjs";
import { along, lifted } from "./notesPen.js";
import { fraction, line, write } from "./handwriting.js";
import { bounds, pointsOf } from "../src/lib/notesCanvas.ts";

const VIEW = { width: 1536, height: 830 }, NOW = Date.now(), DAY = 864e5;
const day = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let app, book, count = 0;
before(async () => {
  app = await startApp();
  book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic" })).id;
  await call("/rika/hand", { handwriting: true });
});
after(() => app?.stop());
const call = (path, body) => app.kitty.request(path, body);
const doc = (elements) => ({ version: 1, grid: false, snap: false, background: "blank", layers: [{ id: "default", name: "Drawing", visible: true, locked: false }], elements });
const said = (elements, text, latex = null) => ({ strokes: elements.map(({ id }) => id), text, latex, unsure: [] });
/** The strokes as they were written an hour ago, `i` minutes apart. */
let clock = NOW - 36e5;
const timed = (elements) => { const first = elements[0].at, from = (clock += 60_000); return Object.assign(elements.map((e) => ({ ...e, at: from + e.at - first })), { end: elements.end }); };
const boxed = (elements) => { const { x, y, w, h } = bounds(elements); return { id: `b${elements[0].id}`, kind: "box", layer: "default", x: x - 16, y: y - 16, w: w + 32, h: h + 32, color: "#beafea", fill: "none", width: 2.2, at: elements.at(-1).at + 500 }; };
/** A class of its own with an exam today, and `page(title, elements, lines)` for its drawing pages. */
async function course() {
  const name = `PHYS ${200 + ++count}`, { item: { id: subject } } = await call("/study/subjects", { action: "save", name, color: "#ee9ab0" });
  const event = (title) => call("/calendar/events", { title, calendar_id: "personal", timezone: "UTC", all_day: true, start: day(NOW), end: day(NOW + DAY), description: "", location: "", url: "", rrule: "", exdates: [], privacy: "default", busy: true, reminders: [], attendees: [], attachments: [], event_type: "default", google_options: {}, subject_id: subject, color: null });
  await event(`${name} exam`);
  return {
    name, subject, event,
    async page(title, elements, lines = []) {
      const { id, revision = 1 } = await call("/notes/pages", { notebook_id: book, title, subject_id: subject });
      await call(`/notes/pages/${id}`, { revision, title, document: doc(elements) });
      if (lines.length) await call(`/notes/pages/${id}/hand`, { lines, revision: revision + 1 });
      return id;
    },
  };
}
async function open(t, options = {}) {
  const { page, problems, context } = await app.open("calendar", { viewport: VIEW, ...options });
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  /** Presses an event of today and gives the words under its time once they are there. */
  const press = async (title, words = true) => {
    await page.locator("[data-event]", { hasText: title }).first().locator("button").first().click();
    await page.getByRole("dialog", { name: "Event" }).waitFor();
    if (words) await page.getByRole("group", { name: "From your pages" }).waitFor();
    else await page.waitForTimeout(900);
    return page.getByRole("group", { name: "From your pages" }).getByRole("button").allTextContents();
  };
  const choose = (word) => page.getByRole("group", { name: "From your pages" }).getByRole("button", { name: word, exact: true }).click();
  return { page, press, choose };
}
async function until(check, what, seconds = 8) {
  for (let i = 0; i < seconds * 20; i++) { if (await check()) return; await new Promise((next) => setTimeout(next, 50)); }
  assert.fail(`timed out: ${what}`);
}
const lit = (canvas) => canvas.evaluate((node) => { const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 3] > 150) n++; return n; });

test("an exam has the words that have something behind them, any other event none", async (t) => {
  const some = await course(), none = await course();
  await some.page("Words only", timed(write("some words", 100, 200, 34)));
  await some.event(`${some.name} homework due`);
  const { page, press } = await open(t);
  assert.deepEqual(await press(`${some.name} exam`), ["Replay"]);
  await page.keyboard.press("Escape");
  await until(async () => !(await page.getByRole("dialog", { name: "Event" }).count()), "it grew small");
  assert.deepEqual(await press(`${none.name} exam`, false), []);
  await page.keyboard.press("Escape");
  await until(async () => !(await page.getByRole("dialog", { name: "Event" }).count()), "it grew small");
  assert.deepEqual(await press(`${some.name} homework`, false), []);
});

describe("one sheet", () => {
  test("the formulas leave their pages once, one after another; a press shows where one is from, a second goes there and Back returns", async (t) => {
    const own = await course(), title = timed(write("late cases", 100, 120, 40)), force = timed(write("F=ma", 100, 300, 50)), other = timed(write("y=x+9", 100, 2400, 50));
    const first = await own.page("Motion", [...title, ...force, boxed(force)], [said(title, "late cases"), said(force, "F=ma", "F=ma")]), second = await own.page("Lines", other, [said(other, "y=x+9", "y=x+9")]);
    const { page, press, choose } = await open(t);
    assert.deepEqual(await press(`${own.name} exam`), ["One sheet", "Replay"]);
    await choose("One sheet");
    const pieces = page.locator(".piece"), waits = page.locator(".piece.waits");
    await pieces.first().waitFor();
    assert.deepEqual([await pieces.count(), await waits.count()], [3, 3], "they begin on their pages");
    await until(async () => (await waits.count()) === 0, "all are on their way");
    await page.waitForTimeout(1000);
    const sheet = await page.getByRole("region", { name: "Formulas" }).boundingBox();
    assert.deepEqual([Math.round(sheet.width), Math.round(sheet.height)], [600, 780]);
    const at = await pieces.evaluateAll((all) => all.map((node) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return [left, top, right, bottom]; }));
    assert.ok(at.every(([l, y, r, b], i) => l >= sheet.x && r <= sheet.x + 600 && y >= sheet.y && b <= sheet.y + 780 && (!i || y > at[i - 1][1])), JSON.stringify(at));
    assert.deepEqual(await pieces.evaluateAll((all) => all.map((node) => node.getAttribute("aria-label"))), ["Heading from Motion", "Formula from Motion", "Formula from Lines"]);
    await pieces.nth(2).click();
    const box = await page.locator(".field > svg rect").boundingBox(), small = await page.locator("canvas.small").nth(1).boundingBox();
    assert.ok(box.x > small.x - 4 && box.y > small.y - 4 && box.x + box.width < small.x + small.width + 4, "the line leads to its page");
    assert.equal(await page.evaluate(() => location.hash), "#calendar");
    await pieces.nth(2).click();
    await page.waitForFunction((id) => location.hash === `#notes/${id}`, second);
    const canvas = page.getByLabel(/^Infinite drawing canvas/);
    await canvas.waitFor();
    await until(async () => (await lit(canvas)) > 300, "far down on its page it is in sight");
    await page.goBack();
    await pieces.first().waitFor();
    assert.equal(await waits.count(), 0, "it is no film to sit through again");
    await page.keyboard.press("Escape");
    await page.locator("[data-event]").first().waitFor();
    assert.equal(await page.locator(".night").count(), 0);
    assert.ok(first);
  });

  test("it is saved as a PDF on letter paper", async (t) => {
    const own = await course(), force = timed(write("F=ma", 100, 300, 50));
    await own.page("Motion", [...force, boxed(force)]);
    const { page, press, choose } = await open(t, { reducedMotion: "reduce" });
    await press(`${own.name} exam`);
    await choose("One sheet");
    await page.locator(".piece").first().waitFor();
    assert.equal(await page.locator(".piece.waits").count(), 0, "with reduced motion they are there");
    await page.getByRole("region", { name: "Formulas" }).hover();
    await page.getByRole("button", { name: "Sheet actions" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save as PDF" }).click()]);
    assert.equal(download.suggestedFilename(), `${own.name} one sheet.pdf`);
    assert.equal((await readFile(await download.path())).subarray(0, 5).toString(), "%PDF-");
    await page.evaluate(() => { window.print = () => { window.printed = document.querySelector(".kitty-print svg")?.outerHTML; }; });
    await page.keyboard.press("Control+p");
    await until(() => page.evaluate(() => window.printed), "it was printed");
    const svg = await page.evaluate(() => window.printed);
    assert.match(svg, /width="816" height="1056"/);
    assert.equal(svg.match(/<path/g).length, force.length);
    assert.ok(!svg.includes("<text"), "nothing on it that he did not write");
  });
});

test("replay: the pages write themselves, a press stops them, and the line is pulled to any moment", async (t) => {
  const own = await course();
  await own.page("First", timed(write("some words", 100, 200, 40)));
  await own.page("Second", timed(write("late cases", 100, 200, 40)));
  const { page, press, choose } = await open(t);
  await press(`${own.name} exam`);
  await choose("Replay");
  const time = page.getByRole("slider", { name: "Time" }), now = async () => Number(await time.getAttribute("aria-valuenow")), sheets = page.locator(".leaf"), front = page.locator(".leaf.on canvas").first();
  assert.equal(await time.getAttribute("aria-valuemax"), "240");
  await until(async () => (await now()) >= 2, "it plays by itself");
  await page.mouse.click(700, 300);
  const stopped = await now();
  await page.waitForTimeout(1300);
  assert.equal(await now(), stopped);
  const box = await time.boundingBox(), at = (part) => page.mouse.move(box.x + box.width * part, box.y + 1);
  await at(0.2);
  await page.mouse.down();
  await at(0.3);
  await until(async () => Math.abs((await now()) - 72) <= 1, "it was pulled");
  await page.waitForTimeout(100);
  const early = await lit(front), first = await sheets.first().evaluate((node) => node.classList.contains("on"));
  await at(0.9);
  await until(async () => Math.abs((await now()) - 216) <= 1, "and further");
  // The page follows its time by a frame.
  await until(async () => (await sheets.first().evaluate((node) => node.classList.contains("on"))) !== first, "the second page is there");
  await at(0.15);
  await until(async () => Math.abs((await now()) - 36) <= 1, "and back");
  await page.waitForTimeout(100);
  const back = await lit(front);
  assert.ok(back > 0 && back < early, `less of the first page is written: ${back}, ${early}`);
  await page.mouse.up();
  await page.waitForTimeout(1200);
  assert.ok(Math.abs((await now()) - 36) <= 1, "it was stopped before");
  await page.keyboard.press("End");
  await until(async () => (await now()) === 240, "to its end");
  await page.keyboard.press("Space");
  await until(async () => (await now()) < 5, "and from the beginning again");
});

test("corrected: what he struck out beside what came instead; and what he erases and writes again is kept from then on", async (t) => {
  const own = await course(), wrong = write("late cases", 100, 200, 34), { x, y, w, h } = bounds(wrong), rule = line([x - 6, y + h * 0.55], [x + w + 6, y + h * 0.52]), right = write("the same", 100, 300, 34);
  const id = await own.page("Second thoughts", timed([...wrong, rule, ...right])), { page, press, choose } = await open(t);
  assert.deepEqual(await press(`${own.name} exam`), ["Replay", "Corrected"]);
  await choose("Corrected");
  const pairs = page.locator(".pairs button");
  await pairs.first().waitFor();
  assert.equal(await pairs.count(), 1);
  const [struck, instead] = await Promise.all([0, 1].map((i) => pairs.first().locator("canvas").nth(i).boundingBox()));
  assert.ok(Math.abs(struck.x + struck.width - (768 - 34 + 4)) < 2 && Math.abs(instead.x - (768 + 34 - 4)) < 2, JSON.stringify([struck, instead]));
  assert.equal(await pairs.first().locator("canvas").first().evaluate((node) => getComputedStyle(node).opacity), "0.5");
  await pairs.first().click();
  await page.waitForFunction((id) => location.hash === `#notes/${id}`, id);
  const canvas = page.getByLabel(/^Infinite drawing canvas/);
  await canvas.waitFor();
  await page.waitForFunction(() => document.querySelector(".canvas-stage")?.clientWidth > 300);
  await page.waitForTimeout(500);
  await canvas.focus();
  const view = (await call(`/notes/pages/${id}`)).viewport, give = async (elements) => {
    for (const e of elements) {
      await canvas.evaluate((node, samples) => { const box = node.getBoundingClientRect(), now = performance.now(); dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => [now + t, box.left + x, box.top + y, ...more]) } })); }, Array.isArray(e) ? e : lifted(pointsOf(e).map(([px, py], i) => [i * 7, (e.x + px) * view.zoom + view.x, (e.y + py) * view.zoom + view.y, 0.5 + (i % 2) * 0.002, 0, 0, 1])));
      await page.waitForTimeout(20);
    }
  };
  const before = (await call(`/notes/pages/${id}`)).document.elements.length, over = ([ax, ay], [bx, by]) => lifted(along([ax * view.zoom + view.x, ay * view.zoom + view.y], [bx * view.zoom + view.x, by * view.zoom + view.y], 60));
  // The words that stand now go, and others come in their place.
  await page.keyboard.press("e");
  await give([over([90, 285], [right.end, 285])]);
  await page.keyboard.press("p");
  await give(write("a mass", 100, 300, 34));
  await until(async () => (await call(`/notes/pages/${id}`)).document.elements.length !== before, "it was saved");
  const pages = async () => (await call(`/notes/exam?subjects=${own.subject}&from=0&to=${Date.now() + DAY}`)).pages;
  await until(async () => (await pages())[0].rewritten.length === 1, "what he erased was kept");
  const gone = (await pages())[0].rewritten[0].strokes.map((e) => e.id), there = (await call(`/notes/pages/${id}`)).document.elements.map((e) => e.id);
  assert.ok(gone.length >= 6 && gone.every((one) => !there.includes(one)), "and is not on the page");
});

describe("new numbers", () => {
  const solved = (result) => {
    const mass = timed(write("m=4.20", 100, 150, 36)), force = timed(write("F=12.6", 500, 150, 36)), start = write("a=", 100, 320, 36), over = fraction("F", "m", start.end, 320, 34), end = write(`=${result}`, over.end, 320, 36), step = timed([...start, ...over, ...end]);
    return { elements: [...mass, ...force, ...step], lines: [said(mass, "", "m=4.20\\,kg"), said(force, "", "F=12.6\\,N"), said(step, "", `a=\\frac{F}{m}=${result}\\,m/s^{2}`)] };
  };
  test("a problem comes back with other numbers and without its results; one press lays his page beside it, with what comes out now", async (t) => {
    const own = await course(), wrong = solved("9.00"), right = solved("3.00");
    await own.page("Wrong", wrong.elements, wrong.lines);
    await own.page("Right", right.elements, right.lines);
    const { page, press, choose } = await open(t);
    assert.deepEqual(await press(`${own.name} exam`), ["One sheet", "Replay", "New numbers"]);
    await choose("New numbers");
    const problem = page.locator(".problem"), edge = page.getByRole("button", { name: "Your page and the results" }), beside = page.getByRole("region", { name: "Your page and the results" });
    await problem.waitFor({ timeout: 30_000 });
    const numbers = async () => { const [, m, F] = /^m = ([\d.]+) kg, F = ([\d.]+) N. What is a\?$/.exec(await problem.textContent()); return [m, F]; };
    const seen = new Set();
    for (let i = 0; i < 2; i++) {
      const [m, F] = await numbers();
      seen.add(`${m} ${F}`);
      assert.ok(m !== "4.20" && F !== "12.6" && m.split(".")[1].length === 2, `${m} ${F}`);
      assert.deepEqual(await problem.locator("b").evaluateAll((all) => all.map((node) => [node.textContent, getComputedStyle(node).color])), [[`${m} kg`, "rgb(190, 175, 234)"], [`${F} N`, "rgb(190, 175, 234)"]]);
      assert.deepEqual(await problem.evaluate((node) => { const { fontSize, left } = getComputedStyle(node); return [fontSize, left]; }), ["17px", "60px"]);
      assert.equal(await beside.count(), 0, "nothing is given away");
      if (i) await page.keyboard.press("m"); else await edge.click();
      await beside.waitFor();
      const result = await beside.getByRole("listitem").allTextContents();
      assert.equal(result.length, 1);
      assert.ok(Math.abs(Number(result[0].replace(" m/s²", "")) - Number(F) / Number(m)) < 0.0051, `${F}/${m} is no ${result[0]}`);
      await until(async () => (await lit(beside.locator("canvas"))) > 200, "his page is there");
      if (!i) await beside.getByRole("button", { name: "Next" }).click();
      if (!i) await problem.waitFor();
    }
    assert.equal(seen.size, 2, "the next ones are others");
    await page.mouse.move(150, 500);
    await page.mouse.down();
    await page.mouse.move(400, 520, { steps: 8 });
    await page.mouse.up();
    await until(async () => (await lit(page.getByLabel("Room to work the problem"))) > 100, "there is room to write");
    const all = (await call(`/notes/exam?subjects=${own.subject}&from=0&to=${Date.now() + DAY}`)).pages;
    assert.deepEqual(all.map((one) => [one.title, one.elements.length, Object.values(one.asked)]), [["Wrong", wrong.elements.length, [0]], ["Right", right.elements.length, [1]]], "none of it went to a page");
  });

  test("where no problem comes out right there is none, and the word is gone", async (t) => {
    const own = await course(), wrong = solved("9.00");
    await own.page("Wrong", wrong.elements, wrong.lines);
    const { page, press, choose } = await open(t);
    assert.ok((await press(`${own.name} exam`)).includes("New numbers"));
    await choose("New numbers");
    await page.getByRole("status").getByText("None of these pages has a problem whose numbers come out.").waitFor({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await page.locator("[data-event]").first().waitFor();
    assert.deepEqual(await press(`${own.name} exam`), ["One sheet", "Replay"]);
  });
});
