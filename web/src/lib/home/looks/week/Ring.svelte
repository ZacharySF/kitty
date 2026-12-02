<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A day as a ring: a quarter for each of its first four events, in its calendar's colour,
   * on a track. As wide as its box (the caller sizes it); `stroke` is a share of that width.
   */
  let { colors, stroke = 10, children }: { colors: string[]; stroke?: number; children?: Snippet } = $props();
  const r = $derived((100 - stroke) / 2);
  const c = $derived(2 * Math.PI * r);
  const gap = $derived(colors.length > 1 ? stroke * 1.9 : 0);
</script>

<span class="ring">
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <circle class="track" cx="50" cy="50" {r} stroke-width={stroke} />
    {#each colors.slice(0, 4) as color, index (index)}
      <circle cx="50" cy="50" {r} stroke-width={stroke} stroke={color} stroke-dasharray={`${Math.max(0.1, c / 4 - gap)} ${c}`} stroke-dashoffset={-(index * c) / 4} transform="rotate(-90 50 50)" />
    {/each}
  </svg>
  {#if children}<span class="in">{@render children()}</span>{/if}
</span>

<style>
  .ring {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    fill: none;
    stroke-linecap: round;
  }
  .track {
    stroke: var(--tile-well);
  }
  .in {
    position: relative;
    display: grid;
    place-items: center;
    text-align: center;
  }
</style>
