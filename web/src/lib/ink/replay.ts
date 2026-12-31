/** The page as it was written: every stroke in its order and at its own pace, with the waiting between them cut short. */
import { beganAt, isStroke, type CanvasElement } from "../notesCanvas.ts";
import { hold } from "./held.ts";
import { STRIDE, TIME, countOf } from "./samples.ts";
import { lengthOf, lineOnPage } from "./marks.ts";

/** The longest wait between two strokes, and the least time one takes, in ms. */
const PAUSE = 160, LEAST = 40;
/** How much faster than the hand was; a full page still takes no longer than this, in ms. */
const SPEED = 1.6, LONGEST = 90_000;
/** How fast a stroke is taken to have been written that has no times, in the page's units a ms. */
const USUAL = 0.6;

export type Step = { e: CanvasElement; from: number; to: number };
export type Plan = { steps: readonly Step[]; total: number; /** How much faster than it was written it plays. */ speed: number };

/** How long a stroke took. */
function tookOf(e: CanvasElement): number {
  if (!e.ink) return e.points ? Math.max(LEAST, lengthOf(lineOnPage(e)) / USUAL) : LEAST;
  const { samples } = hold(e.ink);
  return Math.max(LEAST, samples[(countOf(samples) - 1) * STRIDE + TIME] - samples[TIME]);
}
/**
 * What is written on the page, in its order: strokes from before there were times come first, as they lie on the page, then
 * those that know when they were begun. What was never written, as a picture, is not among them: it is there from the start.
 */
export function planOf(elements: readonly CanvasElement[]): Plan {
  const written = elements.filter((e) => isStroke(e) || (e.kind === "box" && e.at !== undefined)), at = new Map(written.map((e) => [e, beganAt(e)]));
  const order = [...written.filter((e) => at.get(e) === undefined), ...written.filter((e) => at.get(e) !== undefined).sort((a, b) => at.get(a)! - at.get(b)!)];
  let time = 0, ended: number | undefined;
  const steps = order.map((e, i): Step => {
    const began = at.get(e), took = e.kind === "box" ? LEAST : tookOf(e);
    if (i) time += began === undefined || ended === undefined ? PAUSE : Math.min(PAUSE, Math.max(0, began - ended));
    const from = time;
    time += took;
    ended = began === undefined ? undefined : began + took;
    return { e, from, to: time };
  });
  return { steps, total: time, speed: Math.max(SPEED, time / LONGEST) };
}
/** How many steps are done at `now`. */
export function doneAt({ steps }: Plan, now: number): number {
  let low = 0, high = steps.length;
  while (low < high) { const middle = (low + high) >> 1; if (steps[middle].to <= now) low = middle + 1; else high = middle; }
  return low;
}
/** How many samples of a stroke are there `after` ms from its first. */
export function reached(samples: Float32Array, after: number): number {
  const until = samples[TIME] + after;
  let low = 1, high = countOf(samples);
  while (low < high) { const middle = (low + high + 1) >> 1; if (samples[(middle - 1) * STRIDE + TIME] <= until) low = middle; else high = middle - 1; }
  return low;
}

/** All pages of an exam, one after the other, take this long together, however many there are, in ms. */
export const FILM = 240_000;
/** A page that is full stays so long before the next one comes, in ms; with many pages less. */
const STAYS = 900, SHARE = 0.2;
export type Film = { plans: readonly Plan[]; /** When each page begins, in ms of the film. */ starts: readonly number[]; /** How much faster than it was written it plays. */ speed: number };
export function filmOf(pages: readonly (readonly CanvasElement[])[]): Film {
  const plans = pages.map(planOf), stays = Math.min(STAYS, (SHARE * FILM) / Math.max(1, plans.length)), speed = plans.reduce((all, { total }) => all + total, 0) / (FILM - plans.length * stays);
  let time = 0;
  return { plans, speed, starts: plans.map(({ total }) => { const from = time; time += total / speed + stays; return from; }) };
}
/** The page that is written `time` ms into the film, and where its own plan stands then. */
export function sceneAt({ plans, starts, speed }: Film, time: number): { page: number; now: number } {
  let page = 0;
  while (page + 1 < starts.length && starts[page + 1] <= time) page++;
  return { page, now: Math.min(plans[page].total, Math.max(0, time - starts[page]) * speed) };
}
