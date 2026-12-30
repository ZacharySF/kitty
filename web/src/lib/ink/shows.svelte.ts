/**
 * What shows the ink of a page in another way for a while: neater, as it was written, or with what was said meanwhile. The
 * page itself stays as it is underneath, and any stroke of the pen ends it.
 */
import { beganAt, drawInk, editable, isStroke, markBox, painted, type CanvasDocument, type CanvasElement } from "../notesCanvas";
import { heightOf, lineOnPage, markOf } from "./marks";
import { neaten, neatened, partly, type Matrix } from "./neater";
import { doneAt, planOf, reached, type Plan } from "./replay";
import { hold } from "./held";
import { INKS } from "./inks";
import { ROW } from "./nibs";
import { fillShape, fillsOf } from "./paint";
import type { Bend, Print } from "./print";
import { STRIDE } from "./samples";
import { soundOf, type Sound } from "./sound";
import { Wet, type View } from "./wet";
import { still } from "../motion";

export interface Show {
  /** How strongly an element is drawn on the page, 0…1. */
  shade(e: CanvasElement): number;
  /** The page it shows, where that is not the one there is. */
  readonly doc?: CanvasDocument;
  /** Before each picture; true while it goes on by itself. */
  step?(): boolean;
  /** It is over: what was under way is brought to its end. */
  end?(): void;
  /** Draws over the page, on the wet canvas. */
  paint?(view: View, ratio: number): void;
}
/** What a show asks of the page it is on. */
export type Host = {
  over: () => HTMLCanvasElement;
  /** The colour of a stroke as it is drawn, and of the paper. */
  colour: (e: CanvasElement) => string;
  paper: () => string;
  /** Draws these again, or everything; without either only what lies over the page. */
  again: (what?: readonly CanvasElement[] | "all") => void;
  /** Brings an element into sight. */
  follow: (e: CanvasElement) => void;
};
const inOut = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
function clear(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  return ctx;
}

/** Between as it was written and neater, as far as the handle is pulled. */
export class Neatening implements Show {
  static readonly #TAKES = 1100;
  much = $state(0);
  /** While it moves its strokes are drawn over the page, moved and not worked out anew. */
  #moving = false;
  #began = 0;
  readonly before: CanvasDocument;
  readonly #ways: Map<string, Matrix>;
  readonly #tall: number;
  readonly #strokes: CanvasElement[];
  readonly #host: Host;
  /** The page with its strokes where they are now. */
  readonly #land: (doc: CanvasDocument) => void;
  constructor(doc: CanvasDocument, ids: readonly string[] | null, host: Host, land: (doc: CanvasDocument) => void) {
    const only = ids && new Set(ids), own = doc.elements.filter((e) => isStroke(e) && !e.by && editable(e, doc) && (!only || only.has(e.id)));
    this.before = doc;
    this.#host = host;
    this.#land = land;
    this.#ways = neaten(own);
    this.#tall = heightOf(own.filter((e) => e.kind === "pen").map((e) => markOf(lineOnPage(e))));
    this.#strokes = painted(doc).filter((e) => this.#ways.has(e.id));
  }
  get empty() { return !this.#strokes.length; }
  get doc() { return this.#moving ? this.before : undefined; }
  /** What was written stays to be seen, faintly, while the rest moves. */
  shade = (e: CanvasElement) => (this.#moving && this.#ways.has(e.id) ? 0.13 : 1);
  /** All the way by itself, once. */
  enter() {
    if (still()) { this.much = 1; this.#settle(); return; }
    this.#began = performance.now();
    this.#move(true);
  }
  pull(much: number) { this.#began = 0; this.much = much; this.#move(true); }
  hold(held: boolean) { this.#began = 0; if (held) this.#move(true); else this.#settle(); }
  end() { if (this.#began) { this.#began = 0; this.much = 1; } if (this.#moving) this.#settle(); }
  #move(moving: boolean) {
    const was = this.#moving;
    this.#moving = moving;
    this.#host.again(was === moving ? undefined : "all");
  }
  #settle() {
    const { much } = this, made = new Map(this.#strokes.map((e) => [e.id, neatened(e, this.#ways.get(e.id)!, this.#tall, much)]));
    this.#land(much ? { ...this.before, elements: this.before.elements.map((e) => made.get(e.id) ?? e) } : this.before);
    this.#move(false);
  }
  step() {
    if (!this.#began) return false;
    const u = Math.min(1, (performance.now() - this.#began) / Neatening.#TAKES);
    this.much = inOut(u);
    if (u < 1) return true;
    this.#began = 0;
    this.#settle();
    return false;
  }
  paint({ x, y, zoom }: View, ratio: number) {
    const canvas = this.#host.over(), ctx = clear(canvas), scale = zoom * ratio, paper = this.#host.paper(), [w, h] = [canvas.width / scale, canvas.height / scale];
    const [left, top] = [-x / zoom, -y / zoom], room = 60 / zoom;
    for (const e of this.#strokes) {
      const box = markBox(e);
      if (box.x > left + w + room || box.y > top + h + room || box.x + box.w < left - room || box.y + box.h < top - room) continue;
      ctx.setTransform(scale, 0, 0, scale, ratio * x, ratio * y);
      if (this.#moving) ctx.transform(...partly(this.#ways.get(e.id)!, this.much));
      else ctx.globalAlpha = this.much ? 0.13 : 0;
      drawInk(ctx, e, paper, zoom);
    }
    ctx.globalAlpha = 1;
  }
}

/** The page writes itself again. */
export class Replaying implements Show {
  readonly plan: Plan;
  now = $state(0);
  playing = $state(true);
  /** How much faster or slower he made it. */
  #pace = 1;
  #done = 0;
  #places = new Map<string, number>();
  #before = performance.now();
  #wet: { of: CanvasElement; view: View; ink: Wet } | null = null;
  readonly #host: Host;
  readonly #whole: () => void;
  /** `whole`: it is over. */
  constructor(elements: readonly CanvasElement[], host: Host, whole: () => void) {
    this.plan = planOf(elements);
    this.plan.steps.forEach(({ e }, i) => this.#places.set(e.id, i));
    this.#host = host;
    this.#whole = whole;
  }
  shade = (e: CanvasElement) => { const place = this.#places.get(e.id); return place === undefined || place < this.#done ? 1 : 0; };
  faster(by: number) { this.#pace = Math.max(0.2, Math.min(40, this.#pace * by)); }
  toggle() { this.playing = !this.playing; this.#before = performance.now(); this.#host.again(); }
  /** To a moment, as far as the line was pulled. */
  seek(part: number) { this.to(part * this.plan.total * 0.9999); this.#host.again(); }
  hold(held: boolean) { this.playing = !held; this.#before = performance.now(); this.#host.again(); }
  /** To `now` of its plan. */
  to(now: number) {
    const { steps } = this.plan, done = doneAt(this.plan, now), was = this.#done;
    this.now = now;
    this.#done = done;
    if (done === was) return;
    const changed = steps.slice(Math.min(was, done), Math.max(was, done)).map(({ e }) => e);
    // A long pull is one picture of all of it, not hundreds of small ones.
    this.#host.again(changed.length > 24 ? "all" : changed);
    if (steps[done]) this.#host.follow(steps[done].e);
  }
  step() {
    if (!this.playing) return false;
    const at = performance.now(), passed = Math.min(100, at - this.#before);
    this.#before = at;
    this.to(Math.min(this.plan.total, this.now + passed * this.plan.speed * this.#pace));
    if (this.now < this.plan.total) return true;
    this.#whole();
    return false;
  }
  paint(view: View, ratio: number) {
    const step = this.plan.steps[this.#done], canvas = this.#host.over(), after = step ? this.now - step.from : 0;
    if (!step || after <= 0 || step.e.kind === "box") { if (this.#wet) { this.#wet = null; clear(canvas); } return; }
    const { e } = step;
    if (!e.ink) {
      const ctx = clear(canvas), points = e.points ?? [];
      ctx.setTransform(ratio * view.zoom, 0, 0, ratio * view.zoom, ratio * view.x, ratio * view.y);
      drawInk(ctx, { ...e, points: points.slice(0, Math.max(1, Math.ceil((points.length * after) / (step.to - step.from)))) }, this.#host.paper(), view.zoom);
      this.#wet = null;
      return;
    }
    const { samples, scale } = hold(e.ink), count = reached(samples, after), nib = e.nib ?? (e.kind === "highlighter" ? "marker" : "fountain");
    if (this.#wet?.of !== e || this.#wet.view.x !== view.x || this.#wet.view.y !== view.y || this.#wet.view.zoom !== view.zoom || this.#wet.ink.recording.count > count) {
      clear(canvas);
      this.#wet = { of: e, view, ink: new Wet(canvas, { nib, width: e.width, color: this.#host.colour(e) }, 100 / scale) };
    }
    const { recording } = this.#wet.ink;
    for (let i = recording.count; i < count; i++) { const at = i * STRIDE; recording.push(samples[at], samples[at + 1], samples[at + 2], samples[at + 3], samples[at + 4], samples[at + 5]); }
    this.#wet.ink.paint({ x: view.x + e.x * view.zoom, y: view.y + e.y * view.zoom, zoom: view.zoom }, ratio, [e.x, e.y], null);
  }
}

/** What was said while the page was written: what was written later waits dimmer, and lights up when its moment comes. */
export class Listening implements Show {
  static readonly #WAITS = 0.3;
  readonly sound: Sound;
  /** Where it is, in ms. */
  now = $state(0);
  playing = $state(false);
  #lit: { e: CanvasElement; at: number }[];
  #places: Map<string, number>;
  #done = 0;
  readonly #audio: HTMLAudioElement;
  readonly #host: Host;
  readonly #ended: () => void;
  constructor(sound: Sound, audio: HTMLAudioElement, from: number, elements: readonly CanvasElement[], sounds: readonly Sound[], host: Host, ended: () => void) {
    this.sound = sound;
    this.#audio = audio;
    this.#host = host;
    this.#ended = ended;
    this.#lit = elements.filter((e) => isStroke(e) && soundOf(e, sounds) === sound).map((e) => ({ e, at: beganAt(e)! - sound.started })).sort((a, b) => a.at - b.at);
    this.#places = new Map(this.#lit.map(({ e }, i) => [e.id, i]));
    this.#to(from);
    this.seek(from / sound.long);
    this.#play();
  }
  shade = (e: CanvasElement) => { const place = this.#places.get(e.id); return place === undefined || place < this.#done ? 1 : Listening.#WAITS; };
  #play() { this.playing = true; void this.#audio.play().catch(() => { this.playing = false; }); this.#host.again(); }
  toggle() { if (this.playing) { this.playing = false; this.#audio.pause(); } else this.#play(); }
  seek(part: number) {
    const to = Math.min(this.sound.long - 50, Math.max(0, part * this.sound.long));
    this.#audio.currentTime = to / 1000;
    this.#to(to);
    this.#host.again();
  }
  /** While the line is held nothing is heard. */
  hold(held: boolean) { if (held) this.#audio.pause(); else if (this.playing) this.#play(); }
  #to(now: number) {
    this.now = now;
    let done = this.#done;
    while (done < this.#lit.length && this.#lit[done].at <= now) done++;
    while (done > 0 && this.#lit[done - 1].at > now) done--;
    if (done === this.#done) return;
    const changed = this.#lit.slice(Math.min(done, this.#done), Math.max(done, this.#done)).map(({ e }) => e);
    this.#done = done;
    this.#host.again(changed.length > 24 ? "all" : changed);
  }
  step() {
    if (!this.playing) return false;
    if (this.#audio.ended || this.#audio.currentTime * 1000 >= this.sound.long) { this.playing = false; this.#ended(); return false; }
    if (!this.#audio.seeking) this.#to(this.#audio.currentTime * 1000);
    return true;
  }
  end() { this.playing = false; this.#audio.pause(); }
}

/** The strokes of a formula bend into its print, stay for half a second, and bend back. */
export class Winking implements Show {
  static readonly #BENDS = 420;
  static readonly #STAYS = 500;
  readonly #began = performance.now();
  readonly #own: Set<string>;
  readonly #bends: { of: Bend; now: number[] }[];
  readonly #print: Print;
  readonly #colour: string;
  readonly #host: Host;
  readonly #ended: () => void;
  constructor(bends: readonly Bend[], print: Print, colour: string, host: Host, ended: () => void) {
    this.#bends = bends.map((of) => ({ of, now: of.dabs.slice() }));
    this.#own = new Set(bends.map(({ e }) => e.id));
    this.#print = print;
    this.#colour = colour;
    this.#host = host;
    this.#ended = ended;
  }
  shade = (e: CanvasElement) => (this.#own.has(e.id) ? 0 : 1);
  /** How far it is bent: 0 his hand, 1 print. */
  #much = 0;
  step() {
    const at = performance.now() - this.#began, bends = Winking.#BENDS, back = at - bends - Winking.#STAYS;
    this.#much = back > 0 ? 1 - inOut(Math.min(1, back / bends)) : inOut(Math.min(1, at / bends));
    if (back < bends) return true;
    this.#ended();
    return false;
  }
  paint({ x, y, zoom }: View, ratio: number) {
    const canvas = this.#host.over(), pen = clear(canvas), much = this.#much, scale = zoom * ratio;
    // The print takes over while the strokes come to lie on it.
    const ink = much < 0.72 ? 1 : Math.max(0, 1 - (much - 0.72) / 0.22), print = Math.max(0, (much - 0.6) / 0.4);
    pen.setTransform(scale, 0, 0, scale, ratio * x, ratio * y);
    if (ink) for (const { of: { e, dabs, to }, now } of this.#bends) {
      for (let i = 0, k = 0; i < dabs.length; i += ROW, k += 2) { now[i] = dabs[i] + (to[k] - dabs[i]) * much; now[i + 1] = dabs[i + 1] + (to[k + 1] - dabs[i + 1]) * much; }
      const nib = e.nib ?? "fountain";
      pen.globalAlpha = ink;
      fillShape(pen, { fills: fillsOf(now, INKS[nib].flat && { start: true, end: true }), middle: null }, this.#host.colour(e), nib, zoom, { x: 0, y: 0 });
    }
    if (print) {
      pen.globalAlpha = print;
      pen.fillStyle = this.#colour;
      for (const glyph of this.#print.glyphs) glyph.paint(pen);
    }
    pen.globalAlpha = 1;
  }
}

/** A stroke that has another colour now takes it on: what it was lies over it and goes. */
export class Turning implements Show {
  static readonly #LONG = 300;
  readonly #began = performance.now();
  readonly #was: CanvasElement;
  readonly #host: Host;
  readonly #ended: () => void;
  constructor(was: CanvasElement, host: Host, ended: () => void) { this.#was = was; this.#host = host; this.#ended = ended; }
  shade = () => 1;
  #left = 1;
  step() {
    this.#left = 1 - Math.min(1, (performance.now() - this.#began) / Turning.#LONG);
    if (!this.#left) this.#ended();
    return this.#left > 0;
  }
  paint({ x, y, zoom }: View, ratio: number) {
    const pen = clear(this.#host.over()), scale = zoom * ratio;
    pen.setTransform(scale, 0, 0, scale, ratio * x, ratio * y);
    pen.globalAlpha = this.#left;
    drawInk(pen, this.#was, this.#host.paper(), zoom);
    pen.globalAlpha = 1;
  }
}
