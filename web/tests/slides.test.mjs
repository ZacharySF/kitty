// What lies under the pen (src/lib/notesCanvas.ts, src/lib/ink/slides.ts): the papers, the slides of a PDF, and the marker's
// place among the words.
// node --experimental-strip-types --test tests/slides.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { SQUARE, bounds, emptyDocument, exportSVG, fit, gridStep, inkElement, ordered, pagePainter, paperPattern, sheetsOf, wetBlend } from "../src/lib/notesCanvas.ts";
import { SlideShow, drawSlide, laidOut, middleSlide } from "../src/lib/ink/slides.ts";

const VOID = "#000000", file = "a".repeat(32);
const stroke = (id, x, y, long, more = {}) => inkElement({ id, kind: "pen", nib: "even", layer: "default", color: "#ffffff", fill: "none", width: 3, ...more }, [x, y, 1], Float32Array.from([0, 0, 0.5, 0, 0, 0, long, 0, 0.5, 0, 0, 200]), 1);
const band = (id, x, y, long) => stroke(id, x, y, long, { kind: "highlighter", nib: "band", width: 17, color: "#beafea" });
const box = (id, kind, x, y, more = {}) => ({ id, kind, layer: "default", x, y, w: 200, h: 100, color: "#ffffff", fill: "none", width: 1, ...more });
/** A canvas that writes down what is filled, in whole pixels, at 1.25 pixels a CSS pixel. */
function recorder(ratio = 1.25) {
  const rects = [], images = [];
  let at = { a: ratio, b: 0, c: 0, d: ratio, e: 0, f: 0 };
  const kept = [];
  const ctx = { getTransform: () => at, setTransform: (a, b, c, d, e, f) => { at = { a, b, c, d, e, f }; }, save: () => kept.push(at), restore: () => { at = kept.pop(); },
    fillRect: (x, y, w, h) => rects.push([ctx.fillStyle, x, y, w, h]), drawImage: (...all) => images.push(all.slice(1)) };
  return { ctx, rects, images };
}

test("a new page is plain black", () => {
  assert.equal(paperPattern(emptyDocument()), "blank");
  const { ctx, rects } = recorder();
  pagePainter(emptyDocument(), new Map(), "#fff", VOID).ground(ctx, { x: 0, y: 0, zoom: 1 }, 400, 300);
  assert.deepEqual(rects, [[VOID, 0, 0, 400, 300]]);
});

test("the engineering pad has faint green squares of 5 mm, every fifth line a little stronger, on whole pixels at any zoom", () => {
  const doc = { ...emptyDocument(), background: "engineering" };
  assert.equal(SQUARE, 26);
  assert.equal(gridStep(doc), 26);
  assert.equal(gridStep(emptyDocument()), 25);
  const lines = (view, ratio) => { const { ctx, rects } = recorder(ratio); pagePainter(doc, new Map(), "#fff", VOID).ground(ctx, view, 260, 130); return rects.slice(1); };
  const all = lines({ x: 0, y: 0, zoom: 1 }, 1), upright = all.filter(([, , y, , h]) => y === 0 && h === 130);
  assert.deepEqual(upright.filter(([tone]) => tone === "#1c4430").map(([, x]) => x), [0, 130, 260]);
  assert.deepEqual(upright.filter(([tone]) => tone === "#0f2418").map(([, x]) => x), [26, 52, 78, 104, 156, 182, 208, 234]);
  for (const view of [{ x: 13.2, y: -7.6, zoom: 1.37 }, { x: 3, y: 5, zoom: 6 }]) for (const [, x, y, w, h] of lines(view, 1.25)) assert.ok([x, y].every(Number.isInteger) && Math.min(w, h) >= 1 && Number.isInteger(Math.min(w, h)), `${[x, y, w, h]}`);
  // Far out the squares go and the fifths stay, then those too.
  assert.ok(lines({ x: 0, y: 0, zoom: 0.15 }).every(([tone]) => tone === "#1c4430"));
  assert.equal(lines({ x: 0, y: 0, zoom: 0.03 }).length, 0);
});

test("a pattern from before is still drawn", () => {
  for (const background of ["lined", "grid", "dotted", "cornell"]) assert.equal(paperPattern({ ...emptyDocument(), background }), background);
});

test("the marker lies behind the words of its layer, on whatever would hide it, and one from before where it was", () => {
  const order = (...elements) => ordered({ ...emptyDocument(), elements }).map((e) => e.id);
  assert.deepEqual(order(stroke("a", 0, 0, 50), stroke("b", 0, 9, 50), band("m", 0, 4, 60), band("n", 0, 14, 60), stroke("c", 0, 20, 50)), ["m", "n", "a", "b", "c"]);
  assert.deepEqual(order(stroke("a", 0, 0, 50), box("picture", "image", 0, 0, { attachment: "x" }), stroke("b", 0, 9, 50), band("m", 0, 4, 60)), ["a", "picture", "m", "b"]);
  assert.deepEqual(order(box("note", "sticky", 0, 0), band("m", 0, 4, 60)), ["note", "m"]);
  assert.deepEqual(order(box("frame", "rect", 0, 0), band("m", 0, 4, 60)), ["m", "frame"]);
  const { nib: _, ...before } = band("old", 0, 4, 60);
  assert.deepEqual(order(stroke("a", 0, 0, 50), before), ["a", "old"]);
});

test("the words of a slide keep their colour under the marker, too", async () => {
  const slides = laidOut(file, [[960, 720], [960, 720]], []), doc = { ...emptyDocument(), slides, elements: [band("m", 100, 100, 200), band("n", 100, 900, 200), band("o", 1100, 100, 200)] };
  const shown = [{ slide: slides[0], pieces: [], light: false }, { slide: { ...slides[1], own: true }, pieces: [], light: true }];
  assert.equal(wetBlend(doc, shown, 100, 100, VOID), "lighten");
  assert.equal(wetBlend(doc, shown, 100, 900, VOID), "multiply");
  assert.equal(wetBlend({ ...doc, elements: [box("note", "sticky", 90, 90)] }, shown, 100, 100, VOID), "source-over");
  assert.equal(wetBlend(emptyDocument(), [], 5, 5, "#ffffff"), "multiply");
  const svg = await exportSVG(doc, VOID, shown, async (slide) => `data:,${slide.page}`);
  assert.deepEqual([...svg.matchAll(/mix-blend-mode:(\w+)/g)].map((found) => found[1]), ["lighten", "multiply"]);
  assert.ok(svg.indexOf('href="data:,2"') < svg.indexOf("<path"), "a slide covers the ink");
});

test("the pages of a PDF lie one below the other with room beside them, below what is there", () => {
  const first = laidOut(file, [[960, 720], [612, 792]], []);
  assert.deepEqual(first.map(({ x, y, w, h, page }) => [x, y, w, h, page]), [[48, 58, 934, 701, 1], [48, 807, 934, 1209, 2]]);
  const more = laidOut("b".repeat(32), [[4, 3]], [...first, { x: 0, y: 2100, w: 5, h: 100 }], first);
  assert.deepEqual([more[0].x, more[0].y], [48, 2248]);
  assert.equal(middleSlide(first, { x: 0, y: 0, zoom: 1 }, 1536, 830), 0);
  assert.equal(middleSlide(first, { x: 0, y: -700, zoom: 1 }, 1536, 830), 1);
  assert.equal(middleSlide([], { x: 0, y: 0, zoom: 1 }, 1536, 830), -1);
  assert.ok(fit(first, 800, 600).zoom < 0.3 && bounds(first).h === 1958);
});

test("a picture made for its size is laid on whole pixels and not stretched", () => {
  const slide = { file, page: 1, x: 48, y: 58, w: 934, h: 701 }, wide = Math.round(934 * 1.1 * 1.25), piece = (made, left, top) => ({ image: { width: 100, height: 80 }, wide: made, left, top });
  const draw = (...pieces) => { const { ctx, images } = recorder(); ctx.setTransform(1.375, 0, 0, 1.375, 20, 31); drawSlide(ctx, { slide, pieces, light: false }); return images; };
  assert.deepEqual(draw(piece(wide, 0, 0), piece(wide, 1024, 0)), [[86, 111, 100, 80], [1110, 111, 100, 80]]);
  assert.deepEqual(draw(piece(wide / 2, 0, 0)), [[86, 111, 200, 160]]);
  assert.deepEqual(draw(), []);
});

test("the sharp parts that came before the whole slide stay when it comes", async (t) => {
  const asked = [], waiting = [];
  t.mock.method(globalThis, "fetch", (path) => { asked.push(path); return new Promise((done) => waiting.push(() => done(new Response("picture")))); });
  globalThis.createImageBitmap = async () => ({ width: 100, height: 100, close() {} });
  globalThis.document ??= { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(1024) }) }) }) };
  const until = async (is) => { while (!is()) await new Promise((r) => setTimeout(r)); };
  const slide = { file, page: 1, x: 0, y: 0, w: 934, h: 525 }, look = () => show.look({ x: 0, y: 0, zoom: 4 }, 800, 600, 1), show = new SlideShow(look, () => assert.fail("a picture was lost"));
  show.take([slide], true);
  look();
  await until(() => waiting.length === 2);
  waiting[1]();
  await until(() => show.shown[0].pieces.length === 1);
  waiting[0]();
  await until(() => show.shown[0].pieces.some((piece) => piece.wide !== 3736));
  assert.deepEqual(show.shown[0].pieces.map((piece) => piece.wide === 3736), [false, true]);
  assert.equal(asked.length, new Set(asked).size, `${asked}`);
  show.stop();
});

test("an export has a sheet for each slide, and all that is written is on one of them", async () => {
  const slides = laidOut(file, [[960, 720], [960, 720]], []);
  slides[1].own = true;
  const doc = { ...emptyDocument(), slides, elements: [stroke("beside", 1000, 200, 300), stroke("on", 100, 900, 50), stroke("below", 100, 2000, 50), { ...band("m", 100, 100, 200) }] };
  const sheets = await sheetsOf(doc, VOID, slides.map((slide) => ({ slide, pieces: [], light: !!slide.own })));
  assert.equal(sheets.length, 3);
  assert.deepEqual(sheets.map((sheet) => sheet.slides.map(({ page, dark }) => [page, dark])), [[[1, true]], [[2, false]], []]);
  assert.deepEqual(sheets.map((sheet) => (sheet.ink.match(/<path/g) ?? []).length), [2, 1, 1]);
  assert.ok(new Set(sheets.map((sheet) => sheet.w)).size === 1 && sheets[0].w > 1300 && sheets[0].slides[0].x === 24);
  // How the marker blends reaches a PDF only through its opacity.
  assert.ok(sheets[0].ink.includes('fill-opacity="0.381"') && !sheets[0].ink.includes("mix-blend"));
});
