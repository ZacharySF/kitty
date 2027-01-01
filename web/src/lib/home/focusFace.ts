/**
 * What Home shows of a focus and of the break after it, in numbers: how many of her dots are there, how light it is behind
 * her, how large she is, and which tile of focus.webp (scripts/render-home-cat.mjs) she is. Pure; Focus.svelte draws it.
 */
import { BREATHS, FRAMES, H as HIGH, W as WIDE } from "./catSheet.ts";

/** She has so many times the dots of the cat on Home, each way. */
export const TIMES = 2;
export const W = WIDE * TIMES, H = HIGH * TIMES;
/** The sheet is that of Home's cat without her breaths asleep; its last tile holds the light at which each dot comes. */
export const SHARES = FRAMES - BREATHS;
/** Her middle and the row under her lowest dots, in cells; and how far those dots are from the foot of the window, in px. */
export const MIDDLE = 86 * TIMES, GROUND = 111 * TIMES, FEET = 78;
/** So much of the window she needs, in cells: her width, and her height once her head is up. */
const BODY = 300, TALL = 190, AIR = 16;

/** One of her dots in device pixels: as large as drawn, less where the window has no room for her. */
export function dotFor(wide: number, high: number, ratio: number): number {
  return Math.max(1, Math.min(Math.round(3.2 * ratio), Math.floor((wide * ratio) / BODY), Math.floor(((high - FEET - AIR) * ratio) / TALL)));
}

const share = (value: number) => Math.max(0, Math.min(1, value));
/** How many of `dots` are there with `left` of `length` seconds to go: the same number comes every second, and at the end all are. */
export const dotsAt = (left: number, length: number, dots: number) => Math.min(dots, Math.floor(share(1 - left / length) * (dots + 1)));
/** Her cells in the order they come, the bright ones rather first. `light` is the last tile: what is never lit has none. */
export function inOrder(light: Uint8Array): Uint32Array {
  const keys = new Float64Array(light.length), cells: number[] = [];
  let seed = 11;
  for (let cell = 0; cell < light.length; cell++) {
    if (!light[cell]) continue;
    seed = (seed * 48271) % 2147483647;
    keys[cell] = light[cell] / 255 + (seed / 2147483647) * 0.6;
    cells.push(cell);
  }
  return Uint32Array.from(cells.sort((a, b) => keys[a] - keys[b]));
}

/** So many seconds before the end it begins to get light. */
export const DAWN = 60;
/** How light it is with `left` seconds to go: 0 is black, 1 the morning. */
export const lightAt = (left: number) => share(1 - left / DAWN);
/** The grey of the minutes on that light: nearly black once the window is half light. */
export function greyOn(light: number): string {
  const over = share((light - 0.47) / 0.06), by = 1 - 0.92 * over * over * (3 - 2 * over);
  return `rgb(${[134, 134, 139].map((value) => Math.round(value * by)).join(" ")})`;
}
/** "13:45". */
export const minutesOf = (left: number) => `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
