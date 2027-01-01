<script lang="ts">
  import { onMount } from "svelte";
  import type { Laid } from "./bits";
  import type { Desk } from "./desk.svelte";
  import { gaze, legible, spot } from "./eyes";

  /**
   * Seven seconds: a soft light goes over the sheet as a recruiter's eyes do (eyes.ts). What it did not touch is hard to
   * read afterwards. Any key or press ends it.
   */
  let { desk, laid, tops }: { desk: Desk; laid: Laid; tops: number[] } = $props();
  const SECONDS = 7;
  let light: HTMLElement;
  let over = $state(false);

  onMount(() => {
    const sheet = light.parentElement!;
    const pieces = laid.runs.flatMap((run) => run.pieces.map((piece) => ({ piece, y: tops[run.page] + run.y - 0.3 * run.size })));
    const words = [...sheet.querySelectorAll<HTMLElement>("[data-bit]")].map((node, i) => ({ node, ...pieces[i], seen: 0 }));
    for (const { node, piece } of words) node.style.opacity = piece.text === "•" ? "0.25" : "0.08";
    let frame = 0;
    void desk.reading().then((reading) => {
      const path = gaze(reading, SECONDS);
      const start = performance.now();
      let last = 0;
      const step = () => {
        const now = Math.min(SECONDS * 1000, performance.now() - start);
        for (let ms = last; ms <= now; ms += 16) {
          const [x, y] = spot(path, tops, ms);
          for (const word of words) {
            const seen = legible(Math.max(word.piece.x - x, x - word.piece.x - word.piece.w, 0), word.y - y);
            if (seen <= word.seen) continue;
            word.seen = seen;
            word.node.style.opacity = String(Math.max(0.08, seen));
          }
          light.style.transform = `translate(${x}px,${y}px)`;
        }
        last = now;
        if (now < SECONDS * 1000) frame = requestAnimationFrame(step);
        else over = true;
      };
      step();
    }, (error) => {
      desk.warn(error);
      desk.light = false;
    });
    return () => {
      cancelAnimationFrame(frame);
      for (const { node } of words) node.style.opacity = "";
    };
  });
</script>

<div class="light" class:over bind:this={light}></div>

<style>
  .light {
    position: absolute;
    left: 0;
    top: 0;
    width: 165px;
    height: 165px;
    margin: -82px;
    border-radius: 50%;
    background: radial-gradient(closest-side, #ffffff2e, #ffffff18 55%, #fff0);
    transition: opacity 0.6s;
    pointer-events: none;
  }
  .over {
    opacity: 0;
  }
</style>
