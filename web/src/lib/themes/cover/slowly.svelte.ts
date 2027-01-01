import { onBeat } from "../cram-sky/beat.ts";
import { stage } from "../stage.svelte";

/**
 * Moves the CSS animations within `box` on twenty times a second instead of letting them play: what turns this slowly looks
 * the same, and the window is put together a third as often (WebKitGTK does it anew for every frame of a playing one).
 */
export const slowly = (box: Element) => {
  // Not the transitions: those are short and play.
  const runs = box.getAnimations({ subtree: true }).filter((run) => run instanceof CSSAnimation);
  for (const run of runs) run.pause();
  if (!runs.length || stage.still || stage.empty) return;
  let before = performance.now();
  return onBeat(20, () => {
    const now = performance.now(), passed = now - before;
    before = now;
    for (const run of runs) run.currentTime = Number(run.currentTime) + passed;
  });
};
