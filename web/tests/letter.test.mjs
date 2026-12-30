// The formula sheet on one page of letter paper (src/lib/ink/letter.ts).
// node --experimental-strip-types --test tests/letter.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { LETTER, onLetter } from "../src/lib/ink/letter.ts";

const sizes = (n) => Array.from({ length: n }, (_, i) => ({ w: 180 + ((i * 97) % 520), h: 50 + ((i * 53) % 130) }));
test("any number of formulas stands on one letter page, apart from each other and inside its edges", () => {
  for (const n of [1, 2, 7, 20, 45, 90, 200]) {
    const all = sizes(n), places = onLetter(all), at = places.map(({ x, y, scale }, i) => ({ l: x, t: y, r: x + all[i].w * scale, b: y + all[i].h * scale }));
    assert.equal(places.length, n);
    for (const { l, t, r, b } of at) assert.ok(l >= 50 && t >= 80 && r <= LETTER.w - 50 && b <= LETTER.h - 50, `${n}: ${l} ${t} ${r} ${b}`);
    at.forEach((a, i) => at.slice(i + 1).forEach((b) => assert.ok(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${n}: two lie on each other`)));
    // In the order they were boxed: down a column, then the next.
    for (let i = 1; i < n; i++) assert.ok(at[i].l > at[i - 1].l || (at[i].l === at[i - 1].l && at[i].t > at[i - 1].t));
  }
});
test("a few are not blown up, and as many as a term has can still be read", () => {
  assert.ok(onLetter(sizes(3)).every(({ scale }) => scale <= 0.5));
  assert.ok(Math.min(...onLetter(sizes(24)).map(({ scale }) => scale)) > 0.3);
  assert.deepEqual(onLetter([]), []);
  // One that is as wide as his screen is made to fit alone.
  assert.ok(onLetter([{ w: 3000, h: 100 }, { w: 200, h: 80 }])[1].scale > 0.3);
});
