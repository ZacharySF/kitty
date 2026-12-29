/** Sounds and strokes, tied by the clock: which sound was there when a stroke was written, and what of it is lost on the way. */
import { beganAt, type CanvasElement } from "../notesCanvas.ts";

/** A recording as the server tells of it: when it began (ms since 1970), how long it is (ms), and how loud (0…255). */
export type Sound = { id: string; started: number; long: number; bars: number[] };
/** The sound that ran when a stroke was begun, the last one where two did. */
export function soundOf(e: CanvasElement, sounds: readonly Sound[]): Sound | undefined {
  const at = beganAt(e);
  if (at === undefined) return undefined;
  for (let i = sounds.length - 1; i >= 0; i--) if (at >= sounds[i].started && at <= sounds[i].started + sounds[i].long) return sounds[i];
  return undefined;
}
/** Just before a stroke, where listening begins, in ms: what is written was said a moment earlier. */
const BEFORE = 1000;
export const listensFrom = (e: CanvasElement, sound: Sound) => Math.max(0, beganAt(e)! - sound.started - BEFORE);

/**
 * Keeps a recording as long as the time it was made in. A busy page loses a buffer now and then, and every word after it
 * would come early: what is missing is made up for with silence.
 */
export class Silence {
  #rate: number; #most: number;
  #samples = 0;
  /** `most`: a gap longer than this, in ms, is no gap. */
  constructor(rate: number, most: number) { this.#rate = rate; this.#most = most; }
  /** How many silent samples go before `coming` ones that end `at` ms after the beginning; null where it broke off for too long. */
  before(at: number, coming: number): number | null {
    const missing = at - ((this.#samples + coming) / this.#rate) * 1000;
    if (missing > this.#most) return null;
    // A buffer that is only late is no loss.
    const gap = missing > 400 ? Math.round((missing / 1000) * this.#rate) : 0;
    this.#samples += gap + coming;
    return gap;
  }
}
