<script lang="ts">
  import { heightOf, type Room } from "../ink/marks";
  import { marksOf } from "../ink/lines";
  import { PAST, piece } from "../ink/piece";
  import { correctionsOf, type Correction, type Half } from "./corrections";
  import type { ExamPage } from "./pages";

  /** His second thoughts in pairs: at the left what he struck out, at the right what stands instead, the largest first. A press goes to its page. */
  let { pages, w, h, paper, go }: { pages: ExamPage[]; w: number; h: number; paper: string; go: (page: number, room: Room) => void } = $props();
  /** Beside the middle, over the first and under the last, and between two; as drawn. */
  const MIDDLE = 34, EDGE = 55, MOST = 70, LEAST = 34, ASIDE = 40;
  /** Half as large as he wrote it, as long as his letters stay this high. */
  const HALF = 0.5, READS = 15;
  const pairs = $derived(correctionsOf(pages).map((one) => {
    const tall = heightOf(marksOf([...one.struck.elements, ...one.instead.elements])), wide = Math.max(one.struck.at.w, one.instead.at.w);
    return { ...one, scale: Math.min(Math.max(HALF, Math.min(1, READS / Math.max(1, tall))), (w / 2 - MIDDLE - ASIDE) / Math.max(1, wide)) };
  }));
  const high = ({ struck, instead, scale }: (typeof pairs)[number]) => Math.max(struck.at.h, instead.at.h) * scale;
  const gap = $derived(pairs.length > 1 ? Math.max(LEAST, Math.min(MOST, (h - 2 * EDGE - pairs.reduce((sum, one) => sum + high(one), 0)) / (pairs.length - 1))) : 0);
  function open({ page }: Correction, { at: { x, y, w, h } }: Half) { go(page.id, { l: x, t: y, r: x + w, b: y + h }); }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls with the keys) -->
<div class="field" tabindex="0" role="group" aria-label="What you corrected">
  <div class="pairs" style:gap={`${gap - 2 * PAST}px`} style:padding={`${EDGE - PAST}px 0`}>
    {#each pairs as one (one)}
      <button type="button" aria-label={`Corrected on ${one.page.title}`} title={one.page.title} style:gap={`${2 * (MIDDLE - PAST)}px`} onclick={() => open(one, one.instead)}>
        <span><canvas class="struck" use:piece={{ ...one.struck, scale: one.scale, paper }}></canvas></span><span><canvas use:piece={{ ...one.instead, scale: one.scale, paper }}></canvas></span>
      </button>
    {/each}
  </div>
</div>

<style>
  .field { position: absolute; inset: 0; display: grid; overflow: hidden auto; scrollbar-width: none; }
  .field:focus { outline: none; }
  .pairs { display: grid; box-sizing: border-box; align-content: center; min-height: 100%; }
  button { display: grid; grid-template-columns: 1fr 1fr; align-items: center; width: 100%; padding: 0; border-radius: 0; background: none; }
  button:focus-visible { outline: 1px solid #beafea; outline-offset: -1px; }
  span:first-child { justify-self: end; }
  span:last-child { justify-self: start; }
  canvas { display: block; }
  .struck { opacity: 0.5; }
</style>
