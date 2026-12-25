<script lang="ts">
  /** A small score trend: one point per run, the latest marked. */
  let { values, w = 240, h = 56, label }: { values: number[]; w?: number; h?: number; label: string } = $props();

  const PAD = 6;
  const points = $derived.by(() => {
    if (!values.length) return [];
    const low = Math.min(...values, 0);
    const span = Math.max(...values, 1) - low || 1;
    const step = values.length > 1 ? (w - PAD * 2) / (values.length - 1) : 0;
    return values.map((value, index) => [values.length > 1 ? PAD + index * step : w / 2, h - PAD - ((value - low) / span) * (h - PAD * 2)] as const);
  });
  const last = $derived(points.at(-1));
</script>

<svg class="spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} data-points={values.length}>
  <line x1="0" x2={w} y1={h - PAD} y2={h - PAD} />
  {#if points.length > 1}<polyline points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} />{/if}
  {#if last}<rect x={last[0] - 3} y={last[1] - 3} width="6" height="6" />{/if}
</svg>

<style>
  .spark {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  line {
    stroke: var(--hairline);
  }
  polyline {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  rect {
    fill: var(--ink);
  }
</style>
