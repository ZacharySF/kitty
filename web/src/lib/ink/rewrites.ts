/**
 * What he erases and writes again in the same place: that is a second thought, and on a screen it leaves no trace. The
 * strokes that went are given away to be kept with the page (server/src/notes/exam.rs) once he writes where they were.
 */
import { bounds, type Bounds, type CanvasDocument, type CanvasElement } from "../notesCanvas.ts";
import { marksOf } from "./lines.ts";
import { signsIn } from "./signs.ts";

/** So long after it was erased writing there still means it, in ms; passes of the eraser this close together are one. */
export const AGAIN = 120_000;
const ONE = 20_000;
/** Fewer signs are a slip. */
export const SLIP = 3;
/** How far beside it one still writes in the same place, as a part of its height. */
const BESIDE = 0.3;
export const meets = (a: Bounds, b: Bounds, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;

type Gone = { at: number; strokes: CanvasElement[]; room: Bounds };
export class Rewrites {
  #gone: Gone[] = [];
  readonly #keep: (at: number, strokes: CanvasElement[]) => void;
  constructor(keep: (at: number, strokes: CanvasElement[]) => void) { this.#keep = keep; }
  /** Strokes that were on the page are not any more, by the eraser, a scribble or the pen's button. */
  took(before: CanvasDocument, after: CanvasDocument, now = Date.now()) {
    const known = new Set(before.elements.map((e) => e.id)), still = new Set(after.elements.map((e) => e.id)), pieces = after.elements.filter((e) => !known.has(e.id));
    const strokes = before.elements.filter((e) => {
      if (e.kind !== "pen" || e.by || still.has(e.id)) return false;
      // The precise eraser leaves pieces: a stroke of which most is there is not gone.
      const left = pieces.filter((one) => one.at === e.at && meets(one, e));
      return left.reduce((sum, one) => sum + Math.hypot(one.w, one.h), 0) < 0.5 * Math.hypot(e.w, e.h) + 1e-6 && !(left.length && !e.w && !e.h);
    });
    const room = bounds(strokes), last = this.#gone.at(-1);
    if (!room) return;
    if (last && now - last.at < ONE && meets(last.room, room, 2 * Math.max(last.room.h, room.h))) {
      last.strokes = [...last.strokes, ...strokes];
      last.room = bounds(last.strokes)!;
      last.at = now;
    } else this.#gone = [...this.#gone.filter((one) => now - one.at <= AGAIN), { at: now, strokes, room }];
  }
  /** He wrote this. */
  wrote(e: CanvasElement, now = Date.now()) {
    const met = this.#gone.filter((one) => now - one.at <= AGAIN && meets(one.room, e, BESIDE * one.room.h));
    if (!met.length) return;
    this.#gone = this.#gone.filter((one) => !met.includes(one));
    for (const { at, strokes } of met) if (signsIn(marksOf(strokes)) >= SLIP) this.#keep(at, strokes);
  }
  /** Another page is open. */
  clear() { this.#gone = []; }
}
