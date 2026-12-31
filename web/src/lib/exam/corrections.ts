/**
 * His second thoughts: what he struck through or scribbled over with what he wrote next to or under it right after, and what
 * he erased with what he wrote in its place. Told from the strokes and their times; nothing is read, and nothing is judged.
 */
import { marksOf } from "../ink/lines.ts";
import { far, heightOf, isStraight, lengthOf, markOf, type Mark } from "../ink/marks.ts";
import type { Stroke } from "../ink/neater.ts";
import { AGAIN, SLIP, meets } from "../ink/rewrites.ts";
import { signsIn } from "../ink/signs.ts";
import { bounds, type Bounds, type CanvasElement } from "../notesCanvas.ts";
import type { ExamPage } from "./pages.ts";

export type Half = { elements: CanvasElement[]; at: Bounds };
export type Correction = { page: ExamPage; struck: Half; instead: Half };

/** The new words begin at most this long after the old ones were struck out, and go on without a longer rest, in ms. */
const RIGHT_AFTER = 60_000, REST = 20_000;
/** They stand this near, in heights of his hand: beside the old ones, and over or under them. */
const BESIDE = 4, UNDER = 3;

type Timed = { e: CanvasElement; mark: Stroke; at: number };
const half = (elements: CanvasElement[]): Half => ({ elements, at: bounds(elements)! });
const boxOf = ({ l, t, w, h }: Mark): Bounds => ({ x: l, y: t, w, h });
const signs = (all: readonly Timed[], tall: number) => signsIn(all.map(({ mark }) => mark), tall);

/** Whether a straight stroke goes through the middle of a sign. */
function through(rule: Mark, sign: Mark, tall: number): boolean {
  const [a, z] = [rule.line[0], rule.line[rule.line.length - 1]], [from, to] = a[0] < z[0] ? [a, z] : [z, a];
  if (sign.cx < from[0] || sign.cx > to[0] || sign.h < 0.35 * tall) return false;
  const y = from[1] + ((to[1] - from[1]) * (sign.cx - from[0])) / Math.max(1e-6, to[0] - from[0]);
  return y > sign.t + 0.12 * sign.h && y < sign.b - 0.12 * sign.h;
}
/** How often a stroke turns back up or down: a zigzag does so again and again. */
function turns({ line, h }: Mark): number {
  let count = 0, way = 0, from = line[0][1];
  for (const [, y] of line) {
    if (Math.abs(y - from) < 0.3 * h) { if (way && Math.sign(y - from) === way) from = y; continue; }
    const now = Math.sign(y - from);
    if (way && now !== way) count++;
    way = now;
    from = y;
  }
  return count;
}
/** What a stroke strikes out of all that was there before it; nothing for every other stroke. */
function struckBy({ mark: rule }: Timed, before: readonly Timed[], tall: number): Timed[] {
  if (rule.w < 1.8 * tall) return [];
  if (isStraight(rule)) {
    if (rule.h > 0.6 * rule.w) return [];
    const hit = before.filter(({ mark }) => through(rule, mark, tall)), all = hit.length ? markOf(hit.flatMap(({ mark }) => mark.line)) : null;
    // It is drawn over what it strikes out, no further, and through nearly all that stands there.
    if (!all || signs(hit, tall) < SLIP || all.w < 0.6 * rule.w) return [];
    const there = before.filter(({ mark }) => mark.cx > rule.l && mark.cx < rule.r && mark.b > rule.t - 0.2 * tall && mark.t < rule.b + 0.2 * tall && mark.h > 0.35 * tall);
    if (hit.length < 0.6 * there.length) return [];
    // And what stands among them: dots, bars, and a letter that hangs lower. The next line and what spans several does not.
    const among = ({ cx, cy, h }: Mark) => cx > rule.l && cx < rule.r && cy > all.t - 0.3 * tall && cy < all.b + 0.3 * tall && h < all.h + tall;
    return before.filter((one) => hit.includes(one) || among(one.mark));
  }
  if (turns(rule) < 4 || lengthOf(rule.line) < 2.5 * far([rule.l, rule.t], [rule.r, rule.b])) return [];
  const under = before.filter(({ mark }) => mark.cx > rule.l && mark.cx < rule.r && mark.cy > rule.t - 0.2 * tall && mark.cy < rule.b + 0.2 * tall);
  return signs(under, tall) < SLIP ? [] : under;
}
/** What he wrote from `first` on in one go, about as much as `room` holds: words that go on along the line belong to it no more. */
function written(all: readonly Timed[], first: number, room: Mark, tall: number, until: number): Timed[] {
  const out = [all[first]], lines = Math.max(1, Math.round(room.h / (2 * tall)));
  let own = all[first].mark as Mark;
  for (const next of all.slice(first + 1)) {
    const last = out[out.length - 1], both = markOf([...own.line, ...next.mark.line]);
    if (next.at > until || next.at - last.at > REST || !meets(boxOf(own), boxOf(next.mark), 2.4 * tall)) break;
    if (both.h > room.h + 2.6 * tall * lines || (lines === 1 && both.w > Math.max(1.8 * room.w, 10 * tall) && next.mark.l > own.r + 0.7 * tall)) break;
    out.push(next);
    own = both;
  }
  return out;
}
function onPage(page: ExamPage): Correction[] {
  const own = marksOf(page.elements), has = new Map(page.elements.map((e, i) => [e.id, { e, i }])), tall = heightOf(own), found: Correction[] = [];
  // What was written before there were times lies in the order it was written in.
  const all = own.map((mark): Timed => ({ e: has.get(mark.id)!.e, mark, at: has.get(mark.id)!.e.at ?? 0 })).sort((a, b) => a.at - b.at || has.get(a.e.id)!.i - has.get(b.e.id)!.i);
  for (let i = 1; i < all.length; i++) {
    const struck = new Set(struckBy(all[i], all.slice(0, i), tall)), rules = [all[i]];
    if (!struck.size) continue;
    // Several lines, each with a line of its own through it, go together.
    for (let next; i + 1 < all.length && (next = struckBy(all[i + 1], all.slice(0, i + 1), tall)).length; i++) { for (const one of next) struck.add(one); rules.push(all[i + 1]); }
    const room = markOf([...struck].flatMap(({ mark }) => mark.line)), after = all[i + 1], { l, t, r, b } = room;
    if (!after || after.at - all[i].at > RIGHT_AFTER || after.mark.l > r + BESIDE * tall || after.mark.r < l - BESIDE * tall || after.mark.t > b + UNDER * tall || after.mark.b < t - UNDER * tall) continue;
    const instead = written(all, i + 1, room, tall, Infinity);
    found.push({ page, struck: half([...struck, ...rules].map(({ e }) => e)), instead: half(instead.map(({ e }) => e)) });
  }
  for (const { at, strokes } of page.rewritten) {
    const marks = marksOf(strokes);
    // An Undo brought it back.
    if (!marks.length || strokes.some(({ id }) => has.has(id)) || signsIn(marks) < SLIP) continue;
    const room = markOf(marks.flatMap((mark) => mark.line)), high = heightOf(marks), first = all.findIndex((one) => one.at >= at && one.at <= at + AGAIN && meets(boxOf(room), boxOf(one.mark), 0.3 * room.h));
    if (first >= 0) found.push({ page, struck: half(strokes), instead: half(written(all, first, room, high, at + AGAIN).map(({ e }) => e)) });
  }
  return found;
}
const size = ({ at }: Half) => at.w * at.h;
/** His corrections on these pages, the largest first. */
export const correctionsOf = (pages: readonly ExamPage[]) => pages.flatMap(onPage).sort((a, b) => size(b.struck) + size(b.instead) - size(a.struck) - size(a.instead));
