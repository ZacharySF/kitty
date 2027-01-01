import { PATTERNS } from "../dither.ts";
import { cellsOf, OUT, type Place, type Way } from "./river.ts";

/** One application as it is on the page this moment: how much of its course is laid, and where its dot is. */
export type Drawn = { place: Place; way: Way; /** The piece of its way it is on. */ n: number; x: number; y: number };
type Rgb = readonly [r: number, g: number, b: number];
/** What the river is drawn in, for a dot and for the course that leads to it: the field and who leaves it (0), the stops (1 to 3), out (4). */
export type Inks = { dots: Rgb[]; bright: Rgb[]; courses: Rgb[]; /** Waiting in the field. */ quiet: Rgb; /** Never answered. */ dim: (leg: number) => Rgb; lit: Rgb };

/** A dot of the page: its corner in cells, when it breathes (-1: it does not), its share of a whole one, and how many of its cells are out. */
type Dot = { x: number; y: number; ink: string; phase: number; full: number; count: number };

/** How much of a course's cells are drawn; further out fewer. */
const DENSE = 0.15, LIT = 0.9, THIN = 0.8;
/** Cells a pointed dot is larger. */
const MORE = 2;
/** One breath, in ms. */
const BREATH = 5000;
const word = ([r, g, b]: Rgb) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;
export const mix = (a: Rgb, b: Rgb, share: number): Rgb => [0, 1, 2].map((n) => Math.round(a[n] + (b[n] - a[n]) * share)) as unknown as Rgb;

/** Draws the river into two canvases of whole cells: the courses once, and over them the dots, of which a breath touches a few cells. */
export class RiverPen {
  #courses: CanvasRenderingContext2D;
  #dots: CanvasRenderingContext2D;
  #picture!: ImageData;
  #cells!: Uint32Array;
  #cell = 1;
  #out: Dot[] = [];
  #round: [number, number][] = [];
  inks!: Inks;

  constructor(courses: HTMLCanvasElement, dots: HTMLCanvasElement) {
    this.#courses = courses.getContext("2d")!;
    this.#dots = dots.getContext("2d")!;
  }
  /** The page's size and a cell's, in px. */
  fit(width: number, height: number, cell: number) {
    const [wide, high] = [Math.ceil(width / cell), Math.ceil(height / cell)];
    if (this.#picture?.width === wide && this.#picture.height === high && this.#cell === cell) return;
    this.#cell = cell;
    for (const { canvas } of [this.#courses, this.#dots]) {
      Object.assign(canvas, { width: wide, height: high });
      Object.assign(canvas.style, { width: `${wide * cell}px`, height: `${high * cell}px` });
    }
    this.#picture = this.#courses.createImageData(wide, high);
    this.#cells = new Uint32Array(this.#picture.data.buffer);
  }

  /** `all`, the innermost first: the nearer to the offer, the later it is laid, so nothing covers it. */
  courses(all: readonly Drawn[], lit: ReadonlySet<number>) {
    const { width, height } = this.#picture, out = this.#cells, cell = this.#cell, { at } = PATTERNS.ordered, inks = this.inks.courses.map(word);
    out.fill(0);
    for (const { place, way, n, x, y } of [...all].reverse()) {
      const strong = lit.has(place.id) ? LIT : DENSE;
      for (let k = 1; k <= n; k++) {
        const leg = way.leg[k], [fromX, fromY, toX, toY] = [way.x[k - 1], way.y[k - 1], k === n ? x : way.x[k], k === n ? y : way.y[k]];
        const steep = Math.abs(toY - fromY) > Math.abs(toX - fromX), steps = Math.ceil(Math.hypot(toX - fromX, toY - fromY) / cell);
        const share = strong * (leg === OUT ? THIN : 1), ink = inks[leg], wing = way.wing[k];
        for (let step = 0; step < steps; step++) {
          const c = Math.round((fromX + ((toX - fromX) * step) / steps) / cell), r = Math.round((fromY + ((toY - fromY) * step) / steps) / cell);
          for (let w = -wing; w <= wing; w++) {
            const [px, py] = steep ? [c + w, r] : [c, r + w];
            if (px >= 0 && py >= 0 && px < width && py < height && at(px, py) < share) out[py * width + px] = ink;
          }
        }
      }
    }
    this.#courses.putImageData(this.#picture, 0, 0);
  }

  /** `dot` cells across. `opening`: who waits is not told from who goes yet; `bright` ones stand out; `now` null: nothing breathes. */
  dots(all: readonly Drawn[], dot: number, { opening, bright, lit, now }: { opening: boolean; bright: ReadonlySet<number>; lit: ReadonlySet<number>; now: number | null }) {
    const pen = this.#dots, { inks } = this;
    pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height);
    this.#round = cellsOf(dot);
    this.#out = [];
    for (const { place, way, n, x, y } of all) {
      if (lit.has(place.id)) continue;
      const leg = way.leg[n], waits = !opening && way.s.length === 1, shines = !opening && bright.has(place.id);
      const ink = shines ? inks.bright[leg] : opening ? inks.dots[leg] : place.dim ? inks.dim(leg) : waits ? inks.quiet : inks.dots[leg];
      const one = { ...this.#corner(x, y, dot), ink: css(ink), phase: shines ? -1 : (place.id * 0.618) % 1, full: leg === OUT ? 0.8 : 1, count: 0 };
      this.#show(one, this.#open(one, now));
      this.#out.push(one);
    }
    for (const held of all) {
      if (!lit.has(held.place.id)) continue;
      const { x, y } = this.#corner(held.x, held.y, dot + MORE);
      pen.fillStyle = css(inks.lit);
      for (const [cx, cy] of cellsOf(dot + MORE)) pen.fillRect(x + cx, y + cy, 1, 1);
      // Its neighbours do not breathe into it.
      this.#out = this.#out.filter((one) => Math.abs(one.x - x) > dot + MORE || Math.abs(one.y - y) > dot + MORE);
    }
  }
  breathe(now: number) {
    for (const one of this.#out) this.#show(one, this.#open(one, now));
  }

  #corner(x: number, y: number, across: number) {
    return { x: Math.round(x / this.#cell - (across - 1) / 2), y: Math.round(y / this.#cell - (across - 1) / 2) };
  }
  #open({ phase, full }: { phase: number; full: number }, now: number | null) {
    return Math.ceil(this.#round.length * full * (now === null || phase < 0 ? 1 : 0.8 + 0.2 * Math.sin((now / BREATH + phase) * Math.PI * 2)));
  }
  #show(one: Dot, count: number) {
    if (count === one.count) return;
    const pen = this.#dots, more = count > one.count;
    pen.fillStyle = one.ink;
    for (const [x, y] of this.#round.slice(Math.min(count, one.count), Math.max(count, one.count)))
      if (more) pen.fillRect(one.x + x, one.y + y, 1, 1);
      else pen.clearRect(one.x + x, one.y + y, 1, 1);
    one.count = count;
  }
}
