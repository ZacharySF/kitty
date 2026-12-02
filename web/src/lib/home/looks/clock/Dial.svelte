<script lang="ts">
  import { dialAngle } from "../week/time";

  /**
   * A twelve-hour face with the next twelve hours' events as arcs on its rim (`arcs`, angles
   * clockwise from 12, in their calendars' colours), a point for each hour and two hands.
   * As wide as its box; `numbers` writes 12, 3, 6 and 9 for the quarters' points.
   */
  let { now, arcs, numbers = false }: { now: number; arcs: { a0: number; a1: number; color: string }[]; numbers?: boolean } = $props();
  const point = (r: number, a: number) => [100 + r * Math.sin((a * Math.PI) / 180), 100 - r * Math.cos((a * Math.PI) / 180)];
  function arc(r: number, a0: number, a1: number) {
    const [x0, y0] = point(r, a0);
    const [x1, y1] = point(r, a1);
    return `M${x0} ${y0}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  }
  const hour = $derived(dialAngle(now));
  const minute = $derived(new Date(now).getMinutes() * 6);
</script>

<svg class="dial" viewBox="0 0 200 200" aria-hidden="true">
  <circle class="face" cx="100" cy="100" r="98" />
  <circle class="rim" cx="100" cy="100" r="86" />
  {#each arcs as item, index (index)}
    <path class="arc" d={arc(86, item.a0, item.a1)} stroke={item.color} />
  {/each}
  {#each { length: 12 } as _, h (h)}
    {#if numbers && h % 3 === 0}
      {@const [x, y] = point(62, h * 30)}
      <text {x} y={y + 7}>{h === 0 ? 12 : h}</text>
    {:else}
      {@const [x, y] = point(66, h * 30)}
      <circle class="mark" class:quarter={h % 3 === 0} cx={x} cy={y} r={h % 3 === 0 ? 4 : 2.6} />
    {/if}
  {/each}
  <line class="hand" x1="100" y1="100" x2="100" y2="56" transform={`rotate(${hour} 100 100)`} />
  <line class="hand minute" x1="100" y1="100" x2="100" y2="34" transform={`rotate(${minute} 100 100)`} />
  <circle class="pin" cx="100" cy="100" r="6" />
</svg>

<style>
  .dial {
    display: block;
    width: 100%;
    height: auto;
    stroke-linecap: round;
  }
  .face {
    fill: var(--tile-well);
  }
  .rim {
    fill: none;
    stroke: var(--tile-well-hi);
    stroke-width: 11;
  }
  .arc {
    fill: none;
    stroke-width: 11;
  }
  .mark {
    fill: var(--tile-muted);
  }
  .mark.quarter {
    fill: var(--tile-ink);
  }
  text {
    fill: var(--tile-ink);
    font: 600 20px var(--font-ui);
    text-anchor: middle;
  }
  .hand {
    stroke: var(--tile-ink);
    stroke-width: 10;
  }
  .hand.minute {
    stroke: var(--tile-accent);
    stroke-width: 6;
  }
  .pin {
    fill: var(--tile-on-accent);
    stroke: var(--tile-ink);
    stroke-width: 4;
  }
</style>
