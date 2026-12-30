/**
 * The pictures of the pages under the pen as it runs along the edge. Each has to stand there with the next picture of the
 * screen, so all of them are unpacked at half their size, the nearest first; the one the pen rests on follows at its full.
 */
import type { DrawnPage } from "./semester";
import { HIGH, WIDE } from "./semester";

/** So many are kept at their full size. */
const WHOLE = 12;
export class Leaves {
  #half = new Map<number, ImageBitmap>();
  #whole = new Map<number, ImageBitmap>();
  #asked = new Set<string>();
  #gone = false;
  #picture: (page: DrawnPage) => Promise<Blob | null>;
  #came: (id: number) => void;
  /** `came`: a better picture of this page is there. */
  constructor(picture: (page: DrawnPage) => Promise<Blob | null>, came: (id: number) => void) { this.#picture = picture; this.#came = came; }
  of(id: number): ImageBitmap | undefined { return this.#whole.get(id) ?? this.#half.get(id); }
  async #unpack(page: DrawnPage, whole: boolean) {
    const name = `${page.id} ${whole}`, kept = whole ? this.#whole : this.#half;
    if (this.#asked.has(name) || kept.has(page.id)) return;
    this.#asked.add(name);
    try {
      const blob = await this.#picture(page);
      if (!blob || this.#gone) return;
      const image = await createImageBitmap(blob, whole ? {} : { resizeWidth: WIDE / 2, resizeHeight: Math.round(HIGH / 2), resizeQuality: "high" });
      if (this.#gone) return image.close();
      kept.set(page.id, image);
      if (whole && kept.size > WHOLE) { const [oldest, old] = kept.entries().next().value!; kept.delete(oldest); old.close(); }
      this.#came(page.id);
    } catch { /* Its name and day still show. */ } finally { this.#asked.delete(name); }
  }
  /** All of them, from the `at`th outwards. */
  async unpack(pages: readonly DrawnPage[], at: number) {
    const order = pages.map((page, i) => ({ page, away: Math.abs(i - at) })).sort((a, b) => a.away - b.away);
    // A few at a time: the one that is asked for next does not wait behind all the others.
    const four = Array.from({ length: 4 }, async () => { for (let next = order.shift(); next && !this.#gone; next = order.shift()) await this.#unpack(next.page, false); });
    await Promise.all(four);
  }
  sharpen(page: DrawnPage) { return this.#unpack(page, true); }
  close() {
    this.#gone = true;
    for (const kept of [this.#half, this.#whole]) { for (const image of kept.values()) image.close(); kept.clear(); }
  }
}
