<script lang="ts">
  /** A trend arrow on a tonal circle: up in the success colour, down in the error colour, level flat. `label` names it. */
  let { delta, label, small = false }: { delta: number; label: string; small?: boolean } = $props();
</script>

<span class="trend" class:small class:up={delta > 0} class:down={delta < 0} role="img" aria-label={label} title={label}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#if delta === 0}<path d="M6 12h12" />{:else}<path d={delta > 0 ? "M12 19V5m-6 6 6-6 6 6" : "M12 5v14m-6-6 6 6 6-6"} />{/if}
  </svg>
</span>

<style>
  .trend {
    --hue: var(--tile-muted);
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--hue) 24%, transparent);
    color: color-mix(in srgb, var(--hue) 62%, var(--tile-ink));
  }
  .up {
    --hue: var(--success);
  }
  .down {
    --hue: var(--error);
  }
  .small {
    width: 26px;
    height: 26px;
  }
  svg {
    width: 55%;
    height: 55%;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
