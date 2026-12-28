<script lang="ts">
  import { chosen } from "./chosen.svelte";
  import { INKS, PENS } from "./inks";
  import { Trace, svgPath } from "./nibs";
  import { STRIDE } from "./samples";
  import ToolMenu from "./ToolMenu.svelte";

  /** The pen of a drawing bar and its inks, each shown by the line it leaves. */
  let { label, key, active, onchoose }: { label: string; key?: string; active: boolean; onchoose: () => void } = $props();
  const id = $props.id();
  // One stroke for all of them: pressed in the middle, light at both ends.
  const written = Float32Array.from({ length: 46 * STRIDE }, (_, i) => {
    const n = Math.floor(i / STRIDE), t = n / 45;
    return [6 + t * 84, 13 + Math.sin(t * Math.PI * 3) * 7, 0.12 + 0.6 * Math.sin(t * Math.PI), 0, 0, n * 9][i % STRIDE];
  });
</script>

<ToolMenu {label} {key} icon="tool-pen" {active} choices="Pen" {onchoose}>
  {#snippet children(close)}
    {#each PENS as nib (nib)}
      <button type="button" class="pill-menu-item line" aria-pressed={chosen.nib === nib} onclick={() => { chosen.nib = nib; close(); }}>
        <svg viewBox="0 0 96 26" width="96" height="26" aria-hidden="true">
          {#if INKS[nib].settles}<linearGradient {id}><stop stop-color="currentColor" stop-opacity="0.55" /><stop offset="0.7" stop-color="currentColor" stop-opacity="0.6" /><stop offset="1" stop-color="currentColor" /></linearGradient>{/if}
          <path d={svgPath(new Trace(nib, Math.min(chosen.size(nib), 4), 1).update(written, true).dabs)} fill={INKS[nib].settles ? `url(#${id})` : "currentColor"} />
        </svg>{INKS[nib].name}
      </button>
    {/each}
  {/snippet}
</ToolMenu>

<style>
  .line { gap: 12px; }
</style>
