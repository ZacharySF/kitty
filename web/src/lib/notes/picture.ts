/** A drawn page as a small picture, for finding it along the edge and for last time's page beside a new one. */
import { apiFetch, apiObjectUrl } from "../api";
import { pictureOf, type Shown } from "../ink/slides";
import { bounds, lightPaper, pagePainter, type CanvasDocument, type CanvasElement } from "../notesCanvas";
import { frameOf, HIGH, WIDE } from "./semester";

export type Colours = { ink: string; paper: string };
export function coloursNow(): Colours {
  const style = getComputedStyle(document.documentElement);
  return { ink: style.getPropertyValue("--ink").trim(), paper: style.getPropertyValue("--solid-void").trim() };
}
/** What is missing of it is left out: a picture without one of its images still shows the page. */
async function imagesOf(elements: readonly CanvasElement[]): Promise<Map<string, HTMLImageElement>> {
  const images = new Map<string, HTMLImageElement>();
  await Promise.all([...new Set(elements.flatMap((e) => (e.kind === "image" && e.attachment ? [e.attachment] : [])))].map(async (id) => {
    try {
      const url = await apiObjectUrl(`/notes/attachments/${id}`), image = new Image();
      image.src = url;
      await image.decode().finally(() => URL.revokeObjectURL(url));
      images.set(id, image);
    } catch { /* Without it. */ }
  }));
  return images;
}
const touch = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export async function paintPage(doc: CanvasDocument, { ink, paper }: Colours): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { alpha: false })!;
  canvas.width = WIDE;
  canvas.height = HIGH;
  const seen = new Set(doc.layers.flatMap((layer) => (layer.visible ? [layer.id] : []))), own = bounds(doc.elements.filter((e) => seen.has(e.layer)));
  const under = own ? (doc.slides ?? []).filter((slide) => slide.y < own.y + own.h && own.y < slide.y + slide.h) : [], frame = frameOf(own ?? { x: 0, y: 0, w: 1, h: 1 }, own ? bounds([own, ...under])! : undefined);
  const zoom = WIDE / frame.w, view = { x: -frame.x * zoom, y: -frame.y * zoom, zoom }, dark = !lightPaper(paper);
  const [images, slides] = await Promise.all([imagesOf(doc.elements), Promise.all((doc.slides ?? []).filter((slide) => touch(slide, frame)).map(async (slide): Promise<Shown> => {
    const wide = Math.round(slide.w * zoom), answer = await apiFetch(pictureOf(slide, dark && !slide.own, wide)).catch(() => null);
    return { slide, light: !!slide.own || !dark, pieces: answer?.ok ? [{ image: await createImageBitmap(await answer.blob()), wide, left: 0, top: 0 }] : [] };
  }))]);
  const painter = pagePainter(doc, images, ink, paper, 0, { slides });
  painter.ground(pen, view, WIDE, HIGH);
  pen.setTransform(zoom, 0, 0, zoom, view.x, view.y);
  for (const item of painter.items) if (touch(painter.box(item), frame)) painter.draw(pen, item, zoom);
  for (const { pieces } of slides) for (const { image } of pieces) image.close();
  return canvas;
}
