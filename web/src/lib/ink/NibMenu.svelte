<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import { Trace, svgPath } from "./nibs";
  import { INKS, PENS } from "./inks";
  import { nibs } from "./nibs.svelte";
  import { STRIDE } from "./samples";

  /** The pen of a drawing bar. Pressed again while it is held, it opens the nibs, each shown by the line it leaves. */
  let { label, key, active, width, onchoose }: { label: string; key?: string; active: boolean; width: number; onchoose: () => void } = $props();
  let open = $state(false);
  // One stroke for all of them: pressed in the middle, the pen leaning over towards the end.
  const written = Float32Array.from({ length: 46 * STRIDE }, (_, i) => {
    const n = Math.floor(i / STRIDE), t = n / 45;
    return [6 + t * 84, 13 + Math.sin(t * Math.PI * 3) * 7, 0.12 + 0.6 * Math.sin(t * Math.PI), 20 + t * 32, 0, n * 9][i % STRIDE];
  });
</script>

<Popover bind:open label="Nib" placement="top-start" class="pill-menu nib-menu">
  {#snippet trigger(props)}
    <button class="pill-btn" aria-label={label} aria-keyshortcuts={key} title={key ? `${label} · ${key}` : label} {...props} aria-pressed={active}
      onclick={() => { if (active) (props.onclick as () => void)(); else onchoose(); }}><Icon name="tool-pen" size={17} /></button>
  {/snippet}
  {#each PENS as nib (nib)}
    <button type="button" class="pill-menu-item choice" aria-pressed={nibs.chosen === nib} onclick={() => { nibs.choose(nib); open = false; }}>
      <svg viewBox="0 0 96 26" width="96" height="26" aria-hidden="true"><path d={svgPath(new Trace(nib, Math.min(width, 5), 1).update(written, true).dabs)} opacity={INKS[nib].dark ? 0.7 : 1} /></svg>{INKS[nib].name}
    </button>
  {/each}
</Popover>

<style>
  .choice { gap: 12px; }
  svg { fill: currentColor; }
</style>
