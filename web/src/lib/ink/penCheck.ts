/** What a real pen delivers, in numbers: kept as a file in the workspace, so the ink can be tuned to it. */

/** When it was there and when the page heard of it, in ms; where; how hard; how slanted; what was pressed. */
export type Heard = [time: number, heard: number, x: number, y: number, pressure: number, tiltX: number, tiltY: number, buttons: number];
export type Report = {
  samples: number;
  /** Samples a second while it writes, and the longest time between two, in ms. */
  rate: number; gap: number;
  /** Ms from a sample to the page, the middle one and the worst of twenty. */
  late: number; latest: number;
  pressure: { least: number; most: number; steps: number };
  tilt: { x: [number, number]; y: [number, number] };
  hover: number; eraser: boolean; barrel: boolean; upper: boolean;
};
const TOUCHES = 1 | 2 | 4 | 32;
const at = (values: number[], part: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))] ?? 0;
const round = (value: number, steps = 10) => Math.round(value * steps) / steps;

/** `down` says which samples were on the paper: a button alone does not touch it. */
export function report(samples: Heard[], down: boolean[]): Report {
  const gaps: number[] = [], pressures = new Set<number>(), written = samples.filter((_, i) => down[i]);
  for (let i = 1; i < samples.length; i++) if (down[i] && down[i - 1]) { const gap = samples[i][0] - samples[i - 1][0]; if (gap > 0) gaps.push(gap); }
  for (const sample of written) pressures.add(round(sample[4], 10000));
  const range = (values: number[]): [number, number] => (values.length ? [Math.min(...values), Math.max(...values)] : [0, 0]);
  const [least, most] = range([...pressures]), late = samples.map((sample) => sample[1] - sample[0]), seen = samples.reduce((all, sample) => all | sample[7], 0) & TOUCHES;
  return {
    samples: samples.length,
    rate: gaps.length ? Math.round(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)) : 0, gap: round(Math.max(0, ...gaps)),
    late: round(at(late, 0.5)), latest: round(at(late, 0.95)),
    pressure: { least, most, steps: pressures.size },
    tilt: { x: range(samples.map((sample) => sample[5])), y: range(samples.map((sample) => sample[6])) },
    hover: samples.length - written.length, eraser: !!(seen & 32), barrel: !!(seen & 2), upper: !!(seen & 4),
  };
}
