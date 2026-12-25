import { apiLink } from "../api";
import type { Page } from "./types";

/**
 * Runs github.com/kalebtkim/resume-heatmap, which rika! fetched to this computer (src/kitty/core/resume/heat.py). It
 * simulates recruiters from eye-tracking studies; it predicts looking, not callbacks, and single lines are not validated.
 */
type Fixation = { line: number; start: number; duration: number; x: number; y: number };
type Heat = { width: number; dwell: Float32Array; seen: Float32Array; peak: number };
type Layout = { lines: { page: number; y: number; h: number }[] };
type Sheet = { width: number; height: number; top: number };
type Model = {
  CELL: number;
  buildLayout: (pages: Sheet[], words: object[][]) => Layout;
  heatmap: (layout: Layout, scans: Fixation[][]) => Heat;
  simulate: (layout: Layout, options: { seconds: number; runs: number }) => Fixation[][];
  textMask: (layout: Layout) => Float32Array;
  addFixation: (heat: Heat, one: Fixation, weight: number) => void;
  emptyHeat: (layout: Layout) => Heat;
};
export type Picture = { heat: Heat; mask: Float32Array; cell: number; tops: number[] };
export type Look = {
  /** The share of recruiters who read part of each place, by its key. */
  lines: Record<string, number>;
  picture: Picture;
  layout: Layout;
  scans: Fixation[][];
};
export type Eye = { page: number; x: number; y: number };

let model: Model | null = null;
const RUNS = 400;

export async function load(): Promise<void> {
  model ??= (await import(/* @vite-ignore */ await apiLink("/resume/heatmap.js"))) as Model;
}

export function simulate(page: Page, seconds: number): Look {
  const { CELL, buildLayout, heatmap, simulate: scan, textMask } = model!;
  const [width, height] = page.size;
  const sheets = page.spans.map((_, i) => ({ width, height, top: i * (height + 16) }));
  const layout = buildLayout(sheets, page.spans.map((words, i) => words.map(([text, x, y, w, h, font]) => ({ text, x, y: y + sheets[i].top, w, h, font }))));
  const scans = scan(layout, { seconds, runs: RUNS });
  const tops = sheets.map((one) => one.top);
  const read = scans.map((fixations) => new Set(fixations.map((one) => one.line)));
  const lines: Record<string, number> = {};
  for (const [key, place] of Object.entries(page.places)) {
    const top = tops[place.page] + place.top * height;
    const bottom = tops[place.page] + place.bottom * height;
    const rows = layout.lines.flatMap((line, i) => (line.y + line.h / 2 > top && line.y + line.h / 2 < bottom ? [i] : []));
    lines[key] = read.filter((seen) => rows.some((row) => seen.has(row))).length / RUNS;
  }
  return { lines, layout, scans, picture: { heat: heatmap(layout, scans), mask: textMask(layout), cell: CELL, tops } };
}

/** Plays one simulated reader in real time; returns how to stop. `show` gets each fixation and the heat so far. */
export function play({ layout, scans, picture }: Look, seconds: number, show: (eye: Eye, picture: Picture) => void, end: () => void): () => void {
  const { addFixation, emptyHeat } = model!;
  const scan = scans[Math.floor(Math.random() * scans.length)];
  const heat = emptyHeat(layout);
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
      addFixation(heat, one, one.duration * 3);
      eye = { page, x: one.x, y: one.y - picture.tops[page] };
    }
    if (eye) show(eye, { ...picture, heat: { ...heat } });
    if (time < seconds) requestAnimationFrame(step);
    else end();
  };
  requestAnimationFrame(step);
  return () => (stopped = true);
}
