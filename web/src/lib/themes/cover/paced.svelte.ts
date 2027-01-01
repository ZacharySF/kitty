import { onBeat } from "../cram-sky/beat.ts";
import { stage } from "../stage.svelte";

/**
 * Moves the CSS animations within a box on `fps` times a second while `seen` says so, instead of letting them play: what
 * turns slowly looks the same, and the window is put together less often (WebKitGTK does it anew for every frame of a
 * playing one).
 */
export const paced = (fps: number, seen = () => !stage.empty) => (box: Element) => {
  // Not the transitions: those are short and play.
  const runs = box.getAnimations({ subtree: true }).filter((run) => run instanceof CSSAnimation);
  for (const run of runs) run.pause();
  if (!runs.length || stage.waits || !seen()) return;
  let before = performance.now();
  return onBeat(fps, () => {
    const now = performance.now(), passed = now - before;
    before = now;
    for (const run of runs) run.currentTime = Number(run.currentTime) + passed;
  });
};
