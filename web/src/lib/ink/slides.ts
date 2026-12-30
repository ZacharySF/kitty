/**
 * The pages of a PDF under the pen, one below the other. The file stays on this computer and its pages are drawn there
 * (kitty.core.note_slides) for exactly the pixels they take on the screen, so they are sharp at any zoom; only those in
 * sight, and the ones before and after, are ever drawn or kept.
 */
import { apiFetch } from "../api.ts";
import type { View } from "./wet.ts";

/** One page of a file, on the page of notes. `own`: in its own colours instead of turned dark. */
export type Slide = { file: string; page: number; x: number; y: number; w: number; h: number; own?: boolean };
/** A picture of a part of a slide, whose corner is at (left, top) when the whole slide is `wide` pixels wide. */
type Piece = { image: ImageBitmap; wide: number; left: number; top: number };
/** A slide with what is there of its pictures: another object whenever they change. `light`: dark words on a light ground. */
export type Shown = { slide: Slide; pieces: readonly Piece[]; light: boolean };

/** Where the first slide stands, how wide each is, and what is between two: room is left beside them to write. */
const OWN = { left: 48, wide: 934, between: 48 };
export const TOP = 58;
/** Those of a class, which come by themselves (lib/classes): what stands beside them needs more room. */
export const LECTURE: typeof OWN = { left: 84, wide: 900, between: 40 };
/** The slides of a file whose pages are `pages` (their widths and heights), below everything that is there. */
export function laidOut(file: string, pages: readonly (readonly [number, number])[], there: readonly { x: number; y: number; w: number; h: number }[], slides: readonly Slide[] = [], { left, wide, between } = OWN): Slide[] {
  const x = slides[0]?.x ?? left;
  let y = there.length ? Math.max(...there.map((item) => item.y + item.h)) + between : TOP;
  return pages.map(([w, h], i) => {
    const slide = { file, page: i + 1, x, y: Math.round(y), w: wide, h: Math.round((wide * h) / w) };
    y = slide.y + slide.h + between;
    return slide;
  });
}
export const slideAt = (slides: readonly Shown[], x: number, y: number) => slides.find(({ slide }) => x >= slide.x && y >= slide.y && x <= slide.x + slide.w && y <= slide.y + slide.h);
/** The slide in the middle of what is in sight, for the menu. */
export function middleSlide(slides: readonly Slide[], view: View, width: number, height: number): number {
  const [x, y] = [(width / 2 - view.x) / view.zoom, (height / 2 - view.y) / view.zoom];
  const away = (slide: Slide) => Math.max(0, slide.y - y, y - slide.y - slide.h) + Math.max(0, slide.x - x, x - slide.x - slide.w);
  return slides.reduce((best, slide, i) => (best < 0 || away(slide) < away(slides[best]) ? i : best), -1);
}

/** What is there of a slide, on whole pixels: a picture made for this size is not touched. */
export function drawSlide(ctx: CanvasRenderingContext2D, { slide, pieces }: Shown) {
  if (!pieces.length) return;
  const { a: scale, e, f } = ctx.getTransform(), x = Math.round(slide.x * scale + e), y = Math.round(slide.y * scale + f), wide = Math.round(slide.w * scale);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = "high";
  for (const { image, wide: made, left, top } of pieces) {
    const k = wide / made;
    ctx.drawImage(image, x + left * k, y + top * k, image.width * k, image.height * k);
  }
  ctx.restore();
}

/** The side of a part, and the most pixels of a whole slide: a larger one is drawn in parts, those in sight. */
export const PART = 1024, WHOLE = 5_000_000;
/** The most pixels of all pictures that are kept. */
const KEPT = 50_000_000;
/** While the page is zoomed what is there is stretched; new pictures are drawn once it rests this long, in ms. */
const REST = 120;
/** Below this zoom a slide is an overview: a larger picture that is there will do. */
const SMALL = 0.5;

type Kept = { whole: Piece | null; parts: Piece[]; light: boolean; seen: number };
type Job = { of: string; slide: Slide; dark: boolean; wide: number; part?: [left: number, top: number] };
const pixelsOf = ({ whole, parts }: Kept) => [...(whole ? [whole] : []), ...parts].reduce((all, { image }) => all + image.width * image.height, 0);

export const pictureOf = (slide: Pick<Slide, "file" | "page">, dark: boolean, wide: number, part?: readonly [number, number]) =>
  `/notes/slides/${slide.file}/${slide.page}?width=${wide}${dark ? "&dark=1" : ""}${part ? `&left=${part[0]}&top=${part[1]}` : ""}`;

export class SlideShow {
  shown: readonly Shown[] = [];
  #slides: readonly Slide[] = [];
  #dark = true;
  #pictures = new Map<string, Kept>();
  #jobs: Job[] = [];
  #busy = new Set<string>();
  #failed = new Set<string>();
  /** Pixels of the screen to one of the page. */
  #scale = 0;
  #zoom = 0; #turn = 0;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #again: () => void;
  #lost: () => void;
  constructor(again: () => void, lost: () => void) { this.#again = again; this.#lost = lost; }
  stop() { clearTimeout(this.#rest); this.#jobs = []; this.#slides = []; }

  #name = (slide: Slide) => `${slide.file} ${slide.page} ${this.#dark && !slide.own ? "dark" : "own"}`;
  #show(slide: Slide): Shown {
    const kept = this.#pictures.get(this.#name(slide));
    return { slide, pieces: kept ? [...(kept.whole ? [kept.whole] : []), ...kept.parts] : [], light: kept?.light ?? (!!slide.own || !this.#dark) };
  }
  /** The slides of the page as it is now; `dark`: whether its paper is. */
  take(slides: readonly Slide[], dark: boolean) {
    if (slides === this.#slides && dark === this.#dark) return;
    const known = new Map(this.shown.map((shown) => [shown.slide, shown])), same = dark === this.#dark;
    this.#slides = slides;
    this.#dark = dark;
    this.shown = slides.map((slide) => (same && known.get(slide)) || this.#show(slide));
  }
  /** Asks for the pictures that are missing for what is in sight. */
  look(view: View, width: number, height: number, ratio: number) {
    if (!this.#slides.length) return;
    if (this.#zoom && this.#zoom !== view.zoom) {
      clearTimeout(this.#rest);
      this.#rest = setTimeout(() => { this.#rest = undefined; this.#again(); }, REST);
    }
    this.#zoom = view.zoom;
    this.#turn++;
    const scale = (this.#scale = view.zoom * ratio), jobs: Job[] = [], near: Job[] = [];
    for (const slide of this.#slides) {
      const left = slide.x * view.zoom + view.x, top = slide.y * view.zoom + view.y, right = left + slide.w * view.zoom, bottom = top + slide.h * view.zoom;
      if (right < 0 || left > width || bottom < -height || top > 2 * height) continue;
      const seen = bottom > 0 && top < height, of = this.#name(slide), kept = this.#pictures.get(of), dark = this.#dark && !slide.own;
      if (kept) kept.seen = this.#turn;
      if (this.#rest && kept?.whole) continue;
      const wide = Math.max(16, Math.round(slide.w * scale)), whole = Math.min(wide, Math.floor(Math.sqrt((WHOLE * slide.w) / slide.h))), has = kept?.whole?.wide ?? 0;
      if (has !== whole && !(has > whole && (view.zoom < SMALL || !seen))) (seen ? jobs : near).push({ of, slide, dark, wide: whole });
      if (!seen || wide === whole) continue;
      const high = Math.round(slide.h * scale), from = (at: number) => Math.floor(Math.max(0, -at * ratio) / PART) * PART;
      for (let y = from(top); y < Math.min(high, (height - top) * ratio); y += PART) for (let x = from(left); x < Math.min(wide, (width - left) * ratio); x += PART)
        jobs.push({ of, slide, dark, wide, part: [x, y] });
    }
    this.#jobs = [...jobs, ...near];
    this.#next();
  }
  /** Whether it came while it still stood in the row. */
  #has({ of, wide, part }: Job) {
    const kept = this.#pictures.get(of);
    return part ? !!kept?.parts.some((other) => other.wide === wide && other.left === part[0] && other.top === part[1]) : kept?.whole?.wide === wide;
  }
  #next() {
    while (this.#busy.size < 2) {
      const job = this.#jobs.shift();
      if (!job) return;
      const url = pictureOf(job.slide, job.dark, job.wide, job.part);
      if (this.#busy.has(url) || this.#failed.has(url) || this.#has(job)) continue;
      this.#busy.add(url);
      void this.#load(url, job).catch(() => { this.#failed.add(url); this.#lost(); }).finally(() => { this.#busy.delete(url); this.#next(); });
    }
  }
  async #load(url: string, { of, slide, wide, dark, part }: Job) {
    const answer = await apiFetch(url, { cache: "no-store" });
    if (!answer.ok) throw new Error(`Slide ${answer.status}`);
    const image = await createImageBitmap(await answer.blob());
    if (!this.#slides.length) return image.close();
    const kept: Kept = this.#pictures.get(of) ?? { whole: null, parts: [], light: false, seen: this.#turn };
    this.#pictures.set(of, kept);
    if (part) {
      kept.parts = [...kept.parts.filter((other) => other.wide === wide), { image, wide, left: part[0], top: part[1] }];
    } else {
      if (!kept.whole) kept.light = !dark && lightGround(image);
      kept.whole = { image, wide, left: 0, top: 0 };
      // Two are asked for at once: the parts of this zoom may be here already.
      kept.parts = kept.parts.filter((other) => other.wide === Math.round(slide.w * this.#scale));
    }
    this.#forget();
    this.shown = this.shown.map((shown) => (this.#name(shown.slide) === of ? this.#show(shown.slide) : shown));
    this.#again();
  }
  /** Those out of sight for longest go first. */
  #forget() {
    let all = 0;
    for (const kept of this.#pictures.values()) all += pixelsOf(kept);
    if (all <= KEPT) return;
    const gone = new Set<string>();
    for (const [of, kept] of [...this.#pictures].sort((a, b) => a[1].seen - b[1].seen)) {
      if (all <= KEPT || kept.seen === this.#turn) break;
      all -= pixelsOf(kept);
      this.#pictures.delete(of);
      gone.add(of);
    }
    this.shown = this.shown.map((shown) => (gone.has(this.#name(shown.slide)) ? this.#show(shown.slide) : shown));
  }
}
/** Whether most of a picture is light. */
function lightGround(image: ImageBitmap): boolean {
  const small = document.createElement("canvas"), ctx = small.getContext("2d", { willReadFrequently: true })!;
  small.width = small.height = 16;
  ctx.drawImage(image, 0, 0, 16, 16);
  const { data } = ctx.getImageData(0, 0, 16, 16), shades = Array.from({ length: 256 }, (_, i) => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])).sort((a, b) => a - b);
  return shades[128] > 127;
}
