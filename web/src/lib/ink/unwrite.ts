/** Back in time: the page unwrites itself, the stroke written last first, as far as the hand goes to the left. */
import { ROUND, drawInk, pointsOf, type CanvasElement } from "../notesCanvas";
import { dabsOf } from "./held";
import { INKS } from "./inks";
import { rows } from "./nibs";
import { fillShape, fillsOf } from "./paint";
import { planOf } from "./replay";
import type { Host, Show } from "./shows.svelte";
import type { View } from "./wet";

/** So far the hand goes for one stroke, in px; and how much is seen of those that are gone while he holds. */
const STROKE = 14, GONE = 0.12;

export class Unwriting implements Show {
  readonly #order: CanvasElement[];
  readonly #places: Map<string, number>;
  readonly #host: Host;
  /** How many strokes are gone; of the next one the part behind the point. */
  #gone = 0;
  constructor(elements: readonly CanvasElement[], host: Host) {
    this.#order = planOf(elements).steps.map(({ e }) => e).reverse();
    this.#places = new Map(this.#order.map((e, i) => [e.id, i]));
    this.#host = host;
  }
  get empty() { return !this.#order.length; }
  /** Those he lets go of now. */
  get taken() { return new Set(this.#order.slice(0, Math.round(this.#gone)).map((e) => e.id)); }
  /** `px` to the left of where he began. */
  pull(px: number) {
    const was = this.#gone, now = (this.#gone = Math.max(0, Math.min(this.#order.length, px / STROKE)));
    if (now === was) return;
    // One stands half unwritten on the canvas over the page: only when it is another one the page is drawn again.
    const low = Math.floor(Math.min(was, now)), high = Math.ceil(Math.max(was, now)), changed = this.#order.slice(low, high);
    if (Math.floor(was) === Math.floor(now) && was % 1 && now % 1) this.#host.again();
    else this.#host.again(changed.length > 24 ? "all" : changed);
  }
  shade = (e: CanvasElement) => {
    const place = this.#places.get(e.id), whole = Math.floor(this.#gone);
    return place === undefined || place > whole ? 1 : place < whole ? GONE : this.#gone % 1 ? 0 : 1;
  };
  paint({ x, y, zoom }: View, ratio: number) {
    const canvas = this.#host.over(), pen = canvas.getContext("2d")!, e = this.#order[Math.floor(this.#gone)], left = 1 - (this.#gone % 1);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    if (!e || left === 1) return;
    pen.setTransform(ratio * zoom, 0, 0, ratio * zoom, ratio * x, ratio * y);
    if (e.kind === "box") {
      pen.globalAlpha = Math.max(GONE, left);
      pen.strokeStyle = this.#host.colour(e);
      pen.lineWidth = e.width;
      pen.beginPath();
      pen.roundRect(e.x, e.y, e.w, e.h, ROUND);
      pen.stroke();
    } else if (!e.ink) {
      const points = pointsOf(e), cut = Math.round((points.length - 1) * left);
      for (const [alpha, part] of [[GONE, points.slice(cut)], [1, points.slice(0, cut + 1)]] as const) {
        pen.globalAlpha = alpha;
        drawInk(pen, { ...e, points: part }, this.#host.paper(), zoom);
      }
    } else {
      const nib = e.nib ?? (e.kind === "highlighter" ? "marker" : "fountain"), dabs = dabsOf(e.ink, nib, e.width), last = rows(dabs) - 1, cut = Math.round(last * left), { flat } = INKS[nib];
      pen.translate(e.x, e.y);
      for (const [alpha, from, to] of [[GONE, cut, last], [1, 0, cut]]) {
        pen.globalAlpha = alpha;
        fillShape(pen, { fills: fillsOf(dabs, flat && { start: !from, end: to === last }, from, to), middle: null }, this.#host.colour(e), nib, zoom, e);
      }
    }
    pen.globalAlpha = 1;
  }
}
