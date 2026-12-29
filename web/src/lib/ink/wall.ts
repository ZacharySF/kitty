/**
 * The page as the board of a lecture hall: the window he writes in tells another one of rika!, large on his other screen
 * (WallWindow.svelte), what it shows. Only what changed goes over, at most once a picture and after that picture is drawn,
 * so the pen waits for nothing; the wall draws the ink itself, sharp at its own size.
 */
import type { CanvasDocument, CanvasElement } from "../notesCanvas";
import { STRIDE, type Samples } from "./samples.ts";
import type { Stroke, View } from "./wet.ts";
import type { Writing } from "./writing.ts";

export const CHANNEL = "kitty.wall";

/** What takes the place of `gone` elements from `at` on. */
export type Splice<T> = { at: number; gone: number; come: T[] };
/** What of a row of things is another now, and null where nothing is. They are never changed in place. */
export function spliceOf<T>(before: readonly T[], now: readonly T[]): Splice<T> | null {
  if (before === now) return null;
  let at = 0, end = 0;
  while (at < before.length && at < now.length && before[at] === now[at]) at++;
  while (end < before.length - at && end < now.length - at && before[before.length - 1 - end] === now[now.length - 1 - end]) end++;
  const gone = before.length - end - at;
  return gone || now.length - end > at ? { at, gone, come: now.slice(at, now.length - end) } : null;
}
export const spliced = <T>(before: readonly T[], { at, gone, come }: Splice<T>): T[] => [...before.slice(0, at), ...come, ...before.slice(at + gone)];

/** How the page lies in the window he writes in, and its colours. */
export type Look = { page: number; view: View; width: number; height: number; ink: string; paper: string };
/** The stroke under the pen: its samples from the `from`th on. `blend`: how it lies on what is there. */
export type Line = { stroke: Stroke; fine: number; start: [number, number]; blend: string; from: number; samples: Samples };
/** `line`: null once it is dry, or called off. `y`: how high the pen is, in his window. */
export type Told = { look?: Look; page?: Omit<CanvasDocument, "elements">; elements?: Splice<CanvasElement>; line?: Line | null; y?: number };

const same = (a: Look, b: Look) => a.page === b.page && a.width === b.width && a.height === b.height && a.ink === b.ink && a.paper === b.paper && a.view.x === b.view.x && a.view.y === b.view.y && a.view.zoom === b.view.zoom;

/** The side of the window he writes in. A wall that opens asks for everything, and gets it with the next picture (`again`). */
export class Telling {
  #channel = new BroadcastChannel(CHANNEL);
  #look: Look | null = null;
  #page: CanvasDocument | null = null;
  #elements: readonly CanvasElement[] = [];
  #line: Writing | null = null;
  #sent = 0;
  constructor(again: () => void) {
    this.#channel.onmessage = () => { this.#look = this.#page = this.#line = null; this.#elements = []; again(); };
  }
  close() { this.#channel.close(); }

  /** What is on the page now; `line`: the stroke under the pen. */
  tell(look: Look, page: CanvasDocument, elements: readonly CanvasElement[], line: Writing | null, blend: string) {
    const told: Told = {}, first = !this.#look, other = this.#look?.page !== look.page;
    if (!this.#look || !same(this.#look, look)) told.look = this.#look = look;
    if (page !== this.#page) { const { elements: _, ...rest } = page; told.page = rest; this.#page = page; }
    const changed = spliceOf(this.#elements, elements);
    if (changed) told.elements = changed;
    this.#elements = elements;
    if (line) {
      const { samples } = line, from = line !== this.#line || line.cleaned || samples.length < this.#sent ? 0 : this.#sent;
      if (from < samples.length) told.line = { stroke: line.stroke, fine: line.fine, start: line.start, blend, from: from / STRIDE, samples: samples.slice(from) };
      this.#sent = samples.length;
    } else if (this.#line || first || other) told.line = null;
    this.#line = line;
    for (const _ in told) { this.#channel.postMessage(told); return; }
  }
  /** The wall follows the pen also while it only hovers. */
  pen(y: number) { if (this.#look) this.#channel.postMessage({ y } satisfies Told); }
}

/** How far down the page the wall begins, to have the pen in its middle: it shows `seen` of `height`. */
export const lookFor = (y: number, seen: number, height: number) => Math.max(0, Math.min(Math.max(0, height - seen), y - seen / 2));
/** How much of its way there it goes in `ms`: the last of it slowly, and alike on any screen. */
export const partOf = (ms: number) => 1 - 0.94 ** (Math.min(100, ms) / (1000 / 60));
