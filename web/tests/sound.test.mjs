// What is recorded on a page (src/lib/ink/ogg.ts, sound.ts): the file, and what ties it to the strokes.
// node --experimental-strip-types --test tests/sound.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Ogg, lengthOf } from "../src/lib/ink/ogg.ts";
import { Silence, listensFrom, soundOf } from "../src/lib/ink/sound.ts";
import { inkElement } from "../src/lib/notesCanvas.ts";

/** A packet of 20 ms at 16 kHz, as the encoder makes them for speech. */
const packet = (length, fill) => { const out = new Uint8Array(length).fill(fill); out[0] = 72; return out; };
/** The pages of a file, checked as a player checks them. */
function pages(file) {
  const out = [], view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let at = 0; at < file.length;) {
    assert.equal(new TextDecoder().decode(file.subarray(at, at + 4)), "OggS", `at ${at}`);
    const laces = file.subarray(at + 27, at + 27 + file[at + 26]), size = laces.reduce((a, b) => a + b, 0), end = at + 27 + laces.length + size, page = file.slice(at, end);
    new DataView(page.buffer).setUint32(22, 0, true);
    let crc = 0;
    for (const byte of page) { crc ^= byte << 24; for (let k = 0; k < 8; k++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1; }
    assert.equal(crc >>> 0, view.getUint32(at + 22, true), "the checksum");
    const packets = [];
    let from = at + 27 + laces.length, long = 0;
    for (const lace of laces) { long += lace; if (lace < 255) { packets.push(file.subarray(from, from + long)); from += long; long = 0; } }
    out.push({ flags: file[at + 5], at: Number(view.getBigUint64(at + 6, true)), number: view.getUint32(at + 18, true), packets });
    at = end;
  }
  return out;
}

test("the file is Ogg Opus: its head, then whole pages whose times run on, whatever a packet's size", () => {
  const ogg = new Ogg(77), sizes = [40, 255, 256, 510, 61], parts = [ogg.head(312), ogg.body(sizes.map((size, i) => packet(size, i + 1))), ogg.body(Array.from({ length: 120 }, () => packet(60, 9)))];
  const file = new Uint8Array(parts.flatMap((part) => [...part])), all = pages(file);
  assert.deepEqual(all.map(({ number }) => number), all.map((_, i) => i));
  assert.equal(new TextDecoder().decode(all[0].packets[0].subarray(0, 8)), "OpusHead");
  assert.deepEqual([all[0].flags, all[0].packets[0][9], all[0].packets[0][10] + 256 * all[0].packets[0][11]], [2, 1, 312]);
  assert.equal(new TextDecoder().decode(all[1].packets[0].subarray(0, 8)), "OpusTags");
  assert.deepEqual(all[2].packets.map(({ length }) => length), sizes);
  assert.deepEqual(all.slice(2).map(({ at }) => at), [5, 55, 105, 125].map((packets) => packets * 960));
  assert.equal(ogg.long, 2500);
  // Broken off after any part it is a whole file.
  pages(new Uint8Array([...parts[0], ...parts[1]]));
});

test("a packet says how long it is", () => {
  const of = (kind, code, count) => lengthOf(Uint8Array.from([(kind << 3) | code, count ?? 0]));
  assert.deepEqual([of(8, 0), of(9, 0), of(9, 1), of(11, 0), of(13, 0), of(16, 0), of(31, 0), of(9, 3, 4)], [480, 960, 1920, 2880, 960, 120, 960, 3840]);
  assert.equal(lengthOf(new Uint8Array(0)), 0);
});

test("a lost buffer becomes silence, so no word after it comes early; after a sleep it is another sound", () => {
  const clock = new Silence(16_000, 10_000);
  let at = 0, silent = 0;
  for (let i = 0; i < 100; i++) { at += 256; if (i === 40 || i === 41 || i === 42) continue; silent += clock.before(at + (i % 7) * 20, 4096); }
  assert.ok(Math.abs(silent / 16 - 3 * 256) < 150, `${silent / 16} ms`);
  assert.equal(clock.before(at + 30_000, 4096), null);
  // A clock that only trembles adds nothing.
  const steady = new Silence(16_000, 10_000);
  assert.equal(Array.from({ length: 200 }, (_, i) => steady.before((i + 1) * 256 + ((i * 37) % 300), 4096)).reduce((a, b) => a + b, 0), 0);
});

test("a stroke has the sound that ran when it was begun, and listening starts just before it", () => {
  const stroke = (at) => inkElement({ id: "s", kind: "pen", nib: "even", layer: "default", color: "#fff", fill: "none", width: 3, ...(at && { at }) }, [0, 0, 1], Float32Array.from([0, 0, 0.5, 0, 0, 0, 9, 0, 0.5, 0, 0, 50]), 1);
  const sounds = [{ id: "a", started: 10_000, long: 5000, bars: [] }, { id: "b", started: 60_000, long: 5000, bars: [] }];
  assert.deepEqual([9_999, 10_000, 15_000, 15_001, 61_000, 0].map((at) => soundOf(stroke(at), sounds)?.id), [undefined, "a", "a", undefined, "b", undefined]);
  assert.equal(listensFrom(stroke(13_000), sounds[0]), 2000);
  assert.equal(listensFrom(stroke(10_200), sounds[0]), 0);
});
