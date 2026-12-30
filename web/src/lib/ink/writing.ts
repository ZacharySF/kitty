/** One stroke from the pen's coming down to its lifting, on the canvas and in maps alike: wet, and clean where the pen rests at its end. */
import { INKS } from "./inks.ts";
import { scribble } from "./cut.ts";
import { pressureOf, samplesOf } from "./press.ts";
import { boundsOf, type Samples } from "./samples.ts";
import { caught, drawn, pulled, shapeIn, type Clean, type XY } from "./shapes.ts";
import { Straight } from "./straight.ts";
import { Wet, type Stroke, type View } from "./wet.ts";

/** How long the pen rests at the end of a stroke before it is drawn clean, in ms. */
const REST = 480;
/** A hand that rests still trembles, in px. */
const STILL = 3.5;
/** The most samples of a stroke; a longer one goes on as another, so no line ends under the hand. */
const MOST = 19_000;
/** An arrow along the ruler has at least this long a head, in px. */
const HEAD = 17;

export class Writing {
  readonly stroke: Stroke;
  /** Where on the page it began: its samples are counted from there. */
  readonly start: XY;
  /** A screen pixel in the page's units. */
  readonly fine: number;
  /** When it began, in ms since 1970. */
  readonly at = Date.now();
  #canvas: HTMLCanvasElement;
  #wet: Wet;
  #began: number;
  /** Where the engine says the pen will be; `null` where it rests. */
  #ahead: XY[] | null = [];
  #rest: { x: number; y: number; timer: ReturnType<typeof setTimeout> };
  #clean: { shape: Clean; press: number; held: XY } | null = null;
  /** The line it is made straight by, and how hard that is pressed. */
  #ruler: { line: Straight; press: number } | null = null;
  /** Where on the page a sample of the pen is. */
  #place: (event: PointerEvent) => XY;
  #again: () => void;
  /** How far apart the lines of the paper are that a clean shape catches on; 0 on any other. */
  #squares: number;

  constructor(canvas: HTMLCanvasElement, stroke: Stroke, fine: number, event: PointerEvent, place: (event: PointerEvent) => XY, again: () => void, squares = 0) {
    this.#canvas = canvas;
    this.stroke = stroke;
    this.fine = fine;
    this.#place = place;
    this.#again = again;
    this.#squares = squares;
    this.start = place(event);
    this.#began = event.timeStamp;
    this.#wet = new Wet(canvas, stroke, fine);
    this.#wet.recording.push(0, 0, pressureOf(event), event.tiltX, event.tiltY, 0);
    this.#rest = { x: event.clientX, y: event.clientY, timer: setTimeout(() => this.#rested(), REST) };
    again();
  }
  get full() { return this.#wet.recording.count > MOST; }
  get cleaned() { return !!this.#clean || !!this.#ruler; }

  /** A button is held: from its beginning to the tip it is one straight line, until it ends. */
  rule(event: PointerEvent) {
    clearTimeout(this.#rest.timer);
    this.#clean = null;
    // The first touch of a brush would be a hair's line.
    this.#ruler = { line: new Straight(), press: Math.max(0.35, this.#pressed()) };
    this.move(event);
  }
  move(event: PointerEvent) {
    if (this.#ruler) {
      const { line, press } = this.#ruler;
      for (const sample of samplesOf(event)) { const [x, y] = this.#from(sample); line.follow([x / this.fine, y / this.fine]); }
      this.#draw(line.shape(this.fine), press, HEAD);
      return;
    }
    if (Math.hypot(event.clientX - this.#rest.x, event.clientY - this.#rest.y) > STILL) {
      clearTimeout(this.#rest.timer);
      this.#rest = { x: event.clientX, y: event.clientY, timer: setTimeout(() => this.#rested(), REST) };
    }
    if (this.#clean) {
      const { shape, held, press } = this.#clean, to = this.#from(event);
      if (Math.hypot(to[0] - held[0], to[1] - held[1]) > STILL * this.fine) this.#draw(this.#catch(pulled(shape, held, to)), press);
      return;
    }
    for (const sample of samplesOf(event)) this.#push(sample, pressureOf(sample));
    this.#ahead = (event.getPredictedEvents?.() ?? []).slice(0, 3).map((sample) => this.#from(sample));
    this.#again();
  }
  #from(event: PointerEvent): XY {
    const at = this.#place(event);
    return [at[0] - this.start[0], at[1] - this.start[1]];
  }
  #push(event: PointerEvent, press: number, [x, y] = this.#from(event)) {
    this.#wet.recording.push(x, y, press, event.tiltX, event.tiltY, event.timeStamp - this.#began);
  }
  /** `view`: where the page is. */
  paint(view: View, ratio: number) {
    this.#wet.paint({ x: view.x + this.start[0] * view.zoom, y: view.y + this.start[1] * view.zoom, zoom: view.zoom }, ratio, this.start, this.#ahead);
  }
  /** Its ink leaves the wet canvas: it was called off, or the page shows it now. */
  clear() {
    clearTimeout(this.#rest.timer);
    this.#wet.clear();
  }

  /** At the end of a line, an arrow, a circle, a box or a triangle it becomes a clean one, and the pen still holds it. */
  #rested() {
    const { samples } = this.#wet.recording, shape = this.#clean ? null : shapeIn(samples, this.fine), end = samples.length - 6;
    if (!shape || (INKS[this.stroke.nib].alpha && shape.kind !== "line")) return;
    const press = this.#pressed();
    this.#clean = { shape, press, held: [samples[end], samples[end + 1]] };
    this.#draw(this.#catch(shape), press);
  }
  /** How hard it was pressed in the middle of it. */
  #pressed() { const { samples } = this.#wet.recording; return samples[Math.floor(samples.length / 12) * 6 + 2]; }
  #catch = (shape: Clean) => (this.#squares ? caught(shape, this.start, this.#squares) : shape);
  #draw(shape: Clean, press: number, head?: number) {
    this.#wet.clear();
    this.#wet = new Wet(this.#canvas, this.stroke, this.fine);
    this.#wet.recording.take(drawn(shape, press, this.stroke.width, this.fine, head));
    this.#ahead = null;
    this.#again();
  }

  /** The pen lifts. `scribbled`: it went to and fro as one strikes something out; `tap`: it hardly moved. */
  end(event?: PointerEvent): { samples: Samples; scribbled: boolean; tap: boolean } {
    clearTimeout(this.#rest.timer);
    const { samples } = this.#wet.recording, last = samples.length - 6;
    if (event && !this.cleaned) {
      // It presses no more, but it may have come a little further.
      const at = this.#from(event);
      if (Math.hypot(at[0] - samples[last], at[1] - samples[last + 1]) > 0.5 * this.fine) this.#push(event, samples[last + 2], at);
    }
    const all = this.#wet.recording.samples, { w, h } = boundsOf(all), ink = INKS[this.stroke.nib];
    // A pencil shades and a marker goes over things on purpose.
    return { samples: all, scribbled: !this.cleaned && !ink.dark && !ink.alpha && scribble(all, this.fine), tap: Math.hypot(w, h) < 4 * this.fine };
  }
}
