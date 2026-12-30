// The two buttons of the pen on the drawing page, in a real browser against the notes harness: once as the desktop app hands
// its samples over (`kitty:pen`) and once as a browser's own pointer events, with every border between two gestures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STRIDE, unpack } from "../src/lib/ink/samples.ts";
import { heldOf } from "../src/lib/ink/press.ts";
import { along, canvas, open, picture, saved, setUp, tool } from "./notesPen.js";

setUp();
const TIP = 1, LOWER = 2, UPPER = 4;
const wait = (page, ms) => page.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), ms);
/** The same samples `[ms, x, y, pressure, tiltX, tiltY, buttons]` (`[ms]`: the pen has left) in either way they come. */
const WAYS = {
  "the desktop's samples": (page, samples) => canvas(page).evaluate((node, samples) => {
    const box = node.getBoundingClientRect(), now = performance.now();
    dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: samples.map(([t, x, y, ...more]) => (x === undefined ? [now + t] : [now + t, box.left + x, box.top + y, ...more])) } }));
  }, samples),
  "pointer events": (page, samples) => canvas(page).evaluate((node, samples) => {
    const box = node.getBoundingClientRect(), now = performance.now(), number = { 0: 0, 1: 2, 2: 1, 5: 5 };
    for (const [t, x, y, pressure = 0, tiltX = 0, tiltY = 0, buttons = 0] of samples) {
      const was = window.held ?? 0, changed = was ^ buttons, left = x === undefined;
      const type = left ? (was ? "pointercancel" : "pointerleave") : !was && buttons ? "pointerdown" : was && !buttons ? "pointerup" : "pointermove";
      const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, pointerType: "pen", clientX: box.left + (x ?? 0), clientY: box.top + (y ?? 0), pressure, tiltX, tiltY, buttons,
        button: type === "pointermove" && !changed ? -1 : number[Math.log2(changed & -changed)] ?? -1 });
      Object.defineProperty(event, "timeStamp", { value: now + t });
      window.held = buttons;
      node.dispatchEvent(event);
    }
  }, samples),
};
const line = (from, to, held, n = 20, t0 = 0) => along(from, to, n).map(([t, x, y, p]) => [t0 + t, x, y, held & TIP ? p : 0, 0, 0, held]);
const at = (x, y, held = 0, t = 0) => [t, x, y, held & TIP ? 0.5 : 0, 0, 0, held];
const stroke = (from, to, held = TIP) => [...line(from, to, held), at(...to, 0, 170)];
const pointsOf = ({ x, y, ink }) => { const { samples } = unpack(ink); return Array.from({ length: samples.length / STRIDE }, (_, i) => [x + samples[i * STRIDE], y + samples[i * STRIDE + 1]]); };
const ring = (page) => page.locator(".ring");
const asked = (page) => page.evaluate(() => { window.asked = []; document.addEventListener("kitty:ask", (event) => window.asked.push(event.detail)); });
const pressed = (page, name) => tool(page, name).getAttribute("aria-pressed");
const undone = async (page) => { await canvas(page).focus(); await page.keyboard.press("Control+z"); return (await saved(page)).elements; };
/** How bright the page and what lies over it are at a point. */
const light = (page, x, y) => canvas(page).evaluate((node, [x, y]) => Math.max(...[node, node.parentElement.querySelector("canvas.wet")].flatMap((one) => { const { data } = one.getContext("2d").getImageData(x - 2, y - 3, 5, 7); return Array.from({ length: data.length / 4 }, (_, i) => Math.round((data[i * 4] * data[i * 4 + 3]) / 255)); })), [x, y]);

test("Firefox on Linux numbers the two buttons the other way round", () => {
  const pen = (buttons) => ({ pointerType: "pen", buttons });
  assert.deepEqual([0, 1, 2, 4, 3, 5, 6, 32].map((buttons) => heldOf(pen(buttons), true)), [0, 1, 4, 2, 5, 3, 6, 32]);
  assert.equal(heldOf(pen(4), false), 4);
  assert.equal(heldOf({ pointerType: "mouse", buttons: 2 }, true), 2);
});

for (const [way, give] of Object.entries(WAYS)) {
  test(`${way}: held still the ring opens, and let go it takes what is aimed at, or nothing`, async (t) => {
    const { page } = await open(t);
    await give(page, [at(600, 400), at(600, 400, LOWER, 8)]);
    await ring(page).waitFor();
    await ring(page).evaluate((node) => Promise.all(node.getAnimations().map((one) => one.finished)));
    const box = await ring(page).boundingBox(), own = await canvas(page).boundingBox();
    assert.deepEqual([box.width, box.x + 95 - own.x, box.y + 95 - own.y].map(Math.round), [190, 600, 400]);
    await give(page, [at(560, 400, LOWER)]);
    assert.equal(await page.locator(".ring .aim").count(), 1);
    await give(page, [at(560, 400)]);
    await ring(page).waitFor({ state: "detached" });
    assert.equal(await pressed(page, "Eraser"), "true");
    // Back in its middle there is nothing to take.
    await give(page, [at(600, 400, LOWER)]);
    await ring(page).waitFor();
    await give(page, [at(600, 440, LOWER), at(602, 402, LOWER, 60), at(602, 402, 0, 70)]);
    await ring(page).waitFor({ state: "detached" });
    assert.equal(await pressed(page, "Eraser"), "true");
    assert.deepEqual((await saved(page)).elements, []);
  });

  test(`${way}: a blind flick picks by its direction alone, each thing always in the same one`, async (t) => {
    const { page } = await open(t);
    const flick = async (degrees) => { const a = (degrees * Math.PI) / 180, to = [600 + Math.cos(a) * 60, 400 + Math.sin(a) * 60]; await give(page, [at(600, 400), ...line([600, 400], to, LOWER, 6, 5), at(...to, 0, 55)]); await picture(page); };
    await flick(180); assert.equal(await pressed(page, "Eraser"), "true");
    for (const [degrees, name] of [[-135, "Even line"], [-105, "Fountain pen"], [-75, "Brush"], [-45, "Fresh ink"]]) {
      await flick(degrees);
      assert.equal(await pressed(page, "Pen"), "true");
      await tool(page, "Pen").click();
      assert.equal(await page.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "true", name);
      await page.keyboard.press("Escape");
    }
    await flick(180);
    for (const [degrees, name] of [[138, "Paper"], [114, "Lavender"], [90, "Blue"], [66, "Teal"], [42, "Rose"]]) {
      await flick(degrees);
      assert.equal(await page.getByRole("button", { name: `Ink: ${name}` }).getAttribute("aria-pressed"), "true", name);
      assert.equal(await pressed(page, "Pen"), "true", "a colour did not put the eraser down");
    }
    await flick(0);
    await give(page, stroke([300, 300], [400, 300], TIP));
    assert.equal((await saved(page)).elements.length, 0, "the loop drew");
    await ring(page).waitFor({ state: "detached" });
  });

  test(`${way}: a short tap asks what is there and shows no ring; a longer one or one that moved does not ask`, async (t) => {
    const { page } = await open(t);
    await asked(page);
    await page.evaluate(() => { window.rings = 0; new MutationObserver(() => { if (document.querySelector(".ring")) window.rings++; }).observe(document.querySelector(".canvas-stage"), { childList: true, subtree: true }); });
    await page.mouse.move(700, 300);
    await page.keyboard.press("-");
    const { zoom, x, y } = await page.evaluate(() => new Promise((done) => setTimeout(() => done(window.notesHarness.calls.findLast((call) => call.path.endsWith("/viewport")).body.viewport), 1200)));
    await give(page, [at(600, 400), at(600, 400, LOWER, 10), at(603, 402, LOWER, 60), at(603, 402, 0, 90)]);
    assert.deepEqual(await page.evaluate(() => window.asked.map(({ x, y }) => [x, y])), [[(600 - x) / zoom, (400 - y) / zoom]]);
    await wait(page, 200);
    assert.equal(await page.evaluate(() => window.rings), 0, "a ring flashed");
    await give(page, [at(600, 400, LOWER), at(612, 400, LOWER, 30), at(612, 400, 0, 60)]);
    await give(page, [at(600, 400, LOWER)]);
    await wait(page, 260);
    await give(page, [at(600, 400)]);
    await give(page, [at(600, 400, UPPER), at(600, 400, 0, 50)]);
    assert.equal(await page.evaluate(() => window.asked.length), 1);
    assert.deepEqual((await saved(page)).elements, []);
  });

  test(`${way}: pressed before the tip comes down he writes with the pen before, until he lets go`, async (t) => {
    const { page } = await open(t);
    await give(page, stroke([200, 200], [300, 200]));
    await tool(page, "Highlight").click();
    await page.getByRole("button", { name: "Ink: Teal" }).click();
    await give(page, stroke([200, 240], [300, 240]));
    // Two strokes in one hold; the mark stands at the tip meanwhile, and no ring comes between them.
    await give(page, [at(200, 300), at(200, 300, LOWER, 5), ...line([200, 300], [300, 300], TIP | LOWER, 20, 10)]);
    await page.locator(".mark.pen").waitFor();
    await give(page, [at(300, 300, LOWER), at(260, 320, LOWER, 10)]);
    await wait(page, 200);
    assert.equal(await ring(page).count(), 0, "the ring came between two strokes");
    await give(page, [...line([200, 340], [300, 340], TIP | LOWER), at(300, 340, LOWER, 170), at(300, 340, 0, 180)]);
    await page.locator(".mark").waitFor({ state: "detached" });
    assert.equal(await pressed(page, "Highlight"), "true");
    // Let go while the tip is still down: the stroke ends as it began.
    await give(page, [...line([200, 380], [250, 380], TIP | LOWER), ...line([250, 380], [300, 380], TIP, 20, 170), at(300, 380, 0, 340)]);
    await give(page, stroke([200, 420], [300, 420]));
    const { elements } = await saved(page);
    assert.deepEqual(elements.map((e) => e.kind), ["pen", "highlighter", "pen", "pen", "pen", "highlighter"]);
    assert.equal(elements[5].color, "#80c5c0");
    assert.equal(new Set([0, 2, 3, 4].map((i) => `${elements[i].color} ${elements[i].nib}`)).size, 1);
  });

  test(`${way}: a button pressed while he draws is a ruler, in steps of 15 degrees, with an arrow where he turns back`, async (t) => {
    const { page } = await open(t);
    for (const [i, button] of [LOWER, UPPER].entries()) {
      const y = 250 + i * 250;
      await give(page, [...line([300, y], [350, y + 12], TIP), ...line([350, y + 12], [500, y - 110], TIP | button, 30, 170)]);
      await picture(page);
      await give(page, [at(500, y - 110, button, 0), at(500, y - 110, 0, 10)]);
    }
    let { elements } = await saved(page);
    assert.equal(elements.length, 2);
    for (const e of elements) {
      const points = pointsOf(e), [a, b] = [points[0], points.at(-1)];
      assert.ok(Math.abs((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 30) < 0.1 || Math.abs((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 45) < 0.1, JSON.stringify([a, b]));
      for (const [x, py] of points) assert.ok(Math.abs((x - a[0]) * (b[1] - a[1]) - (py - a[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05, "it is not straight");
      assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) > 215);
    }
    await give(page, [...line([700, 300], [720, 300], TIP), ...line([720, 300], [900, 306], TIP | LOWER, 30, 170), ...line([900, 306], [870, 306], TIP | LOWER, 6, 420), at(870, 306, 0, 480)]);
    ({ elements } = await saved(page));
    const arrow = elements[2];
    assert.ok(Math.abs(arrow.x + arrow.w - 900) < 2 && arrow.h > 10 && arrow.h < 24, `no arrow: ${JSON.stringify([arrow.x, arrow.w, arrow.h])}`);
    assert.equal((await undone(page)).length, 2);
  });

  test(`${way}: letting go of the ruler leaves the straight part and frees the hand; letting go just before the tip lifts leaves no more`, async (t) => {
    const { page } = await open(t);
    await give(page, [...line([300, 300], [320, 300], TIP), ...line([320, 300], [500, 304], TIP | LOWER, 30, 170), at(500, 304, TIP, 420), ...line([500, 304], [560, 400], TIP, 20, 430), at(560, 400, 0, 600)]);
    let { elements } = await saved(page);
    assert.equal(elements.length, 2);
    assert.ok(elements[0].h < 0.1 && Math.abs(elements[0].w - 200) < 1, JSON.stringify([elements[0].w, elements[0].h]));
    assert.ok(elements[1].h > 80, "the hand is not free");
    assert.equal((await undone(page)).length, 0, "they are not one step");
    await give(page, [...line([300, 300], [320, 300], TIP), ...line([320, 300], [500, 300], TIP | UPPER, 30, 170), at(500, 300, TIP, 420), at(502, 301, TIP, 428), at(502, 301, 0, 436)]);
    ({ elements } = await saved(page));
    assert.equal(elements.length, 1, "a dot was left at its end");
  });

  test(`${way}: held in the air and moved left the upper button unwrites the page, and moved right it comes back`, async (t) => {
    const { page } = await open(t);
    for (let i = 0; i < 4; i++) await give(page, stroke([300, 200 + i * 60], [500, 200 + i * 60]));
    const before = (await saved(page)).elements;
    assert.equal(before.length, 4);
    const bright = await light(page, 320, 200);
    // One and a half: the last is gone, of the one before half stands.
    await give(page, [at(800, 500), at(800, 500, UPPER, 5), ...line([800, 500], [779, 520], UPPER, 6, 10)]);
    await picture(page);
    assert.ok((await light(page, 320, 380)) < bright * 0.3 && (await light(page, 320, 380)) > 10, `gone ones are not faint: ${await light(page, 320, 380)}`);
    assert.ok((await light(page, 320, 320)) > bright * 0.8, "the half that is written is gone");
    assert.ok((await light(page, 480, 320)) < bright * 0.3, "the half that is unwritten stands");
    assert.ok((await light(page, 320, 260)) > bright * 0.8);
    await give(page, line([779, 520], [800, 520], UPPER, 6));
    await picture(page);
    assert.ok((await light(page, 480, 380)) > bright * 0.8, "it did not come back");
    await give(page, [...line([800, 520], [772, 500], UPPER, 6), at(772, 500, 0, 60)]);
    // He writes on at once.
    await give(page, stroke([300, 500], [500, 500]));
    let { elements } = await saved(page);
    assert.deepEqual(elements.slice(0, 2).map((e) => e.id), before.slice(0, 2).map((e) => e.id));
    assert.equal(elements.length, 3);
    assert.equal((await undone(page)).length, 2);
    assert.deepEqual((await undone(page)).map((e) => e.id), before.map((e) => e.id), "one step does not bring them back");
    // Nothing moved, nothing changed.
    await give(page, [at(800, 500, UPPER), at(800, 500, 0, 50)]);
    assert.equal((await saved(page)).elements.length, 4);
  });

  test(`${way}: the tip down with the upper button moves the page, the eraser end erases, and no menu opens`, async (t) => {
    const { page } = await open(t);
    await give(page, stroke([300, 300], [500, 300]));
    await give(page, stroke([300, 400], [500, 400]));
    await give(page, stroke([400, 370], [400, 430], 32));
    assert.equal((await saved(page)).elements.length, 1);
    await give(page, [at(600, 500, UPPER), ...line([600, 500], [640, 580], TIP | UPPER, 20, 10), at(640, 580, 0, 180)]);
    await page.waitForFunction(() => window.notesHarness.calls.some((call) => call.path.endsWith("/viewport") && call.body.viewport.x === 40 && call.body.viewport.y === 80));
    assert.equal((await saved(page)).elements.length, 1);
    const free = await canvas(page).evaluate((node) => node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 400 })));
    assert.equal(free, false, "the browser's menu opens");
  });

  test(`${way}: a pen that leaves with a button held takes nothing and leaves nothing open`, async (t) => {
    const { page } = await open(t);
    await asked(page);
    for (let i = 0; i < 2; i++) await give(page, stroke([300, 200 + i * 60], [500, 200 + i * 60]));
    await give(page, [at(600, 400, LOWER)]);
    await ring(page).waitFor();
    await give(page, [at(560, 400, LOWER), [10]]);
    await ring(page).waitFor({ state: "detached" });
    assert.equal(await pressed(page, "Pen"), "true");
    // Gone in the middle of the way back in time: it stays as he saw it, and one step brings it back.
    await give(page, [...line([600, 400], [586, 400], UPPER, 5), [60]]);
    assert.equal((await saved(page)).elements.length, 1);
    assert.equal((await undone(page)).length, 2);
    // Gone while he writes with the other pen: he has his own again.
    await give(page, [...line([300, 400], [500, 400], TIP | LOWER), [200]]);
    await page.locator(".mark").waitFor({ state: "detached" });
    assert.equal(await pressed(page, "Pen"), "true");
    assert.equal((await saved(page)).elements.length, 3, "what he wrote until then is lost");
    await give(page, stroke([300, 460], [500, 460]));
    assert.equal((await saved(page)).elements.at(-1).kind, "pen");
    assert.deepEqual(await page.evaluate(() => window.asked), []);
  });
}
