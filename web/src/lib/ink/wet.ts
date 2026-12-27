/**
 * The ink that is still wet: a clear canvas over the page that holds only the stroke being written. Each picture clears and
 * fills no more than the end of the line, so a page full of ink costs the same as an empty one.
 */
import type { Nib } from "./inks.ts";
import { Trace, rows, type Dabs } from "./nibs.ts";
import { fillShape, fillsOf, leastWidth, middleOf, type Fills } from "./paint.ts";
import { AHEAD, predicted } from "./predict.ts";
import { Recording, countOf } from "./samples.ts";

/** Where the page is on the screen: its origin in CSS pixels, and its scale. */
export type View = { x: number; y: number; zoom: number };
type Box = [left: number, top: number, right: number, bottom: number];
/** Settled dabs a block; a picture fills only the blocks its cleared part touches. */
const BLOCK = 48;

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
    const trace = this.#trace;
    const { dabs } = trace.update(samples);
    if (trace.settled < this.#blocked) this.#restart();
    while (trace.settled - this.#blocked > BLOCK) {
      const from = this.#blocked, to = from + BLOCK;
      this.#blocks.push({ box: boxOf(dabs, from, to), fills: fillsOf(dabs, from, to) });
      this.#blocked = to;
    }
    const tail = dabs.slice(this.#blocked * 4), last = tail.slice(-4), guess = !ahead || ahead.length ? (ahead ?? []) : [predicted(samples, this.fine, AHEAD)];
    for (const point of guess) if (point) tail.push(point[0], point[1], last[2] * 0.85, last[3]);
    const box = boxOf(tail, 0, rows(tail) - 1), old = this.#tail;
    this.#tail = box;
    const scale = ratio * view.zoom, [ox, oy] = [ratio * view.x, ratio * view.y];
    const dirty = old ? both(old, box) : box;
    // Whole pixels, so the edge of what is cleared leaves no seam.
    const left = Math.floor(dirty[0] * scale + ox) - 2, top = Math.floor(dirty[1] * scale + oy) - 2;
    const right = Math.ceil(dirty[2] * scale + ox) + 2, bottom = Math.ceil(dirty[3] * scale + oy) + 2;
    const seen: Box = [(left - ox) / scale, (top - oy) / scale, (right - ox) / scale, (bottom - oy) / scale];
    const fills = fillsOf(tail);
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
    fillShape(ctx, { fills, middle: leastWidth(view.zoom) ? middleOf(dabs) : null }, this.stroke.color, this.stroke.nib, view.zoom, { x: at[0], y: at[1] });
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
