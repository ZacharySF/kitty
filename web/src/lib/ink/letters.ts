/**
 * What Rika says, in the letters he has written: they are taken from words and formulas that were read, of which it is known
 * which strokes are which sign. A sign counts only once two of his look alike, so one that was read or cut wrongly is none.
 * They are gathered anew from his pages for each answer and kept nowhere: erased, they are gone. Where one sign is missing
 * nothing is written at all.
 */
import { isStroke, type CanvasElement } from "../notesCanvas.ts";
import { bare, parsed, type Part } from "./formula.ts";
import { hold } from "./held.ts";
import { marksOf, wordsOf } from "./lines.ts";
import { markOf, median } from "./marks.ts";
import type { Stroke } from "./neater.ts";
import { placesOf } from "./places.ts";
import { STRIDE, TIME, moved, type Samples } from "./samples.ts";
import { apart, shapeOf } from "./shape.ts";

/** A line of a page as it was read, with its ink. */
export type Sure = { text: string; latex: string | null; elements: CanvasElement[] };
/** A sign as he wrote it once: from its left end and the line it stands on, in heights of a small letter. */
export type Letter = { strokes: Samples[]; w: number };
/** His signs, by what a formula calls them; how far apart he sets letters and words. */
export type Script = { signs: Map<string, Letter[]>; gap: number; space: number };

/** Two signs written alike are this near (shape.ts) or nearer; how many of each are kept, and looked at. */
const ALIKE = 0.09, KEPT = 4, LOOKED = 10;
const SMALL = /^[aceimnorsuvwxz]$/, TAILS = /^[gjpqy,;()[\]|/]$|^\\(?:int|sum|beta|mu|rho|phi|psi|xi|zeta|eta|chi|gamma)$/, TALL = /^[bdfhklA-Z0-9]$/;
const sign = (tex: string, at: number): Part => ({ kind: "sign", tex, at, to: at + 1 });

type Found = { tex: string; of: Stroke[]; foot: number; high: number };
/** The signs of a row that stand on one line, with that line and the height of a small letter there. */
function rowOf(placed: readonly { tex: string; of: Stroke[] }[]): Found[] {
  const boxes = placed.filter(({ of }) => of.length).map((one) => ({ ...one, box: markOf(one.of.flatMap((stroke) => stroke.line)) }));
  const feet = boxes.filter(({ tex }) => (SMALL.test(tex) || TALL.test(tex)) && !TAILS.test(tex)), small = feet.filter(({ tex }) => /^[acemnorsuvwxz]$/.test(tex)), tall = feet.filter(({ tex }) => TALL.test(tex));
  const high = small.length ? median(small.map(({ box }) => box.h)) : median(tall.map(({ box }) => box.h)) / 1.65;
  if (!feet.length || !(high > 0)) return [];
  const foot = median(feet.map(({ box }) => box.b));
  // One that is far from as high as its kind was cut wrongly.
  return boxes.filter(({ tex, box }) => (SMALL.test(tex) ? box.h > 0.55 * high && box.h < (tex === "i" ? 2.4 : 1.6) * high : TALL.test(tex) ? box.h > 1.15 * high && box.h < 3 * high : box.h < 6 * high) && box.w < 4 * high).map(({ tex, of }) => ({ tex, of, foot, high }));
}

const samplesOf = (e: CanvasElement): Samples => (e.ink ? hold(e.ink).samples : Float32Array.from((e.points ?? []).flatMap(([x, y, press], i) => [x, y, press, 0, 0, i * 8])));

/** His script, from what was read of his pages, the newest first. He may be writing on meanwhile: it never holds up the pen for longer than a frame. */
export async function scriptOf(lines: readonly Sure[]): Promise<Script> {
  let since = performance.now();
  const breathe = async () => { if (performance.now() - since > 6) { await new Promise((go) => setTimeout(go)); since = performance.now(); } };
  const found = new Map<string, (Found & { by: Map<string, CanvasElement> })[]>(), gaps: number[] = [], spaces: number[] = [];
  for (const { text, latex, elements } of lines) {
    await breathe();
    if (latex === null && [...text].every((letter) => letter === " " || (found.get(letter)?.length ?? 0) >= LOOKED)) continue;
    const own = elements.filter((e) => isStroke(e) && e.by === undefined), marks = marksOf(own), by = new Map(own.map((e) => [e.id, e]));
    const rows: Found[][] = [];
    if (latex !== null) {
      // What hangs on a sign or stands in a fraction is smaller; what stands in the line is measured by it.
      const { parts } = parsed(latex), row = new Set(parts);
      rows.push(rowOf(placesOf(parts, marks).flatMap(({ part, of }) => (row.has(part) && part.kind === "sign" ? [{ tex: bare(part.tex), of }] : part.kind === "over" && row.has(part) ? [{ tex: "-", of }] : []))));
    } else {
      const words = wordsOf(marks, text);
      words.forEach(({ word, of }, i) => {
        const letters = [...word], placed = placesOf(letters.map((letter, at) => sign(letter, at)), of);
        // A word is cut into its letters or it is not: strokes left over, or a letter without one, say it was not.
        if (placed.length !== letters.length || placed.some((one) => !one.of.length) || new Set(placed.flatMap((one) => one.of)).size !== of.length) return;
        const row = rowOf(placed.map(({ part, of }) => ({ tex: part.kind === "sign" ? part.tex : "", of })));
        rows.push(row);
        const boxes = placed.map((one) => markOf(one.of.flatMap((stroke) => stroke.line))), high = row[0]?.high;
        if (!high) return;
        for (let k = 1; k < boxes.length; k++) gaps.push((boxes[k].l - boxes[k - 1].r) / high);
        const next = words[i + 1];
        if (next) spaces.push((markOf(next.of.flatMap((stroke) => stroke.line)).l - Math.max(...boxes.map((box) => box.r))) / high);
      });
    }
    for (const one of rows.flat()) {
      const all = found.get(one.tex) ?? [];
      if (all.length < LOOKED) found.set(one.tex, [...all, { ...one, by }]);
    }
  }
  const signs = new Map<string, Letter[]>();
  for (const [tex, all] of found) {
    await breathe();
    const shapes = all.map(({ of }) => shapeOf(of)), near = shapes.map(() => shapes.map(() => 0));
    for (let i = 1; i < shapes.length; i++) for (let j = 0; j < i; j++) near[i][j] = near[j][i] = apart(shapes[i], shapes[j]);
    const friends = near.map((row) => row.filter((far) => far < ALIKE).length);
    const middle = friends.indexOf(Math.max(...friends));
    if (friends[middle] < 2) continue;
    const alike = all.map((one, i) => ({ one, far: near[middle][i] })).filter(({ far }) => far < ALIKE).sort((a, b) => a.far - b.far).slice(0, KEPT);
    signs.set(tex, alike.map(({ one }) => letterOf(one)));
  }
  const within = (values: number[], usual: number, low: number, high: number) => Math.max(low, Math.min(high, values.length ? median(values) : usual));
  return { signs, gap: within(gaps, 0.28, 0.05, 0.6), space: within(spaces, 0.9, 0.6, 1.6) };
}
function letterOf({ of, foot, high, by }: Found & { by: Map<string, CanvasElement> }): Letter {
  const left = Math.min(...of.map((stroke) => stroke.l)), order = of.map(({ id }) => by.get(id)!).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return { strokes: order.map((e) => moved(samplesOf(e), e.x - left, e.y - foot, 1 / high, 1 / high)), w: (Math.max(...of.map((stroke) => stroke.r)) - left) / high };
}

/** A stroke of what is written: where it lies, in px from the left end of the first line and from its foot, and when it is written, in ms. */
export type Stretch = { samples: Samples; from: number; to: number };
export type Written = { strokes: Stretch[]; w: number; /** How far it reaches over and under the line it stands on. */ top: number; bottom: number };
/** The wait between two strokes, and the least time one takes. */
const PAUSE = 110, LEAST = 60;

class Pen {
  readonly strokes: Samples[] = [];
  readonly #script: Script;
  #count = new Map<string, number>();
  constructor(script: Script) { this.#script = script; }
  /** A little of what no hand does twice alike: always the same for the same place. */
  #shake() { const n = Math.sin((this.strokes.length + 1) * 12.9898) * 43758.5453; return n - Math.floor(n) - 0.5; }
  /** One sign, its left end at `x`, on the line `y`, `size` px a small letter. Answers with its width; null where he has not written it. */
  put(tex: string, x: number, y: number, size: number, wide?: number): number | null {
    // The first letter of a sentence may be small; a letter that stands for something may not.
    const all = this.#script.signs.get(tex);
    if (!all) return null;
    const n = this.#count.get(tex) ?? 0, one = all[n % all.length], k = size * (1 + 0.06 * this.#shake()), up = 0.05 * size * this.#shake(), across = wide === undefined ? k : wide / Math.max(0.1, one.w);
    this.#count.set(tex, n + 1);
    for (const samples of one.strokes) {
      const own = moved(samples, 0, 0, across, k);
      for (let i = 0; i < own.length; i += STRIDE) { own[i] += x; own[i + 1] += y + up; }
      this.strokes.push(own);
    }
    return one.w * across;
  }
  has = (tex: string) => this.#script.signs.has(tex);
  /** Words on one line; null where a letter is missing. */
  words(text: string, x: number, y: number, size: number): number | null {
    const { gap, space } = this.#script, from = x;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      if (x > from) x += space * size;
      const letters = [...word];
      for (const [i, letter] of letters.entries()) {
        const tex = !this.has(letter) && letters.length > 1 && /\p{Lu}/u.test(letter) ? letter.toLowerCase() : letter, wide = this.put(tex, x + (i ? gap * size : 0), y, size);
        if (wide === null) return null;
        x += wide + (i ? gap * size : 0);
      }
    }
    return x - from;
  }
  /** A formula as he would write it; null where a sign is missing or it has a part that is not put together here. */
  row(parts: readonly Part[], x: number, y: number, size: number): number | null {
    const from = x;
    for (const [i, part] of parts.entries()) {
      const tex = part.kind === "sign" ? bare(part.tex) : "", apart = /^(?:[=+]|-|\\(?:approx|to|le|ge|cdot|times|pm|ne))$/.test(tex);
      if (i) x += this.#script.gap * size * (apart ? 2.2 : 1);
      const wide = this.#part(part, x, y, size);
      if (wide === null) return null;
      x += wide + (apart ? 1.2 * this.#script.gap * size : 0);
    }
    return x - from;
  }
  #part(part: Part, x: number, y: number, size: number): number | null {
    if (part.kind === "sign") return this.put(bare(part.tex), x, y, size);
    if (part.kind === "script") {
      const base = this.row(part.base, x, y, size), after = x + (base ?? 0) + 0.12 * size, small = 0.62 * size;
      const up = part.sup.length ? this.row(part.sup, after, y - 1.15 * size, small) : 0, down = part.sub.length ? this.row(part.sub, after, y + 0.45 * size, small) : 0;
      return base === null || up === null || down === null ? null : after - x + Math.max(up, down);
    }
    if (part.kind !== "over" || !part.bar) return null;
    // Both are tried first, for the longer one says how long the bar is.
    const [top, bottom] = [part.top, part.bottom].map((row) => new Pen(this.#script).row(row, 0, 0, size));
    if (top === null || bottom === null) return null;
    const wide = Math.max(top, bottom) + 0.5 * size, middle = y - 0.55 * size;
    if (this.row(part.top, x + (wide - top) / 2, middle - 0.55 * size, size) === null || this.put("-", x, middle + 0.5 * size, size, wide) === null) return null;
    return this.row(part.bottom, x + (wide - bottom) / 2, middle + 2 * size, size) === null ? null : wide;
  }
}
/** The strokes one after the other, as they are written. */
function timed(strokes: readonly Samples[]): Stretch[] {
  let clock = 0;
  return strokes.map((samples) => {
    const from = clock, to = from + Math.max(LEAST, samples[samples.length - STRIDE + TIME] - samples[TIME]);
    clock = to + PAUSE;
    return { samples, from, to };
  });
}
function written(strokes: Samples[], w: number): Written {
  let [top, bottom] = [0, 0];
  for (const samples of strokes) for (let i = 1; i < samples.length; i += STRIDE) { top = Math.min(top, samples[i]); bottom = Math.max(bottom, samples[i]); }
  return { strokes: timed(strokes), w, top: -top, bottom };
}

/** A piece of a line of Rika's: words, or a formula. */
export type Piece = { text: string } | { tex: string };
/** The line in his hand, or null where he has not written all of its signs yet. `size`: px a small letter. */
export function inHand(script: Script, line: readonly Piece[], size: number): Written | null {
  const pen = new Pen(script);
  let x = 0;
  for (const [i, piece] of line.entries()) {
    if (i) x += script.space * size;
    const wide = "tex" in piece ? pen.row(parsed(piece.tex).parts, x, 0, size) : pen.words(piece.text, x, 0, size);
    if (wide === null) return null;
    x += wide;
  }
  return pen.strokes.length ? written(pen.strokes, x) : null;
}
