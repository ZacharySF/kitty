import { saturnModel } from "./saturn.ts";
import { paintBand, type Rgb } from "./sky.ts";

/** CRAM's Dusk as Art.svelte has it, and how large Saturn is on a sleeve, in parts of its side. */
const GROUND: Rgb = [0, 1, 3], INK: Rgb = [235, 239, 244], SWEEP: readonly [Rgb, Rgb, Rgb] = [[244, 125, 103], [247, 186, 119], [118, 195, 229]];
const RADIUS = 0.15;

/** Saturn before the band of stars, still, `side` px wide. */
export function paint(side: number): HTMLCanvasElement {
  const dots = Math.round(side * Math.min(2, devicePixelRatio || 1)), sheet = Object.assign(document.createElement("canvas"), { width: dots, height: dots }), pen = sheet.getContext("2d", { willReadFrequently: true })!;
  const saturn = saturnModel(dots * RADIUS, { ground: GROUND, ink: INK, sweep: SWEEP });
  const left = Math.round(dots / 2 - saturn.cx), top = Math.round(dots / 2 - saturn.cy);
  pen.putImageData(new ImageData(paintBand(dots, dots, { ground: GROUND, ink: INK, accent: SWEEP[0], chat: SWEEP[0] }), dots, dots), 0, 0);
  const picture = pen.getImageData(left, top, saturn.w, saturn.h);
  saturn.paint(0, picture.data);
  pen.putImageData(picture, left, top);
  return sheet;
}
