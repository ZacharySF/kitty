/// <reference lib="webworker" />
/**
 * Paints the black hole (blackhole.ts) off the main thread, as saturn.worker.ts paints Saturn: straight onto its own
 * canvas in the sky (handed over as an OffscreenCanvas), `TURN.fps` times a second as its disk turns, or once when it
 * holds still, resting while the tab is hidden. Each job (a new size, colours, or motion setting) rebuilds the model
 * and posts back the frame's layout, so the sky can put the canvas in its place; `off` stops it where the window is
 * too small to show it.
 */
import { blackHoleModel, type BlackHoleFrame, type BlackHoleJob, type BlackHoleModel } from "./blackhole.ts";
import { onBeat } from "./beat.ts";
import { TURN } from "./saturn.ts";

/** What the sky sends: its canvas once, then jobs, whether the tab is hidden, and `off` when it isn't shown at all. */
export type BlackHoleMessage = { canvas: OffscreenCanvas } | BlackHoleJob | { hidden: boolean } | { off: true };

let g: OffscreenCanvasRenderingContext2D | null = null;
let frame: { model: BlackHoleModel; image: ImageData; still: boolean } | null = null;
let hidden = false;
let stop: (() => void) | null = null;

function draw(ms: number) {
  if (!g || !frame) return;
  frame.model.paint(ms, frame.image.data);
  g.putImageData(frame.image, 0, 0);
}

function run() {
  stop?.();
  stop = null;
  if (!frame || frame.still || hidden) return;
  draw(performance.now());
  stop = onBeat(TURN.fps, () => draw(performance.now()));
}

self.onmessage = (e: MessageEvent<BlackHoleMessage>) => {
  const m = e.data;
  if ("canvas" in m) g = m.canvas.getContext("2d");
  else if ("hidden" in m) {
    hidden = m.hidden;
    run();
  } else if ("off" in m) {
    frame = null;
    run();
  } else {
    const model = blackHoleModel(m.Rs, m.c);
    frame = { model, image: new ImageData(model.w, model.h), still: m.still };
    g!.canvas.width = model.w;
    g!.canvas.height = model.h;
    if (m.still || hidden) draw(m.still ? 0 : performance.now());
    run();
    self.postMessage({ job: m, frame: { w: model.w, h: model.h, cx: model.cx, cy: model.cy } satisfies BlackHoleFrame });
  }
};
