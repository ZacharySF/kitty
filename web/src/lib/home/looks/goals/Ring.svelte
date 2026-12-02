<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A progress ring from twelve o'clock, clockwise, as wide as `--ring` (its parent sets it).
   * `parts` are shares of the whole circle (0–100) laid end to end, each in its own colour;
   * the rest is the track. `stroke` and `gap` are in hundredths of the ring's width.
   */
  let { parts, stroke = 10, gap = 0, track = "var(--tile-well)", children }: {
    parts: { value: number; tone: string }[];
    stroke?: number;
    gap?: number;
    track?: string;
    children?: Snippet;
  } = $props();
  const r = $derived((100 - stroke) / 2);
  const runs = $derived.by(() => {
    let at = 0;
    return parts.map((part) => {
      const start = at;
      at += part.value;
      return { ...part, start, length: Math.max(0, part.value - (parts.length > 1 ? gap : 0)) };
    });
  });
</script>

<div class="ring">
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" {r} fill="none" stroke={track} stroke-width={stroke} />
    {#each runs as run, index (index)}
      {#if run.length > 0}
        <circle cx="50" cy="50" {r} fill="none" stroke={run.tone} stroke-width={stroke} stroke-linecap="round" pathLength="100"
          stroke-dasharray={`${run.length} 100`} transform={`rotate(${-90 + run.start * 3.6} 50 50)`} />
      {/if}
    {/each}
  </svg>
  {#if children}<div class="mid">{@render children()}</div>{/if}
</div>

<style>
  .ring {
    position: relative;
    flex: none;
    width: var(--ring, 64px);
    aspect-ratio: 1;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .mid {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    text-align: center;
  }
</style>
