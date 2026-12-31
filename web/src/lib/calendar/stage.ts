/**
 * The calendar's page in motion: a canvas over it that draws two neighbouring views while one zooms from one to the
 * other, and the old page while a step in time fades to the new one. At rest the page is Sheet.svelte's elements; a
 * canvas draws the hundreds of parts of a month or a year in one picture, which moving as many elements does not.
 */
import { fade } from "../dither.ts";
import { still } from "../motion.ts";
import { addDays, daysApart, weekStart } from "./dates.ts";
import { faded, onBand } from "./palette.ts";
import { CHECK, CHECK_GAP, insetOf, OVER, ROOMY, seenThrough, type, type Box, type Label, type Sheet, type SheetView } from "./sheet.ts";
import { ASIDE } from "./words.ts";
import { ease, LEVELS, mix, NEAREST, passing, travelled, zoomed, type Rect } from "./zoom.ts";

/** What the page is written with: its face, and its colours as the browser resolved them. */
export type Face = { family: string; ink: string; muted: string; subtle: string; large: boolean };
export const toneOf = (box: Pick<Box, "item">) => (box.item.past ? faded(box.item.color) : box.item.color);
/** The ink of words that stand on the page itself; the days after a thing's first say its name quieter. */
export const wordTone = ({ item }: Pick<Box, "item">) => (item.past || item.nth ? "subtle" : "muted") as "subtle" | "muted";
/** What is not there yet is drawn this faint. */
export const FAINT = 0.55;
const rowOf = (start: string, day: string) => Math.floor(daysApart(start, day) / 7);
/** How long a step in time fades, as in the drawing. */
const STEP_MS = 280, STEP_EASE = "cubic-bezier(.2, .8, .2, 1)";

const mixed = (a: Rect, b: Rect, share: number): Rect => ({ x: mix(a.x, b.x, share), y: mix(a.y, b.y, share), w: mix(a.w, b.w, share), h: mix(a.h, b.h, share) });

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
  label({ name, text, look, tone, day }: Label, x: number, y: number, alpha: number, size = look === "day" ? 15 : 13) {
    const bold = tone === "ink" && day && (name || look !== "day");
    if (name) {
      this.text(name, x, y, size, 20, this.face.subtle, alpha);
      x += this.wide(name, size);
    }
    this.text(text, x, y, size, look === "hour" ? 16 : look === "date" ? size + 4 : 20, this.face[tone], alpha, bold ? 700 : 400);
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
  /** A band without its words: dots over the page, solid for its first `solid` px. */
  private field(tone: string, { x, y, w, h }: Rect, solid: number, alpha: number) {
    if (alpha <= 0.004 || w <= 0 || h <= 0) return;
    const { pen, ratio } = this, tile = fade(h, solid, tone, ratio).canvas;
    pen.save();
    pen.globalAlpha = alpha;
    pen.setTransform(1, 0, 0, 1, Math.round(x * ratio), Math.round(y * ratio));
    pen.fillStyle = pen.createPattern(tile, "repeat-x")!;
    pen.fillRect(0, 0, Math.round(w * ratio), tile.height);
    pen.restore();
  }
  private words(box: Box, { x, y, w, h }: Rect, alpha: number, small = false) {
    if (alpha <= 0.004 || box.look === "dots") return;
    const { pen, face } = this, { item, words, look } = box, size = type(face.large), task = item.kind === "task";
    if (look === "word") {
      const name = small ? size.when : size.name, high = small ? size.line - 1 : size.line;
      for (const [n, line] of words.name.entries()) this.text(line, x, y + (small ? 0 : OVER) + n * high, name, high, face[wordTone(box)], alpha);
      return;
    }
    // While its place is still smaller than it will be, its words are cut there.
    const cut = w < box.w - 1 || h < box.solid - 1;
    if (cut) {
      pen.save();
      pen.beginPath();
      pen.rect(x, y, w, h);
      pen.clip();
    }
    const tone = toneOf(box), color = onBand(tone), high = size.line, inset = insetOf(box.w);
    const left = x + inset + (task ? CHECK + CHECK_GAP : 0), top = y + OVER;
    if (task) {
      pen.globalAlpha = alpha;
      this.box(x + inset, top + 2, CHECK, item.done, color, tone);
    }
    for (const [n, line] of words.name.entries()) this.text(line, left, top + n * high, size.name, high, color, alpha);
    if (words.beside) this.text(words.when[0], x + w - inset - (box.w > ROOMY ? ASIDE : 0) - this.wide(words.when[0], size.when), top, size.when, high, color, alpha);
    else for (const [n, line] of words.when.entries()) this.text(line, left, top + (words.name.length + n) * high, size.when, high, color, alpha);
    if (cut) pen.restore();
  }
  wide(text: string, size: number) {
    this.pen.font = `400 ${size}px ${this.face.family}`;
    return this.pen.measureText(text).width;
  }
  /** `small`: as a month writes. */
  thing(box: Box, at: Rect, alpha: number, small = false) {
    if (box.item.faint) alpha *= FAINT;
    if (box.look !== "word") this.field(toneOf(box), at, box.solid, alpha);
    this.words(box, at, alpha, small);
  }
  /** The same thing on a week and a day goes from its one place to the other, and its words break anew on the way. */
  between(far: Box, near: Box, share: number) {
    const at = mixed(far, near, share), alpha = near.item.faint ? FAINT : 1, turned = ease((share - 0.4) / 0.2);
    if (near.look !== "word") this.field(toneOf(near), at, mix(far.solid, near.solid, share), alpha);
    this.words(far, at, alpha * (1 - turned));
    this.words(near, at, alpha * turned);
  }
  /** The same thing in a month and in its week: the band only changes its size, and `names` is how much of its words is seen. */
  grown(far: Box, near: Box, share: number, names: number) {
    const at = mixed(far, near, share), alpha = near.item.faint ? FAINT : 1, word = far.look === "word", turned = word ? ease((share - 0.4) / 0.2) : 1;
    if (near.look !== "word") this.field(toneOf(near), at, word ? near.solid : mix(far.solid, near.solid, share), alpha * (word ? share : 1));
    this.words(far, at, alpha * (1 - turned), true);
    this.words(near, at, alpha * turned * (word ? 1 : names));
  }
  /** What `draw` draws is seen only between two heights, as through the hours' own box. */
  through([from, to]: [number, number], draw: () => void) {
    const { pen } = this;
    pen.save();
    pen.beginPath();
    pen.rect(0, from, this.canvas.width / this.ratio, to - from);
    pen.clip();
    draw();
    pen.restore();
  }
  /** A page at rest; one without hours of its own `scrolled` px down. */
  sheet(sheet: Sheet, scrolled = 0) {
    const part = (inside: boolean) => {
      const up = inside ? scrolled : 0, here = (timed?: boolean) => (!!timed || !sheet.hours) === inside;
      for (const label of sheet.labels) if (here(label.timed)) this.label(label, label.x, label.y - up, 1);
      for (const box of sheet.boxes) if (here(box.timed)) this.thing(box, { ...box, y: box.y - up }, 1, sheet.view === "month");
      if (here()) for (const { count, x, y } of sheet.more) this.more(count, x, y - up, 1);
      if (inside && sheet.now) this.now(sheet.now.x, sheet.now.y - up, sheet.now.w, 1);
    };
    part(false);
    this.through(seenThrough(sheet), () => part(true));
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
  /** That page with its hours where they stand, or would stand if one came to it now. */
  stands: (sheet: Sheet) => Sheet;
  today: () => string;
  minute: () => number;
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
  /** Where the way to `aim` began, and how long it takes: shorter once a hand has done part of it. */
  private way = { from: 0, since: 0, ms: 500 };
  private rest: ReturnType<typeof setTimeout> | undefined;
  private brush: Brush | null = null;
  private pass: { low: number; far: Sheet; near: Sheet; pairs: Map<string, Box> } | null = null;
  /** A month's weeks as the page of a week draws them, each as far under or over the one come from as its row is. */
  private weeks: { sheet: Sheet; boxes: Map<string, Box> }[] = [];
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
    if (!gripped) this.rest = setTimeout(() => this.letGo(), 140);
    this.wake();
  }
  /** The hand let go: the page comes to rest on the next view. */
  letGo() {
    clearTimeout(this.rest);
    if (!this.running) return;
    this.held = false;
    this.setOut(260);
  }
  /** One view closer or farther, or straight to one, from `from`. */
  to(from: number, day: string, level: number) {
    const aim = Math.max(0, Math.min(NEAREST, level));
    if (!this.running && aim === from) return;
    this.begin(from, day);
    this.aim = aim;
    this.held = false;
    clearTimeout(this.rest);
    this.setOut(500);
  }
  private setOut(ms: number) {
    this.way = { from: this.depth, since: 0, ms };
    this.wake();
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
    this.frame = requestAnimationFrame((now) => this.picture(now));
  }
  private picture(now: number) {
    this.frame = 0;
    if (!this.running) return;
    if (!this.held) {
      const { way, aim } = this;
      way.since ||= now - 1000 / 60;
      this.depth = mix(way.from, aim, travelled(now - way.since, Math.abs(aim - way.from), way.ms));
    }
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
      const [far, near] = [LEVELS[low], LEVELS[low + 1]].map((view) => scene.stands(scene.sheet(view, day)));
      const inner = new Set(near.boxes.map((box) => box.item.key));
      this.pass = { low, far, near, pairs: new Map(far.boxes.filter((box) => inner.has(box.item.key)).map((box) => [box.item.key, box])) };
      if (LEVELS[low] === "month") {
        const start = weekStart(far.cells[0].day), pitch = scene.size().h - 50, here = rowOf(start, day);
        this.weeks = Array.from({ length: rowOf(start, far.cells.at(-1)!.day) + 1 }, (_, row) => {
          const sheet = row === here ? near : scene.sheet("week", addDays(day, (row - here) * 7));
          return { sheet, boxes: new Map(sheet.boxes.map((box) => [box.item.key, { ...box, y: box.y + (row - here) * pitch }])) };
        });
      }
    }
    this.brush!.clear();
    if (LEVELS[low] === "month") this.shrink(depth - low);
    else this.close(low, depth - low);
    scene.marks().forEach((mark, n) => { mark.style.opacity = String(0.28 + 0.72 * Math.max(0, 1 - Math.abs(depth - n))); });
  }
  /** Between a month (0) and one of its weeks (1): the week becomes its row, the others come in over and under it. */
  private shrink(share: number) {
    const { far, near } = this.pass!, { day, scene, weeks } = this, brush = this.brush!, { h } = scene.size(), pitch = h - 50;
    const start = weekStart(far.cells[0].day), here = rowOf(start, day), away = 1 - share;
    const seen = (y: number, high: number) => y < h && y + high > 0;
    /** Words that stand on one page only are gone soon after it is left. */
    const only = Math.max(0, 1 - 3 * away);
    const line = far.rect(day), [from, to] = seenThrough(near);
    /** The week's hours are seen through their box, which grows out of the month's row. */
    const inHours = (draw: () => void) => brush.through([mix(line.y, from, share), mix(line.y + line.h, to, share)], draw);
    for (const label of far.labels) {
      if (!label.day) { brush.label(label, label.x, label.y, 1); continue; }
      const row = rowOf(start, label.day), y = mix(label.y, 46 + (row - here) * pitch, share);
      if (!seen(y, 20)) continue;
      const beside = near.labels.find((one) => one.day === label.day);
      // The date steps out from beside its day's name.
      if (beside) brush.label(label, mix(label.x, beside.x + brush.wide(beside.name!, 15), share), y, 1, mix(13, 15, share));
      else brush.label(label, label.x, y, 1);
    }
    for (const label of near.labels) if (label.look !== "hour" && label.day && !far.cells.some((cell) => cell.day === label.day)) brush.label(label, label.x, label.y, share);
    const begun = new Set(far.boxes.map((box) => box.item.key));
    const things = (hours: boolean) => {
      for (const box of far.boxes) {
        const row = rowOf(start, box.item.day), at = weeks[row].boxes.get(box.item.key), y = mix(box.y, at?.y ?? box.y, share);
        if ((row === here && !!at?.timed) !== hours || !seen(y, mix(box.h, at?.h ?? box.h, share))) continue;
        if (at) brush.grown(box, at, share, row === here ? Math.max(0, 1 - 3.5 * away) : 0);
        else brush.thing(box, box, away, true);
      }
      for (const box of near.boxes) if (box.timed === hours && !begun.has(box.item.key)) brush.thing(box, box, box.timed ? share : only);
    };
    const now = far.now && rowOf(start, scene.today()), week = now === null ? null : weeks[now].sheet.now;
    const nowLine = () => brush.now(far.now!.x, mix(far.now!.y, week!.y + (now! - here) * pitch, share), mix(far.now!.w, week!.w, share), 1);
    things(false);
    for (const { count, x, y } of far.more) brush.more(count, x, y, 1 - ease(share * 3));
    for (const { count, x, y } of near.more) brush.more(count, x, y, only);
    if (week && now !== here) nowLine();
    inHours(() => {
      for (const label of near.labels) if (label.look === "hour") {
        const minute = label.key === "now" ? scene.minute() : Number(label.key.slice(5)) * 60;
        brush.label(label, label.x, mix(far.at(day, minute) - 8, label.y, share), only);
      }
      things(true);
      if (week && now === here) nowLine();
    });
  }
  /** Between a year and a month, or a week and a day: the page closes in on the place the inner one grows out of. */
  private close(low: number, share: number) {
    const { w, h } = this.scene.size(), { far, near, pairs } = this.pass!, brush = this.brush!;
    const at = passing(low, share, far.rect(this.day), w, h);
    const seen = ([x, y]: [number, number], wide = 320, high = 240) => x > -wide && x < w && y > -high && y < h;
    /** The hours' box of either page, where it lies now: what has a time is seen through it. */
    const boxOf = (sheet: Sheet, to: typeof at.far) => seenThrough(sheet).map((y) => to(0, y)[1]) as [number, number];
    const [outer, inner] = [boxOf(far, at.far), boxOf(near, at.near)];
    /** One of the two pages, seen at `alpha`: first what has no time, then what has one, through its box. */
    const page = (sheet: Sheet, to: typeof at.far, box: [number, number], wide: number, alpha: number) => {
      if (alpha <= 0) return;
      const part = (timed: boolean) => {
        for (const label of sheet.labels) if (!!label.timed === timed) {
          const place = to(label.x, label.y);
          if (label.look === "hour") place[0] = label.x;
          if (seen(place)) brush.label(label, ...place, alpha);
        }
        for (const thing of sheet.boxes) if ((!!sheet.hours && thing.timed) === timed && !pairs.has(thing.item.key)) {
          const place = to(thing.x, thing.y);
          if (seen(place, thing.w, thing.h)) brush.thing(thing, { x: place[0], y: place[1], w: thing.w, h: thing.h }, alpha, sheet.view === "month");
        }
        if (!timed) for (const { count, x, y } of sheet.more) brush.more(count, ...to(x, y), alpha);
        if (timed === !!sheet.hours && sheet.now) brush.now(...to(sheet.now.x, sheet.now.y), sheet.now.w * wide, alpha);
      };
      part(false);
      if (sheet.hours) brush.through(box, () => part(true));
    };
    const both = (timed: boolean) => {
      for (const box of near.boxes) {
        const from = pairs.get(box.item.key);
        if (from && (!!near.hours && box.timed) === timed) brush.between(from, box, at.share);
      }
    };
    page(far, at.far, outer, at.farWide, at.out);
    page(near, at.near, inner, at.nearWide, at.into);
    both(false);
    if (near.hours) brush.through([mix(outer[0], inner[0], at.share), mix(outer[1], inner[1], at.share)], () => both(true));
  }
}
