/** Lightness, chroma and hue in degrees of an sRGB colour (OKLab). */
export function lch(r: number, g: number, b: number): [lightness: number, chroma: number, hue: number] {
  const [R, G, B] = [r, g, b].map((value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, c), ((Math.atan2(c, a) * 180) / Math.PI + 360) % 360];
}
/** 0 below `from`, 1 above `to`, smooth between. */
export function smooth(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
/** How much of a `width` x `height` piece is there at (`x`, `y`): nothing at its edges, all of it `px` further in. */
export const feather = (x: number, y: number, width: number, height: number, px: number) =>
  smooth(0, 1, Math.min(x, width - 1 - x) / px) * smooth(0, 1, Math.min(y, height - 1 - y) / px);
