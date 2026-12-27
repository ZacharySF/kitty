import type { Kit, Reading } from "./kit";

/** Simulated recruiters on a page, from eye-tracking studies. It predicts looking, not callbacks, and single lines are not validated. */
export type Picture = { heat: Kit.Heat; mask: Float32Array; cell: number; tops: number[] };
export type Look = {
  /** The share of recruiters who read part of each place, by its key. */
  lines: Record<string, number>;
  picture: Picture;
  scans: Kit.Scan[];
};
export type Eye = { page: number; x: number; y: number };

export function simulate({ kit, layout, rows, tops }: Reading, seconds: number): Look {
  const scans = kit.simulate(layout, { seconds });
  const read = scans.map((fixations) => new Set(fixations.map((one) => one.line)));
  const lines = Object.fromEntries(Object.entries(rows).map(([key, own]) => [key, read.filter((seen) => own.some((row) => seen.has(row))).length / scans.length]));
  return { lines, scans, picture: { heat: kit.heatmap(layout, scans), mask: kit.textMask(layout), cell: kit.CELL, tops } };
}

const COLD = [58, 124, 196];
const WARM = [232, 146, 40];
const HOT = [222, 64, 38];
/**
 * Draws one page of it: blue for a glance, then orange, red for the longest; nothing where fewer than one in five looked.
 * A pixel is a cell of the simulation, which whoever shows it smooths out over the page.
 */
export function paint(canvas: HTMLCanvasElement, { heat, mask, cell, tops }: Picture, tall: number, at: number): void {
  const width = (canvas.width = heat.width);
  const height = (canvas.height = Math.round(tall / cell));
  const pen = canvas.getContext("2d")!;
  const image = pen.createImageData(width, height);
  const first = Math.round(tops[at] / cell) * width;
  for (let i = 0; i < width * height; i++) {
    const level = Math.min(1, heat.dwell[first + i] / heat.peak);
    const shown = Math.min(1, Math.max(0, (heat.seen[first + i] - 0.2) / 0.12)) * mask[first + i];
    if (!(shown > 0)) continue;
    const [from, to, t] = level < 0.5 ? [COLD, WARM, level * 2] : [WARM, HOT, level * 2 - 1];
    for (let k = 0; k < 3; k++) image.data[i * 4 + k] = from[k] + (to[k] - from[k]) * t;
    image.data[i * 4 + 3] = 255 * shown * (0.2 + 0.5 * level);
  }
  pen.putImageData(image, 0, 0);
}
/** One page of it as a PNG in base64, two pixels to a point. */
export function png(picture: Picture, [wide, tall]: [number, number], at: number): string {
  const [cells, large] = [document.createElement("canvas"), document.createElement("canvas")];
  paint(cells, picture, tall, at);
  Object.assign(large, { width: 2 * wide, height: 2 * tall });
  large.getContext("2d")!.drawImage(cells, 0, 0, 2 * picture.cell * cells.width, 2 * picture.cell * cells.height);
  return large.toDataURL("image/png").split(",")[1];
}

/** Plays one simulated reader in real time; returns how to stop. `show` gets each fixation and the heat so far. */
export function play({ kit, layout }: Reading, { scans, picture }: Look, seconds: number, show: (eye: Eye, picture: Picture) => void, end: () => void): () => void {
  const scan = scans[Math.floor(Math.random() * scans.length)];
  const heat = kit.emptyHeat(layout);
  heat.peak = picture.heat.peak * 3;
  const start = performance.now();
  let next = 0;
  let stopped = false;
  const step = (now: number) => {
    if (stopped) return;
    const time = (now - start) / 1000;
    let eye: Eye | null = null;
    while (next < scan.length && scan[next].start <= time) {
      const one = scan[next++];
      const page = layout.lines[one.line].page;
      kit.addFixation(heat, one, one.duration * 3);
      eye = { page, x: one.x, y: one.y - picture.tops[page] };
    }
    if (eye) show(eye, { ...picture, heat: { ...heat } });
    if (time < seconds) requestAnimationFrame(step);
    else end();
  };
  requestAnimationFrame(step);
  return () => (stopped = true);
}
