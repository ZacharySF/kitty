/** A band of the marker that pulls itself straight once the pen has lifted, on the wet canvas; its element is straight from the start. */
import { STRIDE, type Samples } from "./samples.ts";
import { towards, type XY } from "./shapes.ts";
import { Wet, type Stroke, type View } from "./wet.ts";

/** How long it takes, in ms. */
const TAKES = 150;

export class Pull<T> {
  readonly element: T;
  #canvas: HTMLCanvasElement; #stroke: Stroke; #fine: number; #start: XY; #from: Samples; #to: Samples;
  #began = performance.now();
  constructor(canvas: HTMLCanvasElement, element: T, stroke: Stroke, fine: number, start: XY, from: Samples, to: Samples) {
    this.element = element;
    this.#canvas = canvas; this.#stroke = stroke; this.#fine = fine; this.#start = start;
    this.#from = from.slice(); this.#to = to;
  }
  get done() { return performance.now() - this.#began >= TAKES; }
  /** Takes the band off the wet canvas. */
  clear() {
    const ctx = this.#canvas.getContext("2d");
    ctx?.setTransform(1, 0, 0, 1, 0, 0);
    ctx?.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }
  paint(view: View, ratio: number) {
    const wet = new Wet(this.#canvas, this.#stroke, this.#fine), left = Math.max(0, 1 - (performance.now() - this.#began) / TAKES), [x, y] = this.#start;
    // The hand's own points move, not only the two that are kept.
    wet.recording.take(this.#from.length > STRIDE ? towards(this.#from, this.#to, 1 - left ** 3) : this.#to);
    this.clear();
    wet.paint({ x: view.x + x * view.zoom, y: view.y + y * view.zoom, zoom: view.zoom }, ratio, this.#start, null);
  }
}
