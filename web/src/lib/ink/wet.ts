/**
 * The ink that is still wet: a clear canvas over the page that holds only the stroke being written. Each picture clears and
 * fills no more than the end of the line, so a page full of ink costs the same as an empty one.
 */
import { glowOf } from "./fresh.ts";
import { INKS, type Nib } from "./inks.ts";
import { Trace, rows, runOut, type Dabs } from "./nibs.ts";
import { fillShape, fillsOf, leastWidth, middleOf, type Fills } from "./paint.ts";
import { AHEAD, predicted } from "./predict.ts";
import { Recording, countOf } from "./samples.ts";

/** Where the page is on the screen: its origin in CSS pixels, and its scale. */
export type View = { x: number; y: number; zoom: number };
type Box = [left: number, top: number, right: number, bottom: number];
/** Settled dabs a block; a picture fills only the blocks its cleared part touches. */
const BLOCK = 48;

/** `color`: as it is drawn, fresh ink as bright as it is at first. */
export type Stroke = { nib: Nib; width: number; color: string };

const boxOf = (dabs: Dabs, from: number, to: number): Box => {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = from * 4; i <= to * 4; i += 4) {
    const r = dabs[i + 2];
    box[0] = Math.min(box[0], dabs[i] - r); box[1] = Math.min(box[1], dabs[i + 1] - r);
    box[2] = Math.max(box[2], dabs[i] + r); box[3] = Math.max(box[3], dabs[i + 1] + r);
  }
  return box;
};
const both = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const meet = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

export class Wet {
  readonly stroke: Stroke;
  readonly recording = new Recording();
  /** A screen pixel at the zoom it is written at, in the page's units. */
  readonly fine: number;
  #canvas: HTMLCanvasElement;
  #trace: Trace;
  #blocks: { box: Box; fills: Fills }[] = [];
  #blocked = 0;
  #tail: Box | null = null;
  constructor(canvas: HTMLCanvasElement, stroke: Stroke, fine: number) {
    this.#canvas = canvas;
    this.stroke = stroke;
    this.fine = fine;
    this.#trace = new Trace(stroke.nib, stroke.width, fine);
  }

  /**
   * Draws what came since the last picture. `view`: where the stroke's own origin is; `at`: where that is on the page.
   * `ahead`: where the engine says the pen will be; it is guessed where it does not, and `null` where it rests.
   */
  paint(view: View, ratio: number, at: readonly number[], ahead: [number, number][] | null) {
    const { samples } = this.recording, ctx = this.#canvas.getContext("2d");
    if (!ctx || !countOf(samples)) return;
    const trace = this.#trace, { nib, width } = this.stroke, { ends, flat, settles, taper } = INKS[nib];
    const { dabs, ways } = trace.update(samples);
    if (trace.settled < this.#blocked) this.#restart();
    // An end that runs out moves on with the pen: what it has not left yet is not kept.
    while (trace.settled - this.#blocked > BLOCK && (!ends || ways[ways.length - 1] - ways[this.#blocked + BLOCK] > ends.over * width)) {
      const from = this.#blocked, to = from + BLOCK, own = dabs.slice(from * 4, (to + 1) * 4);
      if (ends) runOut(own, ways.slice(from, to + 1), Infinity, ends, width);
      this.#blocks.push({ box: boxOf(own, 0, BLOCK), fills: fillsOf(own, flat && { start: !from, end: false }) });
      this.#blocked = to;
    }
    const tail = dabs.slice(this.#blocked * 4), last = tail.slice(-4), guess = !ahead || ahead.length ? (ahead ?? []) : [predicted(samples, this.fine, AHEAD)];
    const along = ways.slice(this.#blocked);
    for (const point of guess) if (point) {
      along.push(along[along.length - 1] + Math.hypot(point[0] - tail[tail.length - 4], point[1] - tail[tail.length - 3]));
      tail.push(point[0], point[1], last[2] * (taper ? 0.85 : 1), last[3]);
    }
    if (ends) runOut(tail, along, along[along.length - 1], ends, width);
    const glow = settles ? glowOf(width, 0) : 0;
    const box = boxOf(tail, 0, rows(tail) - 1), old = this.#tail;
    this.#tail = box;
    const scale = ratio * view.zoom, [ox, oy] = [ratio * view.x, ratio * view.y];
    // Nothing of it is on the canvas yet: a line that is drawn anew in another colour comes whole.
    const dirty = old ? both(old, box) : this.#blocks.reduce((all, block) => both(all, block.box), box);
    // Whole pixels, so the edge of what is cleared leaves no seam.
    const past = 2 + Math.ceil((glow / 2) * scale), left = Math.floor(dirty[0] * scale + ox) - past, top = Math.floor(dirty[1] * scale + oy) - past;
    const right = Math.ceil(dirty[2] * scale + ox) + past, bottom = Math.ceil(dirty[3] * scale + oy) + past;
    const seen: Box = [(left - ox) / scale, (top - oy) / scale, (right - ox) / scale, (bottom - oy) / scale];
    const fills = fillsOf(tail, flat && { start: !this.#blocked, end: true });
    for (const block of this.#blocks) {
      if (!meet(block.box, seen)) continue;
      for (const { level, path } of block.fills) {
        const own = fills.find((fill) => fill.level === level);
        if (own) own.path.addPath(path); else fills.push({ level, path: new Path2D(path) });
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(left, top, right - left, bottom - top);
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    fillShape(ctx, { fills, middle: leastWidth(view.zoom) ? middleOf(dabs) : null }, this.stroke.color, nib, view.zoom, { x: at[0], y: at[1] }, glow);
    ctx.restore();
  }
  /** Takes the stroke off this canvas: it is on the page now, or was called off. */
  clear() {
    const ctx = this.#canvas.getContext("2d");
    ctx?.setTransform(1, 0, 0, 1, 0, 0);
    ctx?.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }
  /** The first samples said there is no pressure, a later one that there is: all of it is worked out again. */
  #restart() { this.#blocks = []; this.#blocked = 0; this.#tail = null; this.clear(); }
}
