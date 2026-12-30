import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANNEL, Telling, lookFor, partOf, spliceOf, spliced } from "../src/lib/ink/wall.ts";

const look = (more = {}) => ({ page: 1, view: { x: 0, y: 0, zoom: 1 }, width: 1536, height: 960, ink: "#fff", paper: "#000", ...more });
const page = (elements) => ({ version: 1, layers: [], elements });
const e = (id) => ({ id });
/** What a wall hears, after the messages under way have come. */
function listener() {
  const heard = [], channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => heard.push(data);
  return { channel, take: async () => { await new Promise((r) => setTimeout(r, 30)); return heard.splice(0); } };
}

test("only what is another now goes over, and makes the same row there", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map(e);
  for (const [before, now, come] of [[[a, b], [a, b, c], 1], [[a, b, c], [a, c], 0], [[a, b, c], [a, d, c], 1], [[], [a], 1], [[a, b, c], [c, a, b], 3], [[a, a], [a], 0], [[a, b], [], 0]]) {
    const change = spliceOf(before, now);
    assert.deepEqual(spliced(before, change), now);
    assert.equal(change.come.length, come, `${before.map((x) => x.id)} -> ${now.map((x) => x.id)}`);
  }
  assert.equal(spliceOf([a, b], [a, b]), null);
});

test("a picture in which nothing changed says nothing, a stroke only its new samples", async () => {
  const wall = listener(), telling = new Telling(() => {});
  const first = page([e("a")]), line = { stroke: { nib: "even", width: 3, color: "#fff" }, fine: 1, start: [10, 20], cleaned: false, samples: new Float32Array(12) };
  telling.tell(look(), first, first.elements, null, "");
  telling.tell(look(), first, first.elements, null, "");
  let heard = await wall.take();
  assert.equal(heard.length, 1);
  assert.deepEqual([heard[0].look.width, heard[0].elements.come.length, heard[0].line, "elements" in heard[0].page], [1536, 1, null, false]);
  telling.tell(look(), first, first.elements, line, "");
  telling.tell(look(), first, first.elements, line, "");
  line.samples = new Float32Array(30);
  telling.tell(look(), first, first.elements, line, "");
  heard = await wall.take();
  assert.deepEqual(heard.map(({ line }) => [line.from, line.samples.length]), [[0, 12], [2, 18]]);
  // It became a clean line: all of it again.
  Object.assign(line, { cleaned: true, samples: new Float32Array(18) });
  telling.tell(look(), first, first.elements, line, "");
  // Dry, it comes with the page that has it.
  const next = { ...first, elements: [...first.elements, e("b")] };
  telling.tell(look(), next, next.elements, null, "");
  heard = await wall.take();
  assert.deepEqual([heard[0].line.from, heard[0].line.samples.length, heard[1].line, heard[1].elements], [0, 18, null, { at: 1, gone: 0, come: [e("b")] }]);
  telling.close();
  wall.channel.close();
});

test("a wall that opens is told everything with the next picture", async () => {
  const wall = listener(), doc = page([e("a"), e("b")]);
  let asked = 0;
  const telling = new Telling(() => { asked++; });
  telling.pen(300);
  telling.tell(look(), doc, doc.elements, null, "");
  assert.equal((await wall.take()).length, 1, "nothing is said of the pen before the page");
  wall.channel.postMessage("all");
  await wall.take();
  assert.equal(asked, 1);
  telling.tell(look(), doc, doc.elements, null, "");
  telling.pen(300);
  const [all, pen] = await wall.take();
  assert.deepEqual([all.look.page, all.elements.come.length, pen], [1, 2, { y: 300 }]);
  telling.close();
  wall.channel.close();
});

test("the wall has the pen in its middle as far as the page goes, and glides there alike at any rate", () => {
  // His screens: 960 px of page, of which the large one shows 864.
  assert.deepEqual([0, 400, 480, 520, 960].map((y) => lookFor(y, 864, 960)), [0, 0, 48, 88, 96]);
  assert.equal(lookFor(700, 1000, 800), 0, "a page that fits stands still");
  const after = (rate) => { let left = 1; for (let i = 0; i < rate / 4; i++) left *= 1 - partOf(1000 / rate); return left; };
  assert.ok(Math.abs(after(60) - after(144)) < 1e-9);
});
