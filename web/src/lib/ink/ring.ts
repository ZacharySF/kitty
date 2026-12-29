/** What stands in the ring around the tip, each always in the same direction, so the hand learns it without looking. */
import type { Nib } from "./inks.ts";

export type Take = { nib: Nib } | { colour: string } | { tool: "eraser" | "lasso" };
/** From where to where it reaches and where its sign stands, in degrees clockwise from the right. */
export type Place = { from: number; to: number; at: number; take: Take };
const NIBS: readonly Nib[] = ["even", "broad", "brush", "fresh"];
/** The white of the ring, which stands for the ink of the theme, too. */
export const PLAIN = "#f4f1fa";
const COLOURS = [PLAIN, "#beafea", "#88b8ef", "#80c5c0", "#e99eb4"];
const place = (at: number, half: number, take: Take): Place => ({ from: at - half, to: at + half, at, take });
export const PLACES: readonly Place[] = [
  ...NIBS.map((nib, i) => place(-135 + i * 30, 15, { nib })),
  place(0, 30, { tool: "lasso" }),
  ...COLOURS.map((colour, i) => place(138 - i * 24, 12, { colour })),
  place(180, 30, { tool: "eraser" }),
];
/** So near its middle nothing is aimed at, in px. */
const MIDDLE = 16;
/** What a movement by (dx, dy) aims at. */
export function placeAt(dx: number, dy: number): Place | null {
  if (Math.hypot(dx, dy) < MIDDLE) return null;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return PLACES.find(({ from, to }) => [angle, angle + 360].some((turn) => turn >= from && turn < to)) ?? null;
}
