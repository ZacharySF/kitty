<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A progress ring `size` across: `parts` are [share 0–1, colour] arcs laid end to end from
   * twelve o'clock over a faint track, a small gap between arcs when there are several.
   * `children` sits in the middle.
   */
  let { parts, size = 120, thick = 12, children }: { parts: [number, string][]; size?: number; thick?: number; children?: Snippet } = $props();

  const r = $derived((size - thick) / 2);
  const c = $derived(2 * Math.PI * r);
  const shown = $derived(parts.filter(([share]) => share > 0));
  const gap = $derived(shown.length > 1 ? thick * 0.9 : 0);
  const arcs = $derived.by(() => {
    let at = 0;
    return shown.map(([share, colour]) => {
      const arc = { len: Math.max(0.5, Math.min(1, share) * c - gap), off: -at, colour };
      at += share * c;
      return arc;
    });
  });
</script>

<span class="ring" style:width={`${size}px`} style:height={`${size}px`}>
  <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
    <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
      <circle class="track" cx={size / 2} cy={size / 2} {r} stroke-width={thick} />
      {#each arcs as arc, index (index)}
        <circle cx={size / 2} cy={size / 2} {r} stroke-width={thick} stroke={arc.colour} stroke-dasharray={`${arc.len} ${c}`} stroke-dashoffset={arc.off} />
      {/each}
    </g>
  </svg>
  {#if children}<span class="mid">{@render children()}</span>{/if}
</span>

<style>
  /* A press on it reaches the tile's title beneath. */
  .ring {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  circle {
    fill: none;
    stroke-linecap: round;
  }
  .track {
    stroke: var(--tile-well);
  }
  .mid {
    position: relative;
    display: grid;
    justify-items: center;
    line-height: 1;
  }
</style>
