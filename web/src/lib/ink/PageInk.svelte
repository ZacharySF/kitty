<script lang="ts">
  import { dabsOf } from "./held";
  import { INKS } from "./inks";
  import { svgPath } from "./nibs";
  import { groupBox, type InkGroup } from "./pageInk";
  import type { XY } from "./shapes";

  /** The ink that keeps to a text, over it. `origin`: where a group's corner is, from this element's own; `text`: when it is looked at again; `scale`: pixels to one of its own. */
  let { ink, origin, text, scale = 1 }: { ink: InkGroup[]; origin: (group: InkGroup, from: DOMRect) => XY; text: string; scale?: number } = $props();
  let node = $state<HTMLDivElement>(), at = $state.raw<XY[]>([]);
  const boxes = $derived(ink.map((group) => groupBox(group.strokes)));
  $effect(() => {
    void text;
    const own = node!, look = () => { const from = own.getBoundingClientRect(); if (from.width) at = ink.map((group) => origin(group, from)); };
    look();
    // A page of another width breaks its lines elsewhere.
    const sizes = new ResizeObserver(look);
    sizes.observe(own);
    return () => sizes.disconnect();
  });
</script>

<div class="page-ink" bind:this={node} aria-hidden="true">
  {#each ink as group, i (i)}
    {#if at[i]}
      {@const box = boxes[i]}
      <svg style:left={`${at[i][0] + box.x * scale}px`} style:top={`${at[i][1] + box.y * scale}px`} width={box.w * scale} height={box.h * scale} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}>
        {#each group.strokes as stroke (stroke)}{@const nib = INKS[stroke.nib]}<path class:marker={nib.alpha} opacity={nib.alpha ?? (nib.dark ? 0.8 : 1)} transform={`translate(${stroke.x} ${stroke.y})`} d={svgPath(dabsOf(stroke.ink, stroke.nib, stroke.width))} />{/each}
      </svg>
    {/if}
  {/each}
</div>

<style>
  .page-ink { position: absolute; inset: 0; pointer-events: none; }
  svg { position: absolute; overflow: visible; fill: var(--ink); }
  .marker { fill: var(--accent); }
</style>
