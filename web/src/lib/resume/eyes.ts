import type { Kit, Reading } from "./kit";

/** Simulated recruiters on a page, from eye-tracking studies. It predicts looking, not callbacks, and single lines are not validated. */
export type Picture = { heat: Kit.Heat; mask: Float32Array; cell: number; tops: number[] };
/** Where they look in that time, all of them together. */
export function simulate({ kit, layout, tops }: Reading, seconds: number): Picture {
  return { heat: kit.heatmap(layout, kit.simulate(layout, { seconds })), mask: kit.textMask(layout), cell: kit.CELL, tops };
}

/** A place the eyes rest at, in points on its page, from `at` for `dwell` milliseconds. */
export type Rest = { at: number; dwell: number; page: number; x: number; y: number };
/** The way one of them goes in that time: the reader who reads what most of the others read. */
export function gaze({ layout, tops, scans }: Reading, seconds: number): Rest[] {
  const all = scans(seconds);
  const read = all.map((one) => new Set(one.map((rest) => rest.line)));
  const share = layout.lines.map((_, line) => read.filter((seen) => seen.has(line)).length / all.length - 0.5);
  const like = read.map((seen) => [...seen].reduce((sum, line) => sum + share[line], 0));
  return all[like.indexOf(Math.max(...like))].map((one) => {
    const { page } = layout.lines[one.line];
    return { at: one.start * 1000, dwell: one.duration * 1000, page, x: one.x, y: one.y - tops[page] };
  });
}

/** Where the light is that long after the start: it rests and drifts a little to the right, then jumps. Places count points down all pages. */
export function spot(path: Rest[], tops: number[], ms: number): [number, number] {
  const i = Math.max(0, path.findLastIndex((one) => one.at <= ms));
  const now = path[i];
  const next = path[i + 1] ?? now;
  const jump = Math.min(110, now.dwell * 0.4);
  const t = Math.max(0, Math.min(1, (ms - (next.at > now.at ? next.at : now.at + now.dwell) + jump) / jump));
  const go = t * t * (3 - 2 * t);
  const x = now.x + Math.max(0, Math.min(1, (ms - now.at) / now.dwell)) * 22;
  const y = tops[now.page] + now.y;
  return [x + (next.x - x) * go, y + (tops[next.page] + next.y - y) * go];
}
/** How well a word is read while the light is that far beside and above or below it: from 0 to 1. */
export function legible(beside: number, above: number): number {
  const far = Math.hypot(beside, above * 2.2);
  return far < 37 ? 1 : far < 60 ? 1 - (far - 37) / 37 : 0;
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
