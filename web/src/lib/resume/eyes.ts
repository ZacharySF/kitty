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
