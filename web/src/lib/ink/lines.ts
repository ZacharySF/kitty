/**
 * What of a page is given to be read, and what a reading of it says about its strokes: which lines there are, which of them
 * nobody has read yet, which strokes a word is, and what a line drawn under words lies under. Strokes only; nothing is read.
 */
import type { CanvasElement } from "../notesCanvas.ts";
import { fractionAt, heightOf, isLevel, lineOnPage, markOf, median, type Mark, type Room } from "./marks.ts";
import { writtenLines, type Stroke } from "./neater.ts";

/** A line of writing: its strokes from left to right, and the room they take. */
export type WrittenLine = Mark & { of: Stroke[] };
const lineOf = (of: Stroke[]): WrittenLine => ({ ...markOf(of.flatMap((mark) => mark.line)), of });
/** The pen's strokes as marks; a marker's band is no writing, and what Rika put there is not his. */
export const marksOf = (elements: readonly CanvasElement[]): Stroke[] => elements.filter((e) => e.kind === "pen" && !e.by).map((e) => ({ ...markOf(lineOnPage(e)), id: e.id }));

/** Whether two parts stand in one line: at one height and near, or the smaller hangs on the larger as an index does. */
function together(a: WrittenLine, b: WrittenLine, tall: number): boolean {
  const beside = Math.max(0, a.l - b.r, b.l - a.r), shared = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  if (beside < 2 * tall && shared > 0.45 * Math.min(a.h, b.h)) return true;
  const small = a.h < b.h ? a : b;
  return small.h < 0.9 * tall && small.w < 2.5 * tall && beside < 0.6 * tall && shared > -0.35 * tall;
}
/** A tall sign with a hook at its ends that stands right beside this line, as an integral does: Neater leaves it alone as a drawing, a reader needs it. */
function integral(mark: Stroke, line: WrittenLine, tall: number): boolean {
  if (mark.h < 1.4 * tall || mark.h > 7 * tall || mark.w > 0.8 * mark.h || Math.max(0, line.l - mark.r, mark.l - line.r) > 1.2 * tall) return false;
  if (Math.min(mark.b, line.b) - Math.max(mark.t, line.t) < 0.6 * line.h) return false;
  const { line: points } = mark, [a, b] = [points[0], points[points.length - 1]], ends = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const off = Math.max(...points.map(([x, y]) => Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])))) / (ends || 1);
  // A frame comes back to where it began.
  return ends > 0.6 * mark.h && off > 0.04 * mark.h;
}
/** The lines of a page as they are read: for Neater an index may be a row of its own, a reader has to see it in its place. */
export function readingLines(marks: Stroke[]): WrittenLine[] {
  const tall = heightOf(marks), lines = writtenLines(marks).map(lineOf);
  for (let i = 0; i < lines.length; i++) for (let j = 0; j < i; j++) {
    if (!together(lines[i], lines[j], tall)) continue;
    lines[j] = lineOf([...lines[j].of, ...lines[i].of]);
    lines.splice(i, 1);
    i = j - 1;
    break;
  }
  const lone = new Set(marks);
  for (const { of } of lines) for (const mark of of) lone.delete(mark);
  for (const mark of [...lone]) {
    const at = lines.findIndex((line) => integral(mark, line, tall));
    if (at < 0) continue;
    // Its limits went with it.
    const limits = [...lone].filter((one) => one !== mark && one.h < 0.9 * tall && one.w < 1.5 * tall && one.l < mark.r + 0.8 * tall && one.r > mark.l - 0.3 * tall && one.t < mark.b + 0.5 * tall && one.b > mark.t - 0.5 * tall);
    for (const one of [mark, ...limits]) lone.delete(one);
    lines[at] = lineOf([...lines[at].of, mark, ...limits]);
  }
  for (const line of lines) line.of.sort((a, b) => a.l - b.l);
  return lines;
}

/**
 * The words a stroke was drawn under, if it is such a line: level, long, right below something written before it, with
 * nothing under it that would make it the bar of a fraction.
 */
export function underlined(line: Stroke, all: readonly Stroke[]): Stroke[] | null {
  const others = all.filter((mark) => mark !== line), tall = heightOf(others);
  if (!isLevel(line) || line.w < 1.6 * tall || fractionAt(line, others, tall)) return null;
  const over = others.filter((mark) => mark.cx > line.l - 0.5 * tall && mark.cx < line.r + 0.5 * tall && mark.cy < line.cy && mark.b > line.cy - 1.3 * tall);
  // Nothing right over a part of it is a dash that goes on, not a line under words.
  return over.length >= 3 && markOf(over.flatMap((mark) => mark.line)).w > 0.6 * line.w ? over : null;
}

export type Read = { strokes: string[] };
/** New strokes that are looked at together: more than one picture holds, and few enough that the pen never waits for it. */
const AT_ONCE = 400;
/** What stands no further than `far` over or under these. */
function around(some: readonly Stroke[], all: readonly Stroke[], far: number): Stroke[] {
  const bands: [number, number][] = [];
  for (const { t, b } of [...some].sort((one, other) => one.t - other.t)) {
    const last = bands.at(-1);
    if (last && t - far <= last[1]) last[1] = Math.max(last[1], b + far); else bands.push([t - far, b + far]);
  }
  return all.filter(({ cy }) => bands.some(([t, b]) => cy > t && cy < b));
}
/**
 * The lines nobody has read yet: each that holds a stroke without a reading, whole; on a page full of them the upper ones first.
 * A line under words is no part of them. `known`: the readings that still hold for the ink as it is; `sight`: only what is
 * seen; `none`: strokes that were found to be no writing, which are not looked at again and grow by those found now.
 */
export function unread(elements: readonly CanvasElement[], known: readonly Read[], { sight, none = new Set() }: { sight?: Room; none?: Set<string> } = {}): WrittenLine[] {
  const written = marksOf(elements), has = new Set(known.flatMap(({ strokes }) => strokes)), far = 5 * heightOf(written);
  const fresh = written.filter((mark) => !has.has(mark.id) && !none.has(mark.id) && (!sight || (mark.l < sight.r && mark.r > sight.l && mark.t < sight.b && mark.b > sight.t)));
  if (fresh.length > AT_ONCE) fresh.sort((a, b) => a.cy - b.cy);
  for (let from = 0; from < fresh.length; from += AT_ONCE) {
    const wanted = new Set(fresh.slice(from, from + AT_ONCE)), marks = around([...wanted], written, far), under = new Set(marks.filter((mark) => isLevel(mark) && underlined(mark, marks)));
    const lines = [...wanted].every((mark) => under.has(mark)) ? [] : readingLines(marks.filter((mark) => !under.has(mark))).filter((line) => line.of.some((mark) => wanted.has(mark)));
    const used = new Set(lines.flatMap(({ of }) => of));
    for (const mark of wanted) if (!used.has(mark)) none.add(mark.id);
    if (lines.length) return lines;
  }
  return [];
}

/** The strokes of each word of a line that says `text`: cut where the gaps are and where each word has about the room its letters need. */
export function wordsOf(line: readonly Stroke[], text: string): { word: string; of: Stroke[] }[] {
  const words = text.split(/\s+/).filter(Boolean), all = [...line].sort((a, b) => a.l - b.l), n = all.length, k = words.length;
  if (k < 2 || n < k) return words.length ? [{ word: words.join(" "), of: all }] : [];
  const whole = markOf(all.flatMap((mark) => mark.line)), letters = words.map((word) => [...word].reduce((sum, letter) => sum + (/[iljt.,:;'!|()1]/.test(letter) ? 0.55 : /[mwMW]/.test(letter) ? 1.5 : 1), 0));
  const wide = whole.w / (letters.reduce((a, b) => a + b, 0) + 0.8 * (k - 1)), reach = new Float64Array(n + 1).fill(-Infinity);
  for (let i = 0; i < n; i++) reach[i + 1] = Math.max(reach[i], all[i].r);
  const gaps = all.map((mark, i) => (i ? mark.l - reach[i] : 0)), usual = Math.max(0.3 * wide, median(gaps.filter((gap) => gap > 0), 0.8));
  const cost = Array.from({ length: k + 1 }, () => new Float64Array(n + 1).fill(Infinity)), from = Array.from({ length: k + 1 }, () => new Int32Array(n + 1));
  cost[0][0] = 0;
  for (let i = 1; i <= k; i++) for (let to = i; to <= n - (k - i); to++) for (let at = i - 1; at < to; at++) {
    if (cost[i - 1][at] === Infinity) continue;
    const room = Math.max(...all.slice(at, to).map((mark) => mark.r)) - all[at].l, off = Math.log((room + 0.4 * wide) / ((letters[i - 1] + 0.4) * wide));
    const own = cost[i - 1][at] + 2 * off * off + (at ? 1.2 * Math.max(-1.5, 1 - gaps[at] / usual) : 0);
    if (own < cost[i][to]) { cost[i][to] = own; from[i][to] = at; }
  }
  const out: { word: string; of: Stroke[] }[] = [];
  for (let i = k, to = n; i > 0; i--) { const at = from[i][to]; out.unshift({ word: words[i - 1], of: all.slice(at, to) }); to = at; }
  return out;
}
/** Letters and digits as they are compared: `Café` is `cafe`. */
const bare = (text: string) => text.normalize("NFD").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
/** The strokes to show for what was looked for: the words that begin with one of its words, or hold it; all of the line where no word does. */
export function lookedFor(line: readonly Stroke[], text: string, wanted: string): Stroke[] {
  const asked = wanted.split(/\s+/).map(bare).filter(Boolean), hits = wordsOf(line, text).filter(({ word }) => asked.some((one) => bare(word).startsWith(one) || (one.length > 2 && bare(word).includes(one))));
  return hits.length ? hits.flatMap(({ of }) => of) : [...line];
}
