import { api, apiFetch } from "../../api";
import { buildStore } from "../../build.svelte";
import type { ThemeId } from "../contract";

/** The side of the kept cover, 3000 px (server/src/looks/covers.rs), over the 1536 px that every place below is written in. */
export const FULL = 3000 / 1536;
export type Canvas = HTMLCanvasElement;

export function canvas(width: number, height = width): { sheet: Canvas; pen: CanvasRenderingContext2D } {
  const sheet = Object.assign(document.createElement("canvas"), { width, height });
  // Kept off the graphics card: there WebKitGTK shows such a canvas once, and nothing of it when it is put into the page again.
  const pen = sheet.getContext("2d", { willReadFrequently: true })!;
  pen.imageSmoothingQuality = "high";
  return { sheet, pen };
}
/** A piece of the cover, `[x, y, width, height]` in the kept file's pixels, at a size of its own. */
export function piece(cover: CanvasImageSource, [x, y, w, h]: readonly [number, number, number, number], width: number, height: number) {
  const made = canvas(width, height);
  made.pen.drawImage(cover, x, y, w, h, 0, 0, width, height);
  return made;
}
/** A round piece round (`x`, `y`). */
export function disc(cover: ImageBitmap, x: number, y: number, radius: number, side: number): Canvas {
  const { sheet, pen } = piece(cover, [x - radius, y - radius, 2 * radius, 2 * radius], side, side);
  pen.globalCompositeOperation = "destination-in";
  pen.beginPath();
  pen.arc(side / 2, side / 2, side / 2 - 0.5, 0, 2 * Math.PI);
  pen.fill();
  return sheet;
}
export async function image(url: string): Promise<HTMLImageElement> {
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  return picture;
}
/** Puts a canvas that was painted here into an element, for `{@attach}`. */
export const holds = (sheet: Canvas) => (box: Element) => {
  box.append(sheet);
  return () => sheet.remove();
};
/** As wide as the widest window of this screen, in its own pixels, and no wider than the file. */
export const wide = () => Math.min(3000, Math.ceil(Math.max(innerWidth, innerHeight, screen.width) * (devicePixelRatio || 1)));

/**
 * One album's cover for as long as the app runs: fetched by the server the first time its theme is turned on, cut here
 * once by `cut`. Without it (no connection) the theme wears its colours alone and one line says so.
 */
export class Cover<Pieces> {
  pieces = $state.raw<Pieces | null>(null);
  #asked: Promise<void> | null = null;
  constructor(private theme: ThemeId, private cut: (cover: ImageBitmap) => Promise<Pieces>) {}

  /** Settles when the pieces are there, or will not be. */
  load = (): Promise<void> => (this.#asked ??= this.#fetch());
  async #fetch(): Promise<void> {
    try {
      const get = () => apiFetch(`/looks/cover?theme=${this.theme}`);
      let answer = await get();
      if (answer.status === 404) {
        await api("/looks/cover", { theme: this.theme });
        answer = await get();
      }
      if (!answer.ok) throw new Error("The cover could not be read from this computer");
      const cover = await createImageBitmap(await answer.blob());
      this.pieces = await this.cut(cover);
      cover.close();
    } catch (cause) {
      // Asked again the next time the theme is turned on.
      this.#asked = null;
      buildStore.error = (cause as Error).message;
    }
  }
}
