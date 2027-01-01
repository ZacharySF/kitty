/**
 * The frames of Rika's cat on Home, in cat.webp, all drawn beforehand (scripts/render-home-cat.mjs): her breathing asleep and
 * awake, her head going up, and a blink. Which one is next is decided here; Cat.svelte draws it.
 */
/** A frame in dots, and how many frames stand side by side in the sheet. */
export const W = 170, H = 114, COLUMNS = 10;
/** Where her eyes are, in dots: all that a blink changes. */
export const EYES = { left: 15, right: 42, top: 38, bottom: 44 };
/** From breathed out to breathed in; and the steps in which her head goes up. */
export const BREATHS = 25, STEPS = 30;
const AWAKE = BREATHS, RISES = 2 * BREATHS, BLINK = RISES + STEPS + 1;
export const FRAMES = BLINK + 2;

/** Pictures a second while she only breathes, and the seconds of one breath. */
export const RATE = 12;
const BREATH = 4 * RATE;
/** How long her head takes to go up, and to sink again, in ms. */
export const RISE = 1300, SINK = 1900;
/** She blinks every so many pictures: half shut, shut, half open. */
const BLINKS = 64;

/** The frame at a moment: `up` is how far her head is up, 0 to 1, `beat` the count of pictures since she came. */
export function frameAt(up: number, beat: number): number {
  if (up > 0 && up < 1) return RISES + Math.round(up * STEPS);
  const at = beat % BREATH, middle = (BREATHS - 1) / 2, turn = BREATH / 4;
  return (up ? AWAKE : 0) + (at <= turn ? middle + at : at <= 3 * turn ? middle + 2 * turn - at : at - 3 * turn);
}
/** Her eyes at that moment, if she blinks: the frame they are taken from. */
export function blinkAt(up: number, beat: number): number | null {
  const at = beat % BLINKS;
  return up < 1 || at < BLINKS - 3 ? null : at === BLINKS - 2 ? BLINK + 1 : BLINK;
}
