/** What he drew in her field, as a picture among those she gets: dark on white, so every model sees it. */
import { exportSVG, lightPaper, type CanvasDocument } from "../notesCanvas";
import { base64 } from "../notes/importFile";
import type { Picture } from "./pictures";

/** Twice as fine as he saw it; never longer than a picture may be. */
const FINE = 2, SIDE = 1568;

/** The other way round, dark for light, with every colour its own hue. Done twice it is what it was. */
function turned(pixels: Uint8ClampedArray) {
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [255 - pixels[i], 255 - pixels[i + 1], 255 - pixels[i + 2]], twice = 2 * (0.213 * r + 0.715 * g + 0.072 * b);
    pixels[i] = twice - r;
    pixels[i + 1] = twice - g;
    pixels[i + 2] = twice - b;
  }
}
export async function pictureOf(doc: CanvasDocument): Promise<Picture> {
  const paper = getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim(), light = lightPaper(paper), image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await exportSVG(doc, light ? "#ffffff" : "#000000"))}`;
  await image.decode();
  const fine = Math.min(FINE, SIDE / Math.max(image.width, image.height)), width = Math.round(image.width * fine), height = Math.round(image.height * fine);
  const canvas = Object.assign(document.createElement("canvas"), { width, height }), pen = canvas.getContext("2d")!;
  pen.drawImage(image, 0, 0, width, height);
  if (!light) { const all = pen.getImageData(0, 0, width, height); turned(all.data); pen.putImageData(all, 0, 0); }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("The drawing could not be made a picture.");
  return { url: URL.createObjectURL(blob), data: await base64(blob), width, height, drawn: true };
}
