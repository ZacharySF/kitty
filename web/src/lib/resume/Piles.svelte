<script lang="ts">
  import Icon from "../Icon.svelte";
  import { piles, PILES } from "./parts";
  import type { Asked } from "./types";

  /** What is asked for, sorted by what there is to do about it. */
  let { lines }: { lines: Asked[] } = $props();
  const found = $derived(piles(lines));
</script>

<dl>
  {#each PILES as [pile, said] (pile)}
    {#if found[pile].size}
      <dt>{said}</dt>
      <dd>{#each [...found[pile]] as [name, where] (name)}<span class={pile} title={where}>{#if pile === "shown"}<Icon name="check" size={13} />{/if}{name}</span>{/each}</dd>
    {/if}
  {/each}
</dl>

<style>
  dl {
    display: grid;
    gap: 8px;
    margin: 0;
  }
  dt {
    padding-top: 10px;
    font-weight: 600;
  }
  dd {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin: 0;
  }
  span {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 12px;
    border-radius: min(14px, var(--r-panel) * 2);
    background: var(--wash);
    font-size: calc(var(--fs-control) + 0.5px);
  }
  .shown {
    background: color-mix(in srgb, var(--success) 20%, transparent);
  }
  .bank {
    background: var(--chosen);
  }
  .missing {
    background: color-mix(in srgb, var(--warning) 17%, transparent);
  }
</style>
