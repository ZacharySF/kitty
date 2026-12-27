/** What was worked out of packed strokes, by their text: a stroke that was copied or moved is the same one. */
import type { Nib } from "./inks.ts";
import { Trace, type Dabs } from "./nibs.ts";
import { STRIDE, unpack, type Samples } from "./samples.ts";

type Held = { samples: Samples; scale: number; points?: [number, number, number][]; dabs: Map<string, Dabs> };
let held = new Map<string, Held>();
/** More strokes than any page has. */
const MOST = 12000;
export function hold(ink: string): Held {
  let known = held.get(ink);
  if (known) return known;
  if (held.size >= MOST) held = new Map();
  known = { ...unpack(ink), dabs: new Map() };
  held.set(ink, known);
  return known;
}
export function dabsOf(ink: string, nib: Nib, width: number): Dabs {
  const own = hold(ink), key = `${nib} ${width}`;
  let dabs = own.dabs.get(key);
  if (!dabs) own.dabs.set(key, (dabs = new Trace(nib, width, 100 / own.scale).update(own.samples, true).dabs));
  return dabs;
}
/** The line of a stroke: x, y and pressure of every sample. */
export function lineOf(ink: string): [number, number, number][] {
  const own = hold(ink), { samples } = own;
  return (own.points ??= Array.from({ length: samples.length / STRIDE }, (_, i) => [samples[i * STRIDE], samples[i * STRIDE + 1], samples[i * STRIDE + 2]]));
}
