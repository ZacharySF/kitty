/** Fresh ink: the brightest thing on the page when it is written, a soft grey a minute later. Its age is never saved. */
export const SETTLES = 60_000;

/** Of `#rgb`, `#rrggbb` or `rgb(…)`; what is none of these counts as black. */
function channels(color: string): number[] {
  if (!color.startsWith("#")) { const found = color.match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number); return found?.length === 3 ? found : [0, 0, 0]; }
  const each = color.length === 4 ? 1 : 2;
  return [0, 1, 2].map((i) => parseInt(color.slice(1 + i * each, 1 + (i + 1) * each).padStart(2, color[1 + i * each]), 16));
}
/** The colour `age` (0…1) into settling on `paper`: from lighter than its ink to two fifths of the way into the paper; on light paper from darker. */
export function shadeOf(color: string, paper: string, age: number): string {
  const under = channels(paper), light = under[0] + under[1] + under[2] > 382;
  return `#${channels(color).map((value, i) => {
    const first = value + ((light ? 0 : 255) - value) * 0.6, last = value + (under[i] - value) * 0.4;
    return Math.round(first + (last - first) * age).toString(16).padStart(2, "0");
  }).join("")}`;
}
/** How much broader a stroke `width` wide is then, by a hair all round. */
export const glowOf = (width: number, age: number) => ((1 - age) * width) / 3;
