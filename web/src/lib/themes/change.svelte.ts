import { tick } from "svelte";
import { still } from "../motion";

/**
 * From one look to the next (owner, lab "Changing the look"): the page as it was fades into the page as it is, or the new
 * look rises behind it from the foot, or spreads from a word as a circle. The engine keeps the picture of the old page (View
 * Transitions); how it goes is in engine.css. What changes the look decides which: a mode's word, a name that was said; all
 * else fades.
 */
export type Movement = "fade" | "rise" | { spread: Element };
type Change = { ready: () => Promise<unknown>; put: () => Promise<unknown>; how: Movement };

let wanted: Change | null = null;
let going = $state.raw<Promise<void> | null>(null);

/** Goes over to what `put` puts on, once it is `ready`. One after the other, never a cut; of several that wait only the last is put on. */
export function goOver(next: Change): Promise<void> {
  wanted = next;
  return (going ??= (async () => {
    while (wanted) {
      const now: Change = wanted;
      await now.ready();
      if (now !== wanted) continue;
      wanted = null;
      await move(now);
    }
    going = null;
  })());
}
/** Whether one look is on its way out: what the next one has to draw can wait till then. */
export const changing = () => going !== null;

async function move({ put, how }: Change) {
  const root = document.documentElement;
  if (still() || document.hidden || !document.startViewTransition) return void (await put());
  if (typeof how === "object") {
    const { left, top, width, height } = how.spread.getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    for (const [name, value] of Object.entries({ x, y, far })) root.style.setProperty(`--spread-${name}`, `${value}px`);
  }
  root.dataset.change = typeof how === "object" ? "spread" : how;
  await document.startViewTransition(async () => {
    await put();
    await tick();
    // An art that paints itself once it stands (CRAM's sky) does it now, before anything moves.
    await new Promise((painted) => setTimeout(painted));
  }).finished;
  delete root.dataset.change;
}
