<script lang="ts">
  import Icon from "../Icon.svelte";
  import type { Desk } from "./desk.svelte";
  import { piles, PILES, points } from "./parts";
  import type { Asked } from "./types";

  /** What is asked for, sorted by what there is to do about it. What a fact proves or a list names opens where it can be shown. */
  let { desk, lines }: { desk: Desk; lines: Asked[] } = $props();
  const found = $derived(piles(lines));
</script>

<dl>
  {#each PILES as [pile, said] (pile)}
    {#if found[pile].length}
      <dt>{said}</dt>
      <dd class={pile}>
        {#each found[pile] as { name, asked, where, share, gain, key } (name)}
          {#if pile === "bank"}
            {#snippet proof()}<span><b>{name}</b><small>{where}</small></span>{#if gain}<i title="What it adds to the fit">{points(gain)}</i>{/if}{/snippet}
            {#if key}<button type="button" class="proof choice" title={where} onclick={() => desk.selectKey(key)}>{@render proof()}</button>
            {:else}<div class="proof" title={where}>{@render proof()}</div>{/if}
          {:else if key}
            <button type="button" class="chip" title={asked} onclick={() => desk.selectKey(key)}>{name}{#if gain}<small title="What a line with it adds to the fit">{points(gain)}</small>{/if}</button>
          {:else}
            <span class="chip" title={[asked, where].filter(Boolean).join(" — ")}>{#if pile === "shown"}<Icon name="check" size={13} />{/if}{name}{#if share !== undefined}<small>{share}%</small>{/if}</span>
          {/if}
        {/each}
      </dd>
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
  .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 12px;
    border-radius: min(14px, var(--r-panel) * 2);
    background: var(--wash);
    font-size: calc(var(--fs-control) + 0.5px);
  }
  button.chip:hover {
    background: var(--chosen);
  }
  .shown > .chip {
    background: color-mix(in srgb, var(--success) 20%, transparent);
  }
  .missing > .chip {
    background: color-mix(in srgb, var(--warning) 17%, transparent);
  }
  small,
  i {
    color: var(--muted);
    font-size: var(--fs-control);
    font-style: normal;
    font-variant-numeric: tabular-nums;
  }
  .chip small {
    font-size: var(--fs-label);
  }
  .bank {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    margin-inline: -10px;
  }
  .proof {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 7px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    text-align: start;
  }
  .proof > span {
    flex: 1;
    min-width: 0;
  }
  .proof b {
    font-weight: 600;
  }
  .proof small {
    display: -webkit-box;
    overflow: hidden;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
</style>
