<script lang="ts">
  /**
   * A sparkline in `currentColor`, stretched to its box: an optional tonal area under it, a
   * dotted baseline at the first value, a dot on the last point. Fewer than two values draw
   * nothing. With `label` it is an image of that name; without, decoration.
   */
  let {
    series,
    area = false,
    dot = false,
    base = false,
    label = "",
  }: { series: number[]; area?: boolean; dot?: boolean; base?: boolean; label?: string } = $props();

  const W = 200;
  const H = 60;
  const pad = 3;
  const pts = $derived.by(() => {
    const lo = Math.min(...series);
    const hi = Math.max(...series);
    const span = hi - lo || 1;
    return series.map((value, index) => [(index / (series.length - 1)) * W, pad + (1 - (value - lo) / span) * (H - pad * 2)] as const);
  });
  const line = $derived(pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "));
  const last = $derived(pts[pts.length - 1]);
</script>

{#if series.length > 1}
  <span class="spark" role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : "true"}>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {#if area}<polygon points={`0,${H} ${line} ${W},${H}`} />{/if}
      {#if base}<line x1="0" x2={W} y1={pts[0][1]} y2={pts[0][1]} />{/if}
      <polyline points={line} />
    </svg>
    {#if dot}<i style:left={`${(last[0] / W) * 100}%`} style:top={`${(last[1] / H) * 100}%`}></i>{/if}
  </span>
{/if}

<style>
  /* The line keeps its stroke at any stretch; the dot is drawn over it, round at any shape.
     A press on it reaches the tile's title beneath. */
  .spark {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    pointer-events: none;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  polyline {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  polygon {
    fill: currentColor;
    opacity: 0.16;
  }
  line {
    stroke: currentColor;
    stroke-width: 1;
    stroke-dasharray: 2 4;
    opacity: 0.5;
    vector-effect: non-scaling-stroke;
  }
  i {
    position: absolute;
    width: 9px;
    height: 9px;
    margin: -4.5px 0 0 -4.5px;
    border-radius: 50%;
    background: currentColor;
  }
</style>
