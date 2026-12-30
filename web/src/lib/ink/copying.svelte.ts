/**
 * The clean copy beside the page: his page moves into the left half of the screen, and the same page stands in the right one
 * as print. Signs two readers saw differently are asked about first, one after the other. His page is only looked at.
 */
import { api, apiFetch, type TaskRecord } from "../api";
import { signOf } from "../math/tex";
import { still } from "../motion";
import { awaitImport } from "../notes/importFile";
import { bounds, drawnOn, painted, type CanvasDocument, type Viewport } from "../notesCanvas";
import { copyOf, onLetterPaper, setFor, type Copy } from "./copy";
import { parsed } from "./formula";
import type { Hand, Shown } from "./hand.svelte";
import type { Unsure } from "./read";
import type { Size } from "./spot";

export type Page = { doc: () => CanvasDocument; view: () => Viewport; look: (view: Viewport) => void; size: () => Size };
/** How long his page takes to its half, and the room at its left there. */
const GLIDES = 420, EDGE = 52;

export class Copying {
  /** He wants to see it. */
  wanted = $state(false);
  readonly #page: Page;
  readonly #hand: Hand;
  #before: Viewport | null = null;
  constructor(page: Page, hand: Hand) { this.#page = page; this.#hand = hand; }

  /** The signs that are still open, from the top down. */
  readonly open = $derived.by((): { shown: Shown; doubt: Unsure }[] => (this.wanted ? [...this.#hand.shown].sort((a, b) => a.room.t - b.room.t).flatMap((shown) => shown.line.unsure.map((doubt) => ({ shown, doubt }))) : []));
  readonly copy = $derived.by((): Copy | null => (this.wanted ? copyOf(painted(this.#page.doc()), this.#hand.shown, this.#hand.whole || this.#hand.stuck) : null));
  /** It was there before a new sign came up: that one waits below its dotted line. */
  shown = $state(false);

  start() {
    if (this.wanted || !this.#hand.on) return;
    const view = this.#page.view(), all = bounds(painted(this.#page.doc()).filter((e) => !e.by)), { w, h } = this.#page.size();
    if (!all) return;
    this.wanted = true;
    this.#before = view;
    this.#hand.all();
    const zoom = Math.min(view.zoom, (w / 2 - EDGE - 24) / Math.max(1, all.w)), middle = (h / 2 - view.y) / view.zoom;
    this.#glide({ zoom, x: EDGE - all.x * zoom, y: h / 2 - middle * zoom });
  }
  end() {
    if (!this.wanted) return;
    this.wanted = this.shown = false;
    this.#asked = "";
    if (this.#before) this.#glide(this.#before);
    this.#before = null;
  }
  #asked = "";
  /** Asks the next open sign, in sight; once none is left the copy comes. */
  next() {
    const first = this.open[0];
    if (this.shown || !this.wanted) return;
    if (!first) { this.shown = true; return; }
    const name = first.doubt.strokes.join(" ");
    if (name === this.#asked) return;
    this.#asked = name;
    const { l, t, r, b } = first.shown.room, view = this.#target ?? this.#page.view(), { w, h } = this.#page.size(), top = t * view.zoom + view.y;
    if (top < 40 || b * view.zoom + view.y > h - 140 || l * view.zoom + view.x < 0 || r * view.zoom + view.x > w) this.#glide({ ...view, y: h * 0.35 - ((t + b) / 2) * view.zoom });
    this.#hand.asked = first.doubt;
  }
  #frame = 0;
  #target: Viewport | null = null;
  #glide(to: Viewport) {
    cancelAnimationFrame(this.#frame);
    if (still()) { this.#page.look(to); return; }
    const from = this.#page.view(), began = performance.now();
    this.#target = to;
    const step = () => {
      const u = Math.min(1, (performance.now() - began) / GLIDES), part = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, mix = (a: number, b: number) => a + (b - a) * part;
      this.#page.look({ x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: mix(from.zoom, to.zoom) });
      if (u < 1) this.#frame = requestAnimationFrame(step); else this.#target = null;
    };
    step();
  }
  stop() { cancelAnimationFrame(this.#frame); this.#target = this.#before = null; this.wanted = this.shown = false; }

  /** The copy on letter paper, as a PDF. */
  async pdf(title: string): Promise<Blob> {
    const { pages, size } = onLetterPaper(this.copy!);
    const sheets = await Promise.all(pages.map(async ({ lines, drawn }) => ({
      lines: lines.map(({ words, tex, l, y, w, foot }) => ({ words, math: tex === null ? null : setFor(parsed(tex).parts, signOf), x: l, y, w, foot: foot !== null })),
      drawn: drawn && { x: drawn.x, y: drawn.y, w: drawn.w, h: drawn.h, ink: await drawnOn(drawn.elements, drawn.from) },
    })));
    const { id } = await awaitImport<{ id: string }>(await api<{ task: TaskRecord }>("/notes/clean-copy", { title: title.slice(0, 200), size, sheets }), 200);
    const response = await apiFetch(`/notes/slides/export/${id}`);
    if (!response.ok) throw new Error("The clean copy was lost; try again");
    return response.blob();
  }
}
