// The pen outside the drawing page, in the real app on the demo workspace: the sheet from the corner of the window, which
// becomes a page of Notes, and the strip in Rika's field, whose drawing is sent as a picture. The pen comes once as the
// browser's own and once as the desktop app hands it over.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";

const SIZE = { width: 1536, height: 830 }, W = SIZE.width, H = SIZE.height, LOWER = 2, UPPER = 4;
let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

/** A pen: `to(x, y, buttons)` moves it there, `far()` takes it away. */
const PENS = {
  async "the browser's pen"(page) {
    const cdp = await page.context().newCDPSession(page);
    let was = 0;
    const send = (type, x, y, buttons, button = "none") => cdp.send("Input.dispatchMouseEvent", { type, x, y, buttons, button, clickCount: button === "none" ? 0 : 1, pointerType: "pen", force: buttons & 1 ? 0.5 : 0 });
    const names = { 1: "left", 2: "right", 4: "middle" };
    return {
      async to(x, y, buttons = 0) {
        await send("mouseMoved", x, y, was);
        for (const bit of [1, 2, 4]) if ((was ^ buttons) & bit) { was ^= bit; await send(was & bit ? "mousePressed" : "mouseReleased", x, y, was, names[bit]); }
      },
      far: () => page.evaluate(() => { document.elementFromPoint(400, 400).dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerId: 77, pointerType: "pen", relatedTarget: null })); }),
    };
  },
  async "the desktop's pen"(page) {
    const give = (sample) => page.evaluate((sample) => dispatchEvent(new CustomEvent("kitty:pen", { detail: { width: innerWidth, samples: [[performance.now(), ...sample]] } })), sample);
    return { to: (x, y, buttons = 0) => give([x, y, buttons & 1 ? 0.5 : 0, 0, 0, buttons]), far: () => give([]) };
  },
};
async function line(pen, from, to, buttons = 1, n = 12) {
  await pen.to(...from, buttons & ~1);
  for (let i = 0; i <= n; i++) await pen.to(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n, buttons);
  await pen.to(...to, buttons & ~1);
}
const wait = (page, ms) => page.waitForTimeout(ms);
const sheet = (page) => page.getByRole("region", { name: "Sheet" });
/** Where the sheet lies once nothing moves. */
const lies = (page) => page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector(".slip")).transform).e === 0);
const pullUp = async (page, pen) => {
  await pen.to(W - 100, H - 90);
  await page.locator(".slip-reach").waitFor();
  await wait(page, 220);
  await line(pen, [W - 12, H - 10], [W - 380, H - 280]);
  await lies(page);
};
const putBack = async (page, pen) => { await line(pen, [W - 420, H - 300], [W - 40, H - 30]); await sheet(page).waitFor({ state: "detached" }); };
const pages = async () => (await app.kitty.request("/notes")).pages;
const until = async (read, what) => { for (let i = 0; i < 100; i++) { const got = await read(); if (got) return got; await new Promise((next) => setTimeout(next, 100)); } assert.fail(`waited for ${what}`); };
const later = (page, minutes) => page.evaluate((minutes) => { const { now } = Date; Date.now = () => now.call(Date) + minutes * 60_000; }, minutes);

for (const [name, take] of Object.entries(PENS)) {
  test(`${name}: the corner lifts for it, and a sheet comes and goes with it, empty without a trace`, async () => {
    const { page, problems, context } = await app.open("calendar", { viewport: SIZE }), pen = await take(page), before = (await pages()).length;
    await page.getByRole("region", { name: /^Calendar/ }).first().waitFor();
    // The mouse finds nothing there.
    for (const [x, y] of [[W - 100, H - 90], [W - 12, H - 10], [W - 3, H - 3]]) await page.mouse.move(x, y);
    await wait(page, 300);
    assert.equal(await page.locator(".slip-reach, .slip").count(), 0, "the mouse lifted the corner");
    await pen.to(W - 200, H - 90);
    await wait(page, 200);
    assert.equal(await page.locator(".slip-reach").count(), 0, "it lifts too early");
    await pen.to(W - 100, H - 90);
    await page.locator(".slip-reach").waitFor();
    await wait(page, 250);
    const lifted = await sheet(page).evaluate((node) => { const { e, f } = new DOMMatrix(getComputedStyle(node).transform); return [e, f]; });
    assert.deepEqual(lifted.map(Math.round), [410, 294]);
    await pen.far();
    await sheet(page).waitFor({ state: "detached" });
    // Pulled a little and let go it goes back; pulled up it lies there.
    await pen.to(W - 100, H - 90);
    await page.locator(".slip-reach").waitFor();
    await wait(page, 220);
    await line(pen, [W - 12, H - 10], [W - 90, H - 60]);
    await sheet(page).waitFor({ state: "detached" });
    await pen.to(W - 300, H - 400);
    await pullUp(page, pen);
    const box = await sheet(page).boundingBox();
    assert.deepEqual(box, { x: W - 440, y: H - 320, width: 420, height: 300 });
    // The way back, stopped half way, is the way back.
    await line(pen, [W - 420, H - 300], [W - 200, H - 140]);
    await sheet(page).waitFor({ state: "detached" });
    assert.equal((await pages()).length, before, "an empty sheet left a page");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test(`${name}: over the calendar's pill, which stands at that corner, it is the pill's, and beside it the corner's`, async () => {
    const { page, problems, context } = await app.open("calendar", { viewport: SIZE }), pen = await take(page);
    const more = page.getByRole("toolbar", { name: "Calendar tools" }).getByRole("button", { name: "More", exact: true });
    await more.waitFor();
    const { x, y, width, height } = await more.boundingBox(), over = [x + width / 2, y + height / 2];
    await pen.to(W - 100, H - 90);
    await page.locator(".slip-reach").waitFor();
    await wait(page, 220);
    await pen.to(...over);
    await until(async () => (await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest("[role=toolbar]")?.getAttribute("aria-label"), over)) === "Calendar tools", "the pill under the pen");
    // From one of its buttons to the next, and over the space between them.
    for (const part of [0.75, 0.5, 0.25, 0]) { await pen.to(over[0] - 90 * part, over[1]); assert.equal(await page.locator(".slip-reach").count(), 0, "the corner comes between"); }
    // The sheet covers no tool: the pill stands beside it for as long as it lies there.
    const right = async () => { const box = await page.getByRole("toolbar", { name: "Calendar tools" }).boundingBox(); return Math.round(box.x + box.width); }, was = await right();
    await pullUp(page, pen);
    await until(async () => (await right()) <= W - 440, "the pill beside the sheet");
    await putBack(page, pen);
    await until(async () => (await right()) === was, "the pill back at the right");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test(`${name}: what is written on it is a page of Notes, the same for ten minutes, and the page below keeps its keyboard`, async () => {
    const { page, problems, context } = await app.open("calendar", { viewport: SIZE, setup: (context) => context.route("**/api/desktop/command", (route) => route.fulfill({ json: { ok: true } })) });
    const pen = await take(page), before = new Set((await pages()).map(({ id }) => id));
    await page.getByRole("region", { name: /^Calendar/ }).first().waitFor();
    // The desktop app answers with a picture of its window.
    await page.evaluate(async () => {
      document.documentElement.dataset.window = "transparent";
      const canvas = Object.assign(document.createElement("canvas"), { width: 1536, height: 830 }), pen = canvas.getContext("2d");
      pen.fillRect(0, 0, 1536, 830);
      const data = canvas.toDataURL("image/png").split(",")[1], real = window.fetch;
      window.fetch = async (...given) => { const answer = await real(...given); if (String(given[0]).endsWith("/desktop/command")) dispatchEvent(new CustomEvent("kitty:sight", { detail: { data } })); return answer; };
    });
    await page.keyboard.press("Control+k");
    await page.waitForFunction(() => document.activeElement?.matches(".side .field input"));
    await pullUp(page, pen);
    const x = W - 440, y = H - 320;
    await line(pen, [x + 100, y + 100], [x + 200, y + 110]);
    await page.keyboard.type("ab");
    assert.equal(await page.evaluate(() => document.activeElement.value), "ab", "the sheet took the keyboard");
    const made = await until(async () => (await pages()).find(({ id }) => !before.has(id)), "the page");
    assert.match(made.title, /^Calendar, [A-Z][a-z]{2} \d+, \d+:\d\d [AP]M$/);
    const kept = await until(async () => { const page = await app.kitty.request(`/notes/pages/${made.id}`); return page.document.elements.length === 2 && page; }, "the picture");
    assert.deepEqual(kept.document.elements.map((e) => e.kind), ["image", "pen"]);
    const [image, ink] = kept.document.elements;
    assert.ok(image.y >= 300 && Math.abs(image.w / image.h - 1536 / 830) < 0.01, "the picture lies on the ink");
    assert.ok(Math.abs(ink.x - 99) < 2 && Math.abs(ink.y - 99) < 2, `${ink.x}, ${ink.y}`);
    // Both buttons work here, and Ctrl + Z right after the pen is the sheet's.
    await pen.to(x + 200, y + 200, UPPER);
    for (const dx of [6, 14, 16]) await pen.to(x + 200 - dx, y + 200, UPPER);
    await pen.to(x + 184, y + 200);
    await until(async () => (await app.kitty.request(`/notes/pages/${made.id}`)).document.elements.length === 1, "the stroke to go");
    await page.keyboard.press("Control+z");
    await until(async () => (await app.kitty.request(`/notes/pages/${made.id}`)).document.elements.length === 2, "the stroke to come back");
    await pen.to(x + 200, y + 200, LOWER);
    await page.locator(".slip .ring").waitFor();
    await pen.to(x + 200, y + 200);
    await putBack(page, pen);
    // Nine minutes later it is the same sheet, two after the ten another one.
    await later(page, 9);
    await pen.to(W - 300, H - 400);
    await pullUp(page, pen);
    await line(pen, [x + 100, y + 200], [x + 200, y + 200]);
    await until(async () => (await app.kitty.request(`/notes/pages/${made.id}`)).document.elements.length === 3, "the second stroke");
    await putBack(page, pen);
    await later(page, 11);
    await pen.to(W - 300, H - 400);
    await pullUp(page, pen);
    await line(pen, [x + 100, y + 200], [x + 200, y + 200]);
    await until(async () => (await pages()).filter(({ id }) => !before.has(id)).length === 2, "the next sheet");
    // Wiped clean it goes again.
    await page.keyboard.press("Control+z");
    await putBack(page, pen);
    await until(async () => (await pages()).filter(({ id }) => !before.has(id)).length === 1, "the empty one to go");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test(`${name}: in Rika's field it opens a strip, and what he draws is sent as one picture, dark on white`, async () => {
    const sent = [], pictures = new Map();
    const { page, problems, context } = await app.open("rika", { viewport: SIZE, setup: async (context) => {
      await context.route("**/api/rika/messages", (route) => {
        const body = route.request().postDataJSON();
        sent.push(body);
        const images = body.images.map(({ data, ...said }, i) => { const name = `${sent.length}-${i}.png`; pictures.set(name, data); return { name, ...said }; });
        return route.fulfill({ json: { conversation_id: 1, message_id: 9000 + sent.length, images } });
      });
      await context.route("**/api/rika/pictures/**", (route) => route.fulfill({ contentType: "image/png", body: Buffer.from(pictures.get(route.request().url().split("/").at(-1)), "base64") }));
    } });
    const pen = await take(page), field = page.getByRole("textbox", { name: "Ask Rika" }), strip = page.locator(".strip");
    await field.waitFor();
    const { x, y, height } = await page.locator(".rika-field").boundingBox(), middle = y + height / 2;
    // The mouse opens nothing, nor a pen that only passes by.
    await page.mouse.move(x + 200, middle);
    await wait(page, 250);
    await pen.to(x + 200, middle);
    await pen.to(x + 200, middle - 300);
    await wait(page, 200);
    assert.equal(await strip.count(), 0);
    await pen.to(x + 200, middle);
    await strip.waitFor();
    await wait(page, 260);
    const open = await page.locator(".rika-field").boundingBox();
    assert.deepEqual([Math.round(open.width), Math.round(open.height)], [760, 170]);
    // Empty it closes once the pen has gone, or he types.
    await pen.to(x + 200, middle - 400);
    await strip.waitFor({ state: "detached" });
    await pen.to(x + 200, middle);
    await strip.waitFor();
    await field.pressSequentially("why");
    await strip.waitFor({ state: "detached" });
    // He draws, and the words go along.
    await pen.to(x + 200, middle - 400);
    await pen.to(x + 200, middle);
    await strip.waitFor();
    await wait(page, 260);
    const at = await strip.boundingBox();
    await line(pen, [at.x + 100, at.y + 60], [at.x + 300, at.y + 60]);
    await line(pen, [at.x + 100, at.y + 100], [at.x + 200, at.y + 130]);
    await pen.to(x + 200, middle - 400);
    await wait(page, 900);
    assert.equal(await strip.count(), 1, "a drawing went with the pen");
    await page.keyboard.press("Enter");
    await until(() => sent.length === 1, "the message");
    await strip.waitFor({ state: "detached" });
    assert.equal(sent[0].text, "why");
    assert.equal(sent[0].images.length, 1);
    const [{ data, width, height: high, drawn }] = sent[0].images;
    assert.equal(drawn, true);
    assert.ok(Math.abs(width - 520) < 8 && Math.abs(high - 262) < 8, `${width} x ${high}`);
    const shades = await page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
      pen.drawImage(image, 0, 0);
      const { data: all } = pen.getImageData(0, 0, image.width, image.height), corner = [...all.slice(0, 4)];
      let least = 255;
      for (let i = 0; i < all.length; i += 4) least = Math.min(least, all[i]);
      return { corner, least };
    }, data);
    assert.deepEqual(shades.corner, [255, 255, 255, 255]);
    assert.ok(shades.least < 60, `the ink is ${shades.least}`);
    // In the conversation it stands as he drew it: light on dark, at its own size.
    const shown = page.locator(".conversation img.drawn");
    await shown.waitFor();
    assert.ok(Math.abs((await shown.boundingBox()).width - 260) < 4);
    assert.match(await shown.evaluate((node) => getComputedStyle(node).filter), /invert/);
    // A tap on the empty strip is for the words; a drawing alone goes with the button.
    await pen.to(x + 200, middle);
    await strip.waitFor();
    await wait(page, 260);
    await pen.to(x + 200, middle, 1);
    await pen.to(x + 200, middle);
    await strip.waitFor({ state: "detached" });
    assert.equal(await field.evaluate((node) => node === document.activeElement), true);
    await pen.to(x + 200, middle - 400);
    await pen.to(x + 200, middle);
    await strip.waitFor();
    await wait(page, 260);
    await line(pen, [at.x + 100, at.y + 60], [at.x + 300, at.y + 60]);
    if (name.startsWith("the browser")) {
      const send = await page.getByRole("button", { name: "Send", exact: true }).boundingBox();
      await pen.to(send.x + 10, send.y + 10, 1);
      await pen.to(send.x + 10, send.y + 10);
    } else await page.getByRole("button", { name: "Send", exact: true }).click();
    await until(() => sent.length === 2, "the second message");
    assert.deepEqual([sent[1].text, sent[1].images.length], ["", 1]);
    await wait(page, 400);
    assert.equal(await strip.count(), 0, "a strip stands there after sending");
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test("on the drawing page the corner is the page's own", async () => {
  const { page, problems, context } = await app.open("notes", { viewport: SIZE }), pen = await PENS["the desktop's pen"](page);
  await page.getByRole("group", { name: "Page mode" }).getByRole("button", { name: "Canvas", exact: true }).click();
  await page.getByLabel(/^Infinite drawing canvas/).waitFor();
  await pen.to(W - 60, H - 60);
  await wait(page, 300);
  assert.equal(await page.locator(".slip-reach, .slip").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("in Home's field the strip lies over what is under it, and in her dock it is as wide as the dock", async () => {
  const { page, problems, context } = await app.open("today", { viewport: SIZE }), pen = await PENS["the desktop's pen"](page);
  const over = async (field) => { const { x, y, width, height } = await field.boundingBox(); await pen.to(x + width * 0.3, y + 20); await field.locator(".strip").waitFor(); await wait(page, 260); return { x, y, width, height }; };
  const home = page.locator(".large .rika-field");
  await home.waitFor();
  const before = await page.locator(".large.rika-compose").boundingBox();
  await over(home);
  assert.equal(Math.round((await home.boundingBox()).height), 170);
  assert.deepEqual(await page.locator(".large.rika-compose").boundingBox(), before, "what stands under it moved");
  await pen.far();
  await home.locator(".strip").waitFor({ state: "detached" });
  await page.evaluate(() => { location.hash = "#calendar"; });
  await page.getByRole("region", { name: /^Calendar/ }).first().waitFor();
  await page.keyboard.press("Control+r");
  const dock = page.locator(".dock .rika-field");
  await dock.waitFor();
  const { width } = await over(dock);
  assert.equal(Math.round((await dock.boundingBox()).width), Math.round(width));
  assert.deepEqual(problems, []);
  await context.close();
});
