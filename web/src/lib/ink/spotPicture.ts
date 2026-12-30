/** The picture of a spot as Rika gets it: its strokes, large enough to be read, on the part of the slide they stand on, and nothing else of the page. */
import { apiFetch } from "../api";
import { emptyDocument, pagePainter, painted, type CanvasElement } from "../notesCanvas";
import { heightOf } from "./marks";
import { marksOf } from "./lines";
import { pictureOf as slidePicture } from "./slides";
import type { Spot } from "./spot";

/** The longest side of it, how high a sign in it is, and the room around it, in px. */
const MOST = 1400, SIGN = 44, AROUND = 26;
export async function pictureOf({ room, elements, slide }: Spot, images: Map<string, HTMLImageElement>, ink: string, paper: string, dark: boolean): Promise<Blob> {
  const part = slide?.part, [l, t, r, b] = part ? [Math.min(room.l, part.x), Math.min(room.t, part.y), Math.max(room.r, part.x + part.w), Math.max(room.b, part.y + part.h)] : [room.l, room.t, room.r, room.b];
  const marks = marksOf(elements), side = Math.max(r - l, b - t, 1), scale = Math.min((MOST - 2 * AROUND) / side, marks.length ? Math.max(SIGN / Math.max(1e-6, heightOf(marks)), part ? 2 : 0) : 2);
  const canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { alpha: false })!;
  canvas.width = Math.max(64, Math.ceil((r - l) * scale + 2 * AROUND));
  canvas.height = Math.max(64, Math.ceil((b - t) * scale + 2 * AROUND));
  pen.fillStyle = paper;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.setTransform(scale, 0, 0, scale, AROUND - l * scale, AROUND - t * scale);
  if (slide) {
    const wide = Math.min(2400, Math.round(slide.of.w * scale)), response = await apiFetch(slidePicture(slide.of, dark && !slide.of.own, wide));
    if (response.ok) {
      const image = await createImageBitmap(await response.blob()), k = image.width / slide.of.w, { x, y, w, h } = slide.part;
      pen.drawImage(image, (x - slide.of.x) * k, (y - slide.of.y) * k, w * k, h * k, x, y, w, h);
      image.close();
    }
  }
  const page = { ...emptyDocument(), elements: elements.map((e): CanvasElement => ({ ...e, layer: "default" })) }, painter = pagePainter(page, images, ink, paper);
  for (const e of painted(page)) painter.draw(pen, e, scale);
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No picture"))), "image/png"));
}
