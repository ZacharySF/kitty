import { sidereal } from "../sun";
import type { Place } from "../place";
import catalogue from "./catalogue.json";
import { place, readStar, type Row } from "./stars";

/** The middle 62 degrees of the sky over `from` at this minute, down to what the eye sees from a town, `side` px wide. */
export function paint(side: number, { latitude, longitude }: Place): HTMLCanvasElement {
  const ratio = Math.min(2, devicePixelRatio || 1), sheet = Object.assign(document.createElement("canvas"), { width: side * ratio, height: side * ratio }), pen = sheet.getContext("2d", { alpha: false })!;
  const turned = sidereal(Date.now()) + (longitude * Math.PI) / 180, view = { width: side, height: side, scale: side / 2 / Math.tan((62 * Math.PI) / 720) }, at = { x: 0, y: 0, high: 0 };
  pen.scale(ratio, ratio);
  for (const row of catalogue as unknown as Row[]) {
    const magnitude = row[2];
    if (magnitude > 5.4) continue;
    const star = readStar(row);
    if (!place(star, turned, latitude, view, at)) continue;
    pen.fillStyle = star.colour;
    pen.globalAlpha = Math.min(1, Math.max(0.3, (6.4 - magnitude) / 3.7));
    pen.beginPath();
    pen.arc(at.x, at.y, Math.max(0.5, 2.5 - 0.42 * magnitude), 0, 7);
    pen.fill();
  }
  return sheet;
}
