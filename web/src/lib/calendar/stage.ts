/**
 * The calendar's page in motion: a canvas over it that draws two neighbouring views while one zooms from one to the
 * other, and the old page while a step in time fades to the new one. At rest the page is Sheet.svelte's elements; a
 * canvas draws the hundreds of parts of a month or a year in one picture, which moving as many elements does not.
 */
import { fade } from "../dither.ts";
import { still } from "../motion.ts";
import { faded, onBand } from "./palette.ts";
import { CHECK, CHECK_GAP, insetOf, LINE_INSET, OVER, ROOMY, SMALL_CHECK, type, type Box, type Label, type Sheet, type SheetView } from "./sheet.ts";
import { ease, LEVELS, mix, NEAREST, passing, settled, zoomed, type Rect } from "./zoom.ts";

/** What the page is written with: its face, and its colours as the browser resolved them. */
export type Face = { family: string; ink: string; muted: string; subtle: string; large: boolean };
export const toneOf = (box: Pick<Box, "item">) => (box.item.past ? faded(box.item.color) : box.item.color);
/** What is not there yet is drawn this faint. */
export const FAINT = 0.55;
/** How long a step in time fades, as in the drawing. */
const STEP_MS = 280, STEP_EASE = "cubic-bezier(.2, .8, .2, 1)";

class Brush {
  private pen: CanvasRenderingContext2D;
  private metrics = new Map<string, number>();
  constructor(private canvas: HTMLCanvasElement, private face: Face, private ratio: number) {
    this.pen = canvas.getContext("2d")!;
  }
  clear() {
    this.pen.setTransform(1, 0, 0, 1, 0, 0);
    this.pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.pen.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
  }
  /** One line of words whose box begins at `y` and is `high`, on the baseline an element's would stand on. */
  private text(text: string, x: number, y: number, size: number, high: number, color: string, alpha: number, weight = 400) {
    if (!text || alpha <= 0.004) return;
    const { pen } = this, font = `${weight} ${size}px ${this.face.family}`;
    pen.font = font;
    let base = this.metrics.get(font);
    if (base === undefined) {
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText("x");
      this.metrics.set(font, base = (Math.round(up) - Math.round(down)) / 2);
    }
    pen.globalAlpha = alpha;
    pen.fillStyle = color;
    pen.fillText(text, x, y + high / 2 + base);
  }
  label({ text, look, tone, day }: Label, x: number, y: number, alpha: number) {
    const size = look === "day" ? 15 : 13;
    this.text(text, x, y, size, look === "hour" ? 16 : 20, this.face[tone], alpha, look === "tiny" && tone === "ink" && day ? 700 : 400);
  }
  more(count: number, x: number, y: number, alpha: number) {
    this.text(`+${count}`, x, y, type(this.face.large).when, type(this.face.large).line, this.face.subtle, alpha);
  }
  now(x: number, y: number, w: number, alpha: number) {
    this.pen.globalAlpha = alpha;
    this.pen.fillStyle = this.face.ink;
    this.pen.fillRect(x, y, w, 1);
  }
  private box(x: number, y: number, side: number, done: boolean, color: string, tick: string) {
    const { pen } = this;
    pen.beginPath();
    pen.roundRect(x + 0.5, y + 0.5, side - 1, side - 1, 3.5);
    pen.strokeStyle = pen.fillStyle = color;
    pen.lineWidth = 1;
    if (!done) return pen.stroke();
    pen.fill();
    pen.beginPath();
    const s = side / 18;
    pen.moveTo(x + 4.6 * s, y + 9.4 * s);
    pen.lineTo(x + 7.5 * s, y + 12.3 * s);
    pen.lineTo(x + 13.4 * s, y + 6 * s);
    pen.strokeStyle = tick;
    pen.lineWidth = 1.5;
    pen.stroke();
  }
  /** A band's field, `h` px of it, without its words. */
  private field(box: Box, x: number, y: number, w: number, h: number, alpha: number) {
    const { pen, ratio } = this;
    pen.save();
    pen.globalAlpha = alpha;
    pen.setTransform(1, 0, 0, 1, Math.round(x * ratio), Math.round(y * ratio));
    pen.fillStyle = pen.createPattern(fade(box.h, box.solid, toneOf(box), ratio).canvas, "repeat-x")!;
    pen.fillRect(0, 0, Math.round(w * ratio), Math.round(Math.min(h, box.h) * ratio));
    pen.restore();
  }
  private words(box: Box, x: number, y: number, w: number, h: number, alpha: number) {
    if (alpha <= 0.004) return;
    const { pen, face } = this, { item, words, look } = box, size = type(face.large), task = item.kind === "task", band = look === "band";
    // While its place is still smaller than it will be, its words are cut there.
    const cut = w < box.w - 1 || h < box.solid - 1;
    if (cut) {
      pen.save();
      pen.beginPath();
      pen.rect(x, y, w, h);
      pen.clip();
    }
    const tone = toneOf(box), color = band ? onBand(tone) : item.past ? face.subtle : face.ink, high = band ? size.line : size.line - 1, name = band ? size.name : size.when;
    const inset = band ? insetOf(box.w) : 0, check = band ? CHECK : SMALL_CHECK;
    let left = x + (task ? inset + check + CHECK_GAP : band ? inset : LINE_INSET), top = y + (band ? OVER : 0);
    if (task) {
      pen.globalAlpha = alpha;
      this.box(x + inset, top + 2, check, item.done, band ? color : item.done ? face.subtle : face.muted, band ? tone : "#000000");
    }
    for (const [n, line] of words.name.entries()) this.text(line, left, top + n * high, name, high, color, alpha);
    if (words.beside) this.text(words.when[0], x + w - inset - (box.w > ROOMY ? 22 : 0) - this.wide(words.when[0], size.when), top, size.when, high, color, alpha);
    else for (const [n, line] of words.when.entries()) this.text(line, left, top + (words.name.length + n) * high, size.when, high, color, alpha);
    if (cut) pen.restore();
  }
  private wide(text: string, size: number) {
    this.pen.font = `400 ${size}px ${this.face.family}`;
    return this.pen.measureText(text).width;
  }
  private line(box: Box, x: number, y: number, h: number, alpha: number) {
    if (box.item.kind === "task" || alpha <= 0.004) return;
    this.pen.globalAlpha = alpha * (box.item.past ? 0.5 : 1);
    this.pen.fillStyle = box.item.color;
    this.pen.fillRect(x, y + 1, 2, h - 2);
  }
  thing(box: Box, { x, y, w, h }: Rect, alpha: number) {
    if (alpha <= 0.004) return;
    if (box.item.faint) alpha *= FAINT;
    if (box.look === "band") this.field(box, x, y, w, h, alpha);
    else this.line(box, x, y, h, alpha);
    this.words(box, x, y, w, h, alpha);
  }
  /** The same thing on both pages: it goes from its one place to the other, and one look gives way to the other. */
  between(far: Box, near: Box, share: number) {
    const at: Rect = { x: mix(far.x, near.x, share), y: mix(far.y, near.y, share), w: mix(far.w, near.w, share), h: mix(far.h, near.h, share) };
    const alpha = near.item.faint ? FAINT : 1;
    // Two bands trade nothing but the breaks of their words. A line's white words turn black as the band behind them
    // grows light enough, quickly: in between neither reads.
    const grown = far.look === "band" ? 1 : ease((share - 0.15) / 0.7), turned = ease((share - 0.4) / 0.2);
    this.line(far, at.x, at.y, at.h, far.look === "band" ? 0 : alpha * (1 - grown));
    this.field(near, at.x, at.y, at.w, at.h, alpha * grown);
    this.words(far, at.x, at.y, at.w, at.h, alpha * (1 - turned));
    this.words(near, at.x, at.y, at.w, at.h, alpha * turned);
  }
  /** A page at rest, its hours `scrolled` px down. */
  sheet(sheet: Sheet, scrolled = 0) {
    const lift = (timed?: boolean) => (timed ? scrolled : 0);
    for (const label of sheet.labels) this.label(label, label.x, label.y - lift(label.timed || !sheet.top), 1);
    for (const box of sheet.boxes) this.thing(box, { ...box, y: box.y - lift(box.timed) }, 1);
    for (const { count, x, y } of sheet.more) this.more(count, x, y - lift(!sheet.top), 1);
    if (sheet.now) this.now(sheet.now.x, sheet.now.y - scrolled, sheet.now.w, 1);
  }
}

export type Scene = {
  canvas: HTMLCanvasElement;
  /** The page at rest, hidden while the canvas draws. */
  rest: () => HTMLElement | undefined;
  /** The four short lines at the right edge that say how close one is. */
  marks: () => HTMLElement[];
  size: () => { w: number; h: number; ratio: number };
  face: () => Face;
  sheet: (view: SheetView, day: string) => Sheet;
  /** While it moves, `depth` lies between two views. */
  moving: (depth: number | null) => void;
  /** It came to rest on `view`, around `day`; resolves once that page stands. */
  arrive: (view: SheetView, day: string) => Promise<void>;
};
export class Stage {
  private depth = 0;
  private aim = 0;
  private day = "";
  private running = false;
  private frame = 0;
  private last = 0;
  private rest: ReturnType<typeof setTimeout> | undefined;
  private brush: Brush | null = null;
  private pass: { low: number; far: Sheet; near: Sheet; pairs: Map<string, Box> } | null = null;
  private fading: Animation[] = [];
  /** A turn or a pinch goes on: the depth is the hand's until it lets go. */
  private held = false;
  constructor(private scene: Scene) {}

  /** The hand moved the depth by `by`; `day` lay under it. Fingers that grip the page let go of it themselves, a wheel by resting. */
  by(from: number, day: string, by: number, gripped = false) {
    const inward = by > 0;
    if (!this.running && from === (inward ? NEAREST : 0)) return;
    this.begin(from, day);
    ({ depth: this.depth, aim: this.aim } = zoomed(this.depth, by, gripped));
    this.held = true;
    clearTimeout(this.rest);
    if (!gripped) this.rest = setTimeout(() => this.letGo(), 130);
    this.wake();
  }
  /** The hand let go: the page comes to rest on the next view. */
  letGo() {
    clearTimeout(this.rest);
    if (!this.running) return;
    this.held = false;
    this.wake();
  }
  /** One view closer or farther, or straight to one, from `from`. */
  to(from: number, day: string, level: number) {
    const aim = Math.max(0, Math.min(NEAREST, level));
    if (!this.running && aim === from) return;
    this.begin(from, day);
    this.aim = aim;
    this.letGo();
  }
  /** The level it is on its way to; null at rest. */
  get heading() { return this.running ? this.aim : null; }
  /** What stands on the days changed while it moves (a year's days arrived). */
  refresh() { this.pass = null; }
  /** The page as it stood fades to the one that takes its place. */
  step(old: Sheet, scrolled: number) {
    const rest = this.scene.rest();
    if (still() || this.running || !rest) return;
    this.end();
    this.ready();
    this.brush!.sheet(old, scrolled);
    const { canvas } = this.scene, timing = { duration: STEP_MS, easing: STEP_EASE };
    canvas.hidden = false;
    const out = canvas.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    this.fading = [out, rest.animate([{ opacity: 0 }, { opacity: 1 }], timing)];
    out.onfinish = () => this.end();
  }
  destroy() {
    this.running = false;
    this.end();
    clearTimeout(this.rest);
    cancelAnimationFrame(this.frame);
  }

  private begin(from: number, day: string) {
    if (this.running) return;
    this.end();
    this.running = true;
    this.depth = this.aim = from;
    this.day = day;
    this.pass = null;
    if (!still()) this.ready();
  }
  private end() {
    for (const animation of this.fading) animation.cancel();
    this.fading = [];
    this.scene.canvas.hidden = true;
  }
  private ready() {
    const { w, h, ratio } = this.scene.size(), { canvas } = this.scene, [wide, high] = [Math.round(w * ratio), Math.round(h * ratio)];
    if (canvas.width !== wide) canvas.width = wide;
    if (canvas.height !== high) canvas.height = high;
    this.brush = new Brush(canvas, this.scene.face(), ratio);
    this.brush.clear();
  }
  private wake() {
    if (this.frame) return;
    if (still()) {
      // No movement: the page changes once the hand rests.
      if (!this.held) { this.depth = this.aim; void this.arrived(); }
      return;
    }
    this.last = 0;
    this.frame = requestAnimationFrame((now) => this.picture(now));
  }
  private picture(now: number) {
    this.frame = 0;
    if (!this.running) return;
    if (!this.held) this.depth = settled(this.depth, this.aim, this.last ? Math.min(50, now - this.last) : 1000 / 60);
    this.last = now;
    this.draw();
    this.scene.canvas.hidden = false;
    this.scene.moving(this.depth);
    if (!this.held && this.depth === this.aim) return void this.arrived();
    // The hand rests between two events: the next one wakes it.
    if (!this.held) this.frame = requestAnimationFrame((next) => this.picture(next));
  }
  private async arrived() {
    const { depth } = this;
    await this.scene.arrive(LEVELS[depth], this.day);
    // Moved on meanwhile: what stands under the canvas is not what it draws.
    if (!this.running || this.held || this.frame || this.depth !== depth || this.aim !== depth) return;
    this.running = false;
    this.pass = null;
    this.scene.moving(null);
    this.end();
  }
  private draw() {
    const { depth, day, scene } = this, low = Math.min(NEAREST - 1, Math.floor(depth));
    if (this.pass?.low !== low) {
      const [far, near] = [scene.sheet(LEVELS[low], day), scene.sheet(LEVELS[low + 1], day)];
      const inner = new Set(near.boxes.map((box) => box.item.key));
      this.pass = { low, far, near, pairs: new Map(far.boxes.filter((box) => inner.has(box.item.key)).map((box) => [box.item.key, box])) };
    }
    const { w, h } = scene.size(), { far, near, pairs } = this.pass!, brush = this.brush!;
    const at = passing(low, depth - low, far.rect(day), w, h);
    const seen = ([x, y]: [number, number]) => x > -320 && x < w && y > -240 && y < h;
    brush.clear();
    if (at.out > 0) {
      for (const label of far.labels) {
        const place = at.far(label.x, label.y);
        if (label.look === "hour") place[0] = label.x;
        if (seen(place)) brush.label(label, ...place, at.out);
      }
      for (const box of far.boxes) if (!pairs.has(box.item.key)) {
        const place = at.far(box.x, box.y);
        if (seen(place)) brush.thing(box, { x: place[0], y: place[1], w: box.w, h: box.h }, at.out);
      }
      for (const { count, x, y } of far.more) brush.more(count, ...at.far(x, y), at.out);
      if (far.now) brush.now(...at.far(far.now.x, far.now.y), far.now.w * at.farWide, at.out);
    }
    if (at.into > 0) {
      for (const label of near.labels) {
        const place = at.near(label.x, label.y);
        if (label.look === "hour") place[0] = label.x;
        if (seen(place)) brush.label(label, ...place, at.into);
      }
      for (const box of near.boxes) if (!pairs.has(box.item.key)) {
        const [x, y] = at.near(box.x, box.y);
        brush.thing(box, { x, y, w: box.w, h: box.h }, at.into);
      }
      for (const { count, x, y } of near.more) brush.more(count, ...at.near(x, y), at.into);
    }
    for (const box of near.boxes) {
      const from = pairs.get(box.item.key);
      if (from) brush.between(from, box, at.share);
    }
    if (near.now && at.into > 0) brush.now(...at.near(near.now.x, near.now.y), near.now.w * at.nearWide, at.into);
    scene.marks().forEach((mark, n) => { mark.style.opacity = String(0.28 + 0.72 * Math.max(0, 1 - Math.abs(depth - n))); });
  }
}
