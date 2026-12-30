/** A line along a ruler that is only there while a button of the pen is held: straight from where it began, in steps of 15 degrees. */
import type { Clean, XY } from "./shapes.ts";

const STEP = Math.PI / 12;
/** How far past the middle between two steps the tip goes before the line turns to the next, so it does not flutter there. */
const SLACK = 0.02;
/** A line shorter than this has no direction yet; one longer than `POINTS` gets its arrow once the tip is `BACK` behind its end. In px. */
const SHORT = 3, POINTS = 40, BACK = 12;

export class Straight {
  #turn: number | null = null;
  #far = 0;
  /** He turned back at its end: it is an arrow, and stays as it is. */
  arrow = false;
  /** The tip is at (x, y), counted from where the line began, in px of the screen. */
  follow([x, y]: XY) {
    if (this.arrow) return;
    if (Math.hypot(x, y) >= SHORT) {
      const angle = Math.atan2(y, x), off = this.#turn === null ? Infinity : Math.abs(Math.atan2(Math.sin(angle - this.#turn), Math.cos(angle - this.#turn)));
      // Going back along a line that is long enough points it; only a short one may turn round.
      if (off > STEP / 2 + SLACK && !(this.#far > POINTS && off > Math.PI / 2)) { this.#turn = Math.round(angle / STEP) * STEP; this.#far = 0; }
    }
    const along = this.#turn === null ? 0 : x * Math.cos(this.#turn) + y * Math.sin(this.#turn);
    this.#far = Math.max(this.#far, along);
    this.arrow = this.#far > POINTS && along < this.#far - BACK;
  }
  /** The line, `fine` units of the page to a px. */
  shape(fine: number): Clean {
    const turn = this.#turn ?? 0, far = this.#far * fine;
    return { kind: this.arrow ? "arrow" : "line", at: [[0, 0], [Math.cos(turn) * far, Math.sin(turn) * far]] };
  }
}
