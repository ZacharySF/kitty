/// <reference lib="webworker" />
/**
 * Paints Saturn (saturn.ts) off the main thread, straight onto the sky's canvas (handed over as an OffscreenCanvas),
 * `TURN.fps` times a second as it turns, or once when it holds still; the sky tells it when the tab is hidden, and it
 * rests till it shows again. Frames go on a timer rather than animation frames: asking for animation frames kept the
 * page painting at full rate even when Saturn had nothing new. Each job (a new size, colours, or motion setting)
 * rebuilds the model and posts back the frame's layout, so the sky can put the canvas in its place.
 */
import { onBeat } from "./beat.ts";
import { TURN, saturnModel, type SaturnFrame, type SaturnJob, type SaturnModel } from "./saturn.ts";

/** What the sky sends: its canvas once, then jobs, and whether the tab is hidden. */
export type SaturnMessage = { canvas: OffscreenCanvas } | SaturnJob | { hidden: boolean };

let g: OffscreenCanvasRenderingContext2D | null = null;
let frame: { model: SaturnModel; image: ImageData; still: boolean } | null = null;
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

self.onmessage = (e: MessageEvent<SaturnMessage>) => {
  const m = e.data;
  if ("canvas" in m) g = m.canvas.getContext("2d");
  else if ("hidden" in m) {
    hidden = m.hidden;
    run();
  } else {
    const model = saturnModel(m.R, m.c);
    frame = { model, image: new ImageData(model.w, model.h), still: m.still };
    g!.canvas.width = model.w;
    g!.canvas.height = model.h;
    if (m.still || hidden) draw(m.still ? 0 : performance.now());
    run();
    self.postMessage({ job: m, frame: { w: model.w, h: model.h, cx: model.cx, cy: model.cy } satisfies SaturnFrame });
  }
};
