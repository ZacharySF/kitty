<script lang="ts">
  import { chosen } from "./chosen.svelte";
  import { INKS, PENS } from "./inks";
  import { Trace, svgPath } from "./nibs";
  import { STRIDE } from "./samples";
  import ToolMenu from "./ToolMenu.svelte";

  /** The pen of a drawing bar and its nibs, each shown by the line it leaves. */
  let { label, key, active, width, onchoose }: { label: string; key?: string; active: boolean; width: number; onchoose: () => void } = $props();
  // One stroke for all of them: pressed in the middle, the pen leaning over towards the end.
  const written = Float32Array.from({ length: 46 * STRIDE }, (_, i) => {
    const n = Math.floor(i / STRIDE), t = n / 45;
    return [6 + t * 84, 13 + Math.sin(t * Math.PI * 3) * 7, 0.12 + 0.6 * Math.sin(t * Math.PI), 20 + t * 32, 0, n * 9][i % STRIDE];
  });
</script>

<ToolMenu {label} {key} icon="tool-pen" {active} choices="Nib" {onchoose}>
  {#snippet children(close)}
    {#each PENS as nib (nib)}
      <button type="button" class="pill-menu-item line" aria-pressed={chosen.nib === nib} onclick={() => { chosen.nib = nib; close(); }}>
        <svg viewBox="0 0 96 26" width="96" height="26" aria-hidden="true"><path d={svgPath(new Trace(nib, Math.min(width, 5), 1).update(written, true).dabs)} opacity={INKS[nib].dark ? 0.7 : 1} /></svg>{INKS[nib].name}
      </button>
    {/each}
  {/snippet}
</ToolMenu>

<style>
  .line { gap: 12px; }
  svg { fill: currentColor; }
</style>
