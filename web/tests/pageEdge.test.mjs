// The lines along the edge: which pages, in what order, and where they stand.
import assert from "node:assert/strict";
import test from "node:test";
import { along, atEdge, dayOfPage, frameOf, inSemester, lineAt, longOf, parted, semesterFrom } from "../src/lib/notes/semester.ts";

const day = (month, date, hour = 12) => new Date(2027, month - 1, date, hour).getTime();
const page = (id, at, more = {}) => ({ id, title: `Page ${id}`, subject_id: null, meeting: null, revision: 1, created_at: new Date(at).toISOString(), ink: 1000, picture: null, ...more });

test("the semester began after the last break of two weeks", () => {
  const fall = [day(9, 1), day(9, 15), day(10, 20), day(12, 8)].map((at) => at - 365 * 86_400_000), spring = [day(1, 19), day(2, 1), day(2, 14)];
  assert.equal(semesterFrom([...fall, ...spring], day(3, 1)), new Date(2027, 0, 19).getTime());
  assert.equal(semesterFrom([day(1, 19), day(1, 26), day(2, 8), day(2, 22)], day(2, 23)), new Date(2027, 1, 22).getTime(), "two weeks to the day are a break");
  assert.equal(semesterFrom([day(1, 19), day(1, 26), day(5, 4)].slice(0, 2), day(2, 20)), new Date(2027, 0, 19).getTime(), "in the break after it, it is still his");
  assert.equal(semesterFrom([], day(7, 1)), day(7, 1) - 180 * 86_400_000);
});
test("its pages with ink, the oldest first, by the day of their class", () => {
  const pages = [page(1, day(2, 3)), page(2, day(2, 9), { meeting: new Date(day(2, 1)).toISOString() }), page(3, day(1, 5)), page(4, day(2, 2), { ink: 0 })];
  assert.deepEqual(inSemester(pages, day(1, 19)).map(({ id }) => id), [2, 1]);
  assert.equal(dayOfPage(pages[1]), day(2, 1));
});
test("the lines stand 6 px apart in the middle; more come closer, down to 3, and then only the newest fit", () => {
  assert.deepEqual(along(117, 830), { gap: 6, first: 0, top: 64 });
  assert.equal(along(150, 830).gap, 5);
  assert.equal(along(250, 830).gap, 3);
  const many = along(400, 830);
  assert.equal(many.gap, 3);
  assert.ok(many.first > 130 && many.top >= 24 && many.top + (400 - many.first) * 3 <= 830);
});
test("a line is as long as its page has ink", () => {
  const long = longOf([500, 1000, 2000]);
  assert.deepEqual([500, 1250, 2000].map(long), [20, 95, 170]);
  assert.equal(longOf([700, 700])(700), 170, "all alike");
});
test("the pen's height names a line, and they part around it", () => {
  assert.deepEqual([0, 64, 100, 829].map((y) => lineAt(y, along(117, 830), 117)), [0, 0, 6, 116]);
  assert.equal(parted(0), 0);
  assert.equal(parted(1), 11);
  assert.equal(parted(-1), -11);
  assert.ok(parted(12) > 0 && parted(12) < 1);
});
test("the pen brings them at the outermost 8 px, but not in the middle, where the bar's line is", () => {
  const box = { left: 0, top: 0, bottom: 830 };
  assert.equal(atEdge(7, 200, box, 415), true);
  assert.equal(atEdge(8, 200, box, 415), false);
  assert.equal(atEdge(2, 415, box, 415), false);
  assert.equal(atEdge(2, 354, box, 415), true);
  assert.equal(atEdge(3, 200, { ...box, left: 9 }, 415), true, "the gap before the page is its edge");
  assert.equal(atEdge(331, 200, { ...box, left: 339 }, 415), false, "a list stands there");
  assert.equal(atEdge(340, 200, { ...box, left: 339 }, 415), true);
});
test("a page's picture shows it as it stood on the screen, and all of a larger one that can still be known", () => {
  const near = (a, b) => assert.ok(Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1, JSON.stringify(a));
  near(frameOf({ x: 72, y: 84, w: 700, h: 500 }), { x: 0, y: 0, w: 1536 });
  near(frameOf({ x: 3000, y: 5000, w: 700, h: 500 }), { x: 2940, y: 4940, w: 1536 });
  const sheet = frameOf({ x: 0, y: 0, w: 1125, h: 1462 });
  assert.ok(sheet.h > 1500 && sheet.x < -600, "a whole sheet, in the middle");
  assert.ok(frameOf({ x: 0, y: 0, w: 900, h: 9000 }).h < 1700, "of a roll its beginning");
  const slides = frameOf({ x: 1000, y: 3000, w: 200, h: 100 }, { x: 84, y: 58, w: 1116, h: 9000 });
  assert.ok(slides.x <= 84 && slides.y > 2900, "beside the slide it was written on");
});
