<script lang="ts">
  /**
   * A stock-widget line across its parent's width: the values left to right from zero, a flat
   * tonal area under it and a dot on the latest.
   */
  let { values, height, tone, area = true, stroke = 2.5 }: { values: number[]; height: number; tone: string; area?: boolean; stroke?: number } = $props();
  let width = $state(0);
  const pad = $derived(stroke + 3);
  const high = $derived(Math.max(1, ...values));
  const points = $derived(values.map((value, index) => [
    pad + (index / Math.max(1, values.length - 1)) * Math.max(0, width - pad * 2),
    pad + (1 - value / high) * (height - pad * 2),
  ]));
  const line = $derived(points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" "));
  const last = $derived(points[points.length - 1]);
</script>

<div class="spark" bind:clientWidth={width} style:height={`${height}px`}>
  {#if width && last}
    <svg viewBox={`0 0 ${width} ${height}`} {width} {height} aria-hidden="true">
      {#if area}<path d={`${line} L${last[0]} ${height} L${points[0][0]} ${height} Z`} fill={tone} opacity="0.16" />{/if}
      <path d={line} fill="none" stroke={tone} stroke-width={stroke} stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={last[0]} cy={last[1]} r={stroke + 2} fill={tone} />
    </svg>
  {/if}
</div>

<style>
  .spark {
    min-width: 0;
  }
  svg {
    display: block;
    overflow: visible;
  }
</style>
