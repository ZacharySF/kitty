/**
 * A page of things that lie still: drawn once, and after that only where something changed. Moving the page moves what is
 * drawn and fills the strip that came in; zooming a full page stretches a copy until the hand rests, then draws it sharp.
 */
import type { View } from "./wet.ts";

export type Box = { x: number; y: number; w: number; h: number };
export type Painter<T> = {
  /** Everything on the page, the lowest first. */
  items: readonly T[];
  /** Where a thing can leave a mark. */
  box(item: T): Box;
  draw(ctx: CanvasRenderingContext2D, item: T, zoom: number): void;
  /** What lies under them all, in CSS pixels: it must cover the whole of the clipped part. */
  ground(ctx: CanvasRenderingContext2D, view: View, width: number, height: number): void;
  /** Anything whose change means all of it is drawn anew: the colours, a picture that has loaded. */
  look: unknown[];
};
/** A page of more things than this takes longer to draw than a picture lasts. */
const MANY = 250;
/** The hand rests after this long, in ms. */
const REST = 90;

type Rect = [left: number, top: number, right: number, bottom: number];
/** The page on whole pixels of the screen, so what is drawn can be moved without blurring. */
export const onPixels = (view: View, ratio: number): View => ({ x: Math.round(view.x * ratio) / ratio, y: Math.round(view.y * ratio) / ratio, zoom: view.zoom });

export class Scene<T> {
  #canvas: HTMLCanvasElement;
  /** Asks for another picture. */
  #again: () => void;
  #drawn: { view: View; items: readonly T[]; look: unknown[] } | null = null;
  #still: HTMLCanvasElement | null = null; #rest: ReturnType<typeof setTimeout> | undefined;
  constructor(canvas: HTMLCanvasElement, again: () => void) { this.#canvas = canvas; this.#again = again; }
  stop() { clearTimeout(this.#rest); this.#still?.remove(); }

  /** `view` is on whole pixels (`onPixels`). */
  paint(page: Painter<T>, view: View, width: number, height: number, ratio: number) {
    const canvas = this.#canvas, w = Math.round(width * ratio), h = Math.round(height * ratio);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; this.#drawn = null; }
    const last = this.#drawn, same = last && last.look.length === page.look.length && last.look.every((value, i) => value === page.look[i]);
    if (!last || !same) return this.#whole(ctx, page, view, width, height, ratio);
    if (last.view.zoom !== view.zoom || this.#still) {
      if (last.items !== page.items || page.items.length < MANY) return this.#whole(ctx, page, view, width, height, ratio);
      return this.#stretch(ctx, page, last.view, view, width, height, ratio);
    }
    const dx = Math.round((view.x - last.view.x) * ratio), dy = Math.round((view.y - last.view.y) * ratio);
    const parts: Rect[] = [];
    if (dx || dy) {
      if (Math.abs(dx) >= w || Math.abs(dy) >= h) return this.#whole(ctx, page, view, width, height, ratio);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(canvas, dx, dy);
      ctx.globalCompositeOperation = "source-over";
      if (dx) parts.push(dx > 0 ? [0, 0, dx, h] : [w + dx, 0, w, h]);
      if (dy) parts.push(dy > 0 ? [0, 0, w, dy] : [0, h + dy, w, h]);
    }
    if (last.items !== page.items) parts.push(...this.#changed(page, last.items, view, ratio, w, h));
    for (const part of parts) this.#part(ctx, page, view, width, height, ratio, part);
    this.#drawn = { view, items: page.items, look: page.look };
  }

  /** The part of the screen that differs: around everything that came, went or was changed (it is another object then). */
  #changed(page: Painter<T>, before: readonly T[], view: View, ratio: number, w: number, h: number): Rect[] {
    const now = page.items;
    let start = 0, end = 0;
    while (start < before.length && start < now.length && before[start] === now[start]) start++;
    while (end < before.length - start && end < now.length - start && before[before.length - 1 - end] === now[now.length - 1 - end]) end++;
    const gone = new Set(before.slice(start, before.length - end)), scale = view.zoom * ratio;
    const all: Rect = [Infinity, Infinity, -Infinity, -Infinity];
    const add = (item: T) => {
      const { x, y, w: wide, h: high } = page.box(item);
      all[0] = Math.min(all[0], x); all[1] = Math.min(all[1], y); all[2] = Math.max(all[2], x + wide); all[3] = Math.max(all[3], y + high);
    };
    const kept = now.slice(start, now.length - end), stays = new Set(kept);
    // Things put in another order are drawn anew too: which lies on top shows.
    const order = kept.filter((item) => gone.has(item)), was = [...gone].filter((item) => stays.has(item));
    const shuffled = order.some((item, i) => item !== was[i]);
    for (const item of gone) if (shuffled || !stays.has(item)) add(item);
    for (const item of kept) if (shuffled || !gone.has(item)) add(item);
    if (all[0] > all[2]) return [];
    const part: Rect = [Math.max(0, Math.floor(all[0] * scale + view.x * ratio) - 2), Math.max(0, Math.floor(all[1] * scale + view.y * ratio) - 2),
      Math.min(w, Math.ceil(all[2] * scale + view.x * ratio) + 2), Math.min(h, Math.ceil(all[3] * scale + view.y * ratio) + 2)];
    return part[0] < part[2] && part[1] < part[3] ? [part] : [];
  }
  #part(ctx: CanvasRenderingContext2D, page: Painter<T>, view: View, width: number, height: number, ratio: number, [left, top, right, bottom]: Rect) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    page.ground(ctx, view, width, height);
    const scale = ratio * view.zoom;
    ctx.setTransform(scale, 0, 0, scale, ratio * view.x, ratio * view.y);
    const x0 = (left / ratio - view.x) / view.zoom, y0 = (top / ratio - view.y) / view.zoom, x1 = (right / ratio - view.x) / view.zoom, y1 = (bottom / ratio - view.y) / view.zoom;
    for (const item of page.items) {
      const { x, y, w, h } = page.box(item);
      if (x > x1 || y > y1 || x + w < x0 || y + h < y0) continue;
      page.draw(ctx, item, view.zoom);
    }
    ctx.restore();
  }
  #whole(ctx: CanvasRenderingContext2D, page: Painter<T>, view: View, width: number, height: number, ratio: number) {
    this.stop();
    this.#still = null;
    this.#part(ctx, page, view, width, height, ratio, [0, 0, this.#canvas.width, this.#canvas.height]);
    this.#drawn = { view, items: page.items, look: page.look };
  }
  /** What was drawn sharp last, at the new scale: a copy that is only shown larger or smaller, so nothing is drawn. */
  #stretch(ctx: CanvasRenderingContext2D, page: Painter<T>, from: View, view: View, width: number, height: number, ratio: number) {
    const canvas = this.#canvas, k = view.zoom / from.zoom;
    if (!this.#still) {
      const still = (this.#still = document.createElement("canvas"));
      still.width = canvas.width;
      still.height = canvas.height;
      still.getContext("2d", { alpha: false })!.drawImage(canvas, 0, 0);
      still.style.cssText = "pointer-events: none; transform-origin: 0 0";
      canvas.after(still);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      page.ground(ctx, view, width, height);
    }
    this.#still.style.transform = `translate(${view.x - from.x * k}px, ${view.y - from.y * k}px) scale(${k})`;
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => { this.#drawn = null; this.#again(); }, REST);
  }
}
