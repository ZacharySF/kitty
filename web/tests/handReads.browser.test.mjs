// What is read of the handwriting, in the real app on made-up strokes: a stand-in answers for the model, so nothing is ever
// sent to one. The page that writes, the field that finds, and the calendar an underlined date goes to.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { openSearch, startApp } from "./app.mjs";
import { along, gone, lifted } from "./notesPen.js";
import { fraction, line, write } from "./handwriting.js";
import { pointsOf } from "../src/lib/notesCanvas.ts";

const VIEW = { width: 1536, height: 830 }, LAVENDER = [190, 175, 234];
let app, book;
before(async () => {
  app = await startApp();
  book = (await app.kitty.request("/notes/notebooks", { title: "Synthetic" })).id;
});
after(() => app?.stop());
const call = (path, body) => app.kitty.request(path, body);
const allow = (on) => call("/rika/hand", { handwriting: on });
const doc = (elements) => ({ version: 1, grid: false, snap: false, background: "blank", layers: [{ id: "default", name: "Drawing", visible: true, locked: false }], elements });
async function note(title, elements) {
  const { id, revision = 1 } = await call("/notes/pages", { notebook_id: book, title });
  await call(`/notes/pages/${id}`, { revision, title, document: doc(elements) });
  return id;
}
/** Page `id` open for drawing. `answer(lines, request)` stands in for the model; what it is asked goes to `asked`. */
async function open(t, id, answer = () => [], options = {}) {
  const asked = [], tasks = new Map();
  let most = 0, under = 0;
  const { page, problems, context } = await app.open(`notes/${id}`, {
    viewport: VIEW, timezoneId: "America/Chicago", ...options,
    async setup(context) {
      await context.route("**/api/rika/hand/read", async (route) => {
        const body = route.request().postDataJSON(), task = `${asked.length + 1}`.padStart(32, "0");
        asked.push(body);
        most = Math.max(most, ++under);
        tasks.set(task, Promise.resolve(answer(body.lines, asked.length - 1)).then((lines) => { under--; return lines; }));
        await route.fulfill({ json: { task: { id: task, status: "running" } } });
      });
      await context.route("**/api/tasks/0*", async (route) => {
        const id = route.request().url().split("/").at(-1);
        await route.fulfill({ json: { id, status: "completed", result: { lines: await tasks.get(id) } } });
      });
    },
  });
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  const canvas = page.getByLabel(/^Infinite drawing canvas/);
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  await canvas.waitFor();
  await page.waitForFunction(() => document.querySelector(".canvas-stage")?.clientWidth > 300);
  await canvas.focus();
  /** The pen writes these strokes, as the desktop hands them to the page. */
  const give = async (...strokes) => {
    for (const samples of strokes) {
      await canvas.evaluate((node, samples) => {
        const box = node.getBoundingClientRect(), now = performance.now();
        dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => [now + t, box.left + x, box.top + y, ...more]) } }));
      }, samples);
      await page.waitForTimeout(20);
    }
  };
  const elements = async () => (await call(`/notes/pages/${id}`)).document.elements;
  return { page, canvas, give, asked, elements, most: () => most };
}
/** Made-up strokes as a pen gives them. */
const pen = (elements) => elements.map((e) => lifted(pointsOf(e).map(([x, y], i) => [i * 7, e.x + x, e.y + y, 0.5 + (i % 2) * 0.002, 0, 0, 1])));
const words = (text) => (lines) => lines.map(({ n }) => ({ n, text, readings: [] }));
const formula = (...readings) => (lines) => lines.map(({ n }) => ({ n, text: readings[0], readings }));
async function until(check, what, seconds = 8) {
  for (let i = 0; i < seconds * 20; i++) { if (await check()) return; await new Promise((next) => setTimeout(next, 50)); }
  assert.fail(`timed out: ${what}`);
}
/** Whether the canvas over the page has print on it. */
const printed = (page) => page.evaluate(([r, g, b]) => {
  const canvas = document.querySelector("canvas.wet"), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 240 && Math.abs(data[i] - r) < 6 && Math.abs(data[i + 1] - g) < 6 && Math.abs(data[i + 2] - b) < 6) return true;
  return false;
}, LAVENDER);
const read = async (page, id) => until(async () => (await call(`/notes/pages/${id}/hand`)).lines.length, "it was read and kept");
const unsure = (page) => page.getByRole("button", { name: "Which sign is this?" });

describe("when it is read", () => {
  test("off, nothing is sent and nothing stands on the page", async (t) => {
    await allow(false);
    const { page, give, asked } = await open(t, await note("Off", write("some words", 100, 200, 34)), words("some words"));
    await give(...pen(write("more", 100, 320, 34)));
    await page.waitForTimeout(2500);
    assert.deepEqual([asked.length, await page.locator(".read").count()], [0, 0]);
  });

  test("lines collect while he writes and go together; one request is under way, and what comes meanwhile waits for the next", async (t) => {
    await allow(true);
    const waiting = [], { page, give, asked, most } = await open(t, await note("Collect", []), (lines) => new Promise((done) => waiting.push(() => done(words("words")(lines)))));
    await give(...pen(write("one line", 100, 150, 34)));
    await page.waitForTimeout(500);
    await give(...pen(write("and one", 100, 280, 34)));
    await until(() => asked.length === 1, "the pen rested");
    assert.equal(asked[0].lines.length, 2);
    assert.deepEqual(Object.keys(asked[0]).sort(), ["lines", "picture", "quiet"], "more than the lines went out");
    await give(...pen(write("a third", 100, 410, 34)));
    await page.waitForTimeout(1600);
    assert.equal(asked.length, 1, "a second request went out beside the first");
    waiting.shift()();
    await until(() => asked.length === 2, "the third line was read");
    assert.deepEqual([asked[1].lines.length, most()], [1, 1]);
    waiting.shift()();
  });

  test("ink that is moved stays read; ink that is erased loses its reading, and an Undo brings it back", async (t) => {
    await allow(true);
    const id = await note("Ink", write("F=ma", 200, 300, 50)), { page, canvas, give, asked, elements } = await open(t, id, formula("F=ma"));
    await give(lifted(along([600, 500], [700, 560])));
    await read(page, id);
    const kept = async () => (await call(`/notes/pages/${id}/hand`)).lines.filter((one) => one.latex && one.strokes.length > 3).length;
    const count = asked.length, before = (await elements()).length;
    await page.keyboard.press("Control+a");
    await give(lifted(along([260, 280], [300, 300])));
    await until(async () => (await elements())[0].x > 230, "it was moved");
    assert.equal(await kept(), 1);
    // Out of the way of the pen: it is chosen no more.
    await page.keyboard.press("Escape");
    await page.keyboard.press("e");
    await give(lifted(along([240, 200], [240, 330])));
    await until(async () => (await elements()).length < before && (await kept()) === 0, "the reading went with its ink");
    await canvas.focus();
    await page.keyboard.press("Control+z");
    await until(async () => (await kept()) === 1, "the reading came back with its ink");
    assert.ok(asked.length <= count + 1);
  });
});

describe("how it shows what it read", () => {
  test("a print fades in over the formula that is pointed at, and out again; words have none", async (t) => {
    await allow(true);
    const id = await note("Hover", [...write("F=ma", 200, 200, 50), ...write("some words", 200, 420, 40)]);
    const { page, give, canvas } = await open(t, id, (lines) => lines.map(({ n }) => (n === lines.length ? { n, text: "F=ma", readings: ["F=ma", "F=ma"] } : { n, text: "some words", readings: [] })));
    await give(lifted(along([900, 600], [960, 600])));
    await read(page, id);
    // The moment it turns into print is over.
    await page.waitForTimeout(1800);
    await gone(page);
    const box = await canvas.boundingBox(), print = page.locator(".read .print");
    await page.mouse.move(box.x + 280, box.y + 170);
    await page.mouse.move(box.x + 284, box.y + 172);
    await print.waitFor();
    assert.equal(await print.evaluate((node) => getComputedStyle(node).transitionDuration), "0.16s");
    assert.equal(await print.locator(".katex-html").textContent(), "F=ma");
    await page.mouse.move(box.x + 284, box.y + 400);
    await until(async () => (await print.count()) === 0, "the print went");
  });

  test("where two readers differ stands a dotted line under that sign alone; pressed and chosen it is settled, and his next 9 is not asked about", async (t) => {
    await allow(true);
    const four = write("x=9", 200, 200, 50), said = write("some words", 200, 620, 40), id = await note("Nine", [...four, ...said]);
    const { page, give, canvas, asked, elements } = await open(t, id, (lines, i) => (i ? formula("x=9", "x=q")(lines) : lines.map(({ n }) => (n < lines.length ? { n, text: n === 1 ? "" : "some words", readings: [] } : { n, text: "x=9", readings: ["x=9", "x=q"] }))));
    await give(lifted(along([900, 600], [960, 600])));
    await unsure(page).first().waitFor();
    const nine = four.at(-1), box = await canvas.boundingBox(), mark = await unsure(page).first().boundingBox();
    assert.ok(Math.abs(mark.x - box.x - nine.x + 4) < 3 && Math.abs(mark.width - nine.w - 8) < 4 && Math.abs(mark.y - box.y - nine.y - nine.h - 9) < 3, JSON.stringify([mark, nine.x, nine.y, nine.w, nine.h]));
    await unsure(page).first().click();
    const choices = page.getByRole("group", { name: "Which sign is this?" }).getByRole("button");
    assert.deepEqual(await choices.evaluateAll((all) => all.map((node) => [node.getAttribute("aria-label"), getComputedStyle(node).fontSize])), [["9", "26px"], ["q", "26px"]]);
    // Escape lets go of the question, not of the page.
    await unsure(page).first().focus();
    await page.keyboard.press("Escape");
    await until(async () => (await choices.count()) === 0, "Escape let go of the question");
    await unsure(page).first().click();
    await choices.nth(1).click();
    await until(async () => (await unsure(page).count()) === 0, "the question went");
    await until(async () => (await call(`/notes/pages/${id}/hand`)).lines.some((one) => one.latex === "x=q" && !one.unsure.length), "it was kept");
    // The words beside it are still those: only the one that is looked for is bright.
    const lit = () => canvas.evaluate((node, [x, y, w, h]) => { const { data } = node.getContext("2d").getImageData(x, y, w, h); return data.some((value, i) => i % 4 === 0 && value > 225); }, [195, 575, 90, 50]);
    assert.equal(await lit(), true);
    await (await openSearch(page)).fill("words");
    await until(async () => !(await lit()), "the word beside it is dim");
    await page.keyboard.press("Escape");
    await until(lit, "the page is as it was");
    await canvas.focus();
    const count = asked.length;
    await give(...pen(write("x=9", 200, 420, 60, { seed: 11 })));
    await until(() => asked.length > count, "the next one was read");
    await until(async () => (await call(`/notes/pages/${id}/hand`)).lines.filter((one) => one.latex === "x=q").length === 2, "the second was known");
    assert.equal(await unsure(page).count(), 0);
    assert.equal((await elements()).filter((e) => e.color !== "#f4f1fa").length, (await elements()).length - four.length - said.length, "what he wrote was changed");
  });

  test("when he stops writing the formula turns into print for a moment and back; if he goes on writing it does not", async (t) => {
    await allow(true);
    let hold = null;
    const id = await note("Moment", []), { page, give } = await open(t, id, (lines, i) => (i === 1 ? new Promise((done) => { hold = () => done(formula("x=2")(lines)); }) : formula("F=ma")(lines)));
    await give(...pen(write("F=ma", 200, 200, 50)));
    await until(() => printed(page), "it turned into print");
    await until(async () => !(await printed(page)), "it turned back");
    await give(...pen(write("x=2", 200, 400, 50)));
    await until(() => hold, "the second was asked about");
    await give(lifted(along([900, 600], [960, 600])));
    hold();
    for (let i = 0; i < 20; i++) { assert.equal(await printed(page), false, "it moved under the pen"); await page.waitForTimeout(50); }
  });

  test("with reduced motion nothing turns, and the print is there at once", async (t) => {
    await allow(true);
    const id = await note("Still", []), { page, give, canvas } = await open(t, id, formula("F=ma"), { reducedMotion: "reduce" });
    await give(...pen(write("F=ma", 200, 200, 50)));
    await read(page, id);
    for (let i = 0; i < 12; i++) { assert.equal(await printed(page), false); await page.waitForTimeout(50); }
    await page.waitForTimeout(1000);
    await gone(page);
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 280, box.y + 170);
    await page.mouse.move(box.x + 284, box.y + 172);
    await page.locator(".read .print").waitFor();
    assert.equal(await page.locator(".read .print").evaluate((node) => getComputedStyle(node).transitionDuration), "0s");
  });
});

describe("finding it", () => {
  test("the field shows the spot; opened, the word is bright and the rest dim until Escape", async (t) => {
    await allow(true);
    const late = write("late", 200, 1900, 50), cases = write("cases", late.end + 40, 1900, 50), id = await note("Far down", [...write("F=ma", 200, 200, 50), ...late, ...cases]);
    await call(`/notes/pages/${id}/hand`, { lines: [{ strokes: [...late, ...cases].map((e) => e.id), text: "late cases", latex: null, unsure: [] }], revision: null });
    const other = await note("Elsewhere", write("some words", 200, 200, 40)), { page, canvas } = await open(t, other);
    const field = await openSearch(page);
    await field.fill("late");
    const row = page.getByRole("group", { name: "By hand" }).getByRole("option");
    await row.waitFor();
    assert.match(await row.textContent(), /Far down/);
    await until(() => row.locator("canvas").evaluate((node) => node.getContext("2d").getImageData(0, 0, node.width, node.height).data.some((value) => value > 200)), "its picture was drawn");
    await row.click();
    await page.waitForFunction((id) => location.hash === `#notes/${id}`, id);
    const lit = () => canvas.evaluate((node) => {
      const { data } = node.getContext("2d").getImageData(0, 0, node.width, node.height), seen = { bright: 0, dim: 0 };
      for (let i = 0; i < data.length; i += 4) { if (data[i] > 225) seen.bright++; else if (data[i] > 50 && data[i] < 75) seen.dim++; }
      return seen;
    });
    let found = {};
    await until(async () => { found = await lit(); return found.bright > 300 && found.dim > 300; }, "the word was bright and the rest dim");
    await canvas.focus();
    await page.keyboard.press("Escape");
    await until(async () => (await lit()).bright > 1.6 * found.bright, "Escape gave the page back");
    assert.equal(await page.evaluate(() => location.hash), `#notes/${id}`);
  });
});

describe("a date is a date", () => {
  const under = (from, to, y) => lifted(along([from, y], [to, y + 2], 50));
  const entries = async (title) => {
    const { events, tasks } = await call(`/calendar?${new URLSearchParams({ start: new Date(Date.now() - 864e5).toISOString(), end: new Date(Date.now() + 12 * 864e5).toISOString() })}`);
    return [...events, ...tasks.filter((task) => !task.deleted)].filter((one) => one.title === title);
  };
  test("underlined, words that name a day become one entry; the line turns lavender, the day comes and goes; one Undo takes both back", async (t) => {
    await allow(true);
    const id = await note("Date", []), { page, give, canvas, elements } = await open(t, id, words("hand reads wed 5"));
    const own = write("some wen 5", 200, 250, 40);
    await give(...pen(own));
    await give(under(196, own.end, 280));
    const day = page.locator("aside.day.in");
    await day.waitFor();
    assert.match(await day.textContent(), /^Wed \d+/);
    assert.match(await day.textContent(), /Hand reads/);
    const [entry, ...more] = await entries("Hand reads");
    assert.deepEqual([more.length, new Date(entry.start).toLocaleTimeString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric" })], [0, "Wed 5 PM"]);
    await until(async () => (await elements()).at(-1).color === "#beafea", "the line turned");
    await until(async () => (await page.locator("aside.day.in").count()) === 0, "the day went");
    // The same words underlined again are the same entry.
    await give(under(200, own.end - 4, 288));
    await page.waitForTimeout(1800);
    assert.equal((await entries("Hand reads")).length, 1);
    await canvas.focus();
    await page.keyboard.press("Control+z");
    assert.equal((await entries("Hand reads")).length, 1);
    await page.keyboard.press("Control+z");
    await until(async () => (await entries("Hand reads")).length === 0, "the entry went with its line");
    await until(async () => (await elements()).length === own.length, "the line went");
    await page.keyboard.press("Control+Shift+z");
    await until(async () => (await entries("Hand reads")).length === 1, "a Redo brought it back");
    await until(async () => (await call(`/notes/pages/${id}/hand`)).dates.length === 1, "the line knows its entry again");
    await page.waitForTimeout(200);
    await give(lifted(along([300, 281], [300.4, 281.2], 4)));
    await page.waitForFunction(() => location.hash === "#calendar");
    await page.locator(".thing", { hasText: "Hand reads" }).first().waitFor();
  });

  test("words without a day, a formula's bar and a line under nothing do nothing at all", async (t) => {
    await allow(true);
    const id = await note("None", []), { page, give, elements } = await open(t, id, words("some more words"));
    const own = write("some more", 200, 250, 40), before = (await call("/calendar")).tasks.length;
    await give(...pen(own));
    await give(under(196, own.end, 280));
    await give(under(700, 900, 500));
    await give(...pen(fraction("a+b", "2", 200, 500, 40)));
    await page.waitForTimeout(2200);
    assert.equal((await call("/calendar")).tasks.length, before);
    assert.equal(await page.locator("aside.day").count(), 0);
    assert.ok((await elements()).every((e) => e.color !== "#beafea"));
  });
});

test("the switch stands beside Files and omp and is off until it is turned on", async (t) => {
  await allow(false);
  const { page, problems, context } = await app.open("settings/rika", { viewport: VIEW });
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  const box = page.getByRole("checkbox", { name: /^Handwriting/ }).or(page.getByRole("switch", { name: /^Handwriting/ })).first();
  await box.waitFor();
  await page.getByText("What you write by hand goes to the model that reads it.").waitFor();
  assert.equal(await box.isChecked(), false);
  await box.click();
  await until(async () => (await call("/rika/hand")).handwriting, "it was turned on");
});
