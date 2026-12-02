<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Status from "./Status.svelte";
  import { lead } from "./data";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications as a smart-home grid: a tile per stage, its icon, count and name, and on a
   * wide tile its one line (its next step, else who reached it this week). A stage with a
   * next step to come is tinted in its own colour.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
  <Head {id} title="Applications" icon="applications" opens="applications" onopen={() => onview?.("pipeline")}>
    {#snippet meta()}{#if summary?.total && !data.error}{summary.total} active{/if}{/snippet}
  </Head>
  {#if summary && !data.error && summary.total}
    <ul class="grid">
      {#each summary.stages as stage (stage.key)}
        {@const line = lead(stage)}
        <li class:hot={!!stage.next} style:--tone={stage.tone}>
          <span class="row"><Icon name={stage.icon} size={18} /><b>{stage.count}</b></span>
          <span class="two">
            <span class="name">{stage.label}</span>
            {#if line}<small>{line}</small>{/if}
          </span>
        </li>
      {/each}
    </ul>
  {:else if data.error || summary}<Status error={data.error} {onview} />{/if}
  </div>
</section>

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    color: var(--tile-ink);
  }
  .frame {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
  }
  .grid {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    min-height: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .grid li {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
    padding: 8px 10px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
  }
  .grid li.hot {
    background: color-mix(in srgb, var(--tone) 30%, transparent);
  }
  .row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 6px;
    color: var(--tile-muted);
  }
  .row :global(svg) {
    display: none;
  }
  .row b {
    order: -1;
    color: var(--tile-ink);
    font: var(--tile-number-weight) 20px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .two {
    display: grid;
    min-width: 0;
    line-height: 1.25;
  }
  .name {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hot .name,
  .hot .row {
    color: var(--tile-ink);
  }
  small {
    display: none;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hot small {
    color: var(--tile-ink);
  }
  /* Wide: the four stages in a row, each with its icon and its one line, in two lines at most. */
  @container (min-width: 400px) {
    .grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .grid li {
      padding: 12px;
    }
    .row :global(svg) {
      display: block;
    }
    .row b {
      order: 0;
      font-size: 28px;
    }
    .row {
      flex-direction: column;
      gap: 10px;
    }
    .name {
      color: var(--tile-ink);
      font-size: var(--fs-label);
      font-weight: 600;
    }
    small {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      white-space: normal;
    }
  }
</style>
