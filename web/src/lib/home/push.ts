/** When the wheel or two fingers push the letters out, and when they only scroll. Pure: each event brings its time. */

/** So long the wheel rests before a new movement begins, in ms. */
export const REST = 250;
/** So many events in a row that grow smaller are no hand any more: a touchpad runs on by itself. */
const RUNS_ON = 4;

/** `by` px one to one; only where it is `sure` that a hand does it may they go past the half. */
export type Pushed = { by: number; sure: boolean };

export class Push {
  #last: number;
  #does: "scroll" | "push" | "over" = "over";
  #sizes: number[] = [];
  #falling = 0;
  /** What was moving when the page opened does not count: the wheel rests first. */
  constructor(now: number) { this.#last = now; }

  /** `by` px down at `time`, the page at its end or not: null scrolls as ever, "over" is let go. */
  wheel(by: number, time: number, atEnd: boolean): Pushed | "over" | null {
    const rested = time - this.#last >= REST, size = Math.abs(by);
    this.#last = time;
    if (rested) {
      this.#does = atEnd && by > 0 ? "push" : "scroll";
      this.#sizes = [];
      this.#falling = 0;
    }
    if (this.#does === "scroll") return null;
    if (this.#does === "over") return "over";
    const sizes = (this.#sizes = [...this.#sizes, size].slice(-4)), before = sizes.at(-2) ?? 0;
    // Two against the two before them: one event that is larger by chance hides nothing.
    const falls = size < before || (sizes.length === 4 && sizes[2] + sizes[3] < sizes[0] + sizes[1]);
    this.#falling = falls ? this.#falling + 1 : 0;
    if (this.#falling >= RUNS_ON) { this.#does = "over"; return "over"; }
    return { by, sure: !falls };
  }
}
